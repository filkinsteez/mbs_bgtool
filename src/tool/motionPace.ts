import { LightRenderer, type RenderOptions, type Scene } from '@/light'
import { linearToOklab } from '@/light/color/oklab'
import { srgbToLinear } from '@/light/color/srgb'
import type { LightDrag } from './controls'
import { lineAt } from './motion'

/**
 * When the line has which length: lengths as shares of the full line, rising, and how much the picture has changed by
 * each. The line takes the length at which the change so far is the eased progress's share of the whole, so the
 * picture changes along the ease however the look answers the line's length (in Sunrise most of the line's length
 * changes little; prototypes/motion/README.md, Timing).
 */
export interface Pace {
  shares: readonly number[]
  done: readonly number[]
}

/** The lengths the pre-pass draws: PACE_STEPS + 1 of them. With 48 steps the timing is within 0.07 of the clip script's 192. */
export const PACE_STEPS = 48
/** Each step of the pre-pass counts at least this share of the mean step, so the line never stands still. */
const PACE_FLOOR = 0.02
/** Long side, in pixels, of the frames the pre-pass draws and measures, as in scripts/light/motion.mjs. */
const PACE_SIDE = 160

/** PACE_STEPS + 1 lengths from `start` to the full line. */
export function paceLengths(start: number, steps = PACE_STEPS): number[] {
  return Array.from({ length: steps + 1 }, (_, i) => start + ((1 - start) * i) / steps)
}

/** The pace from the change of the picture between each two neighbouring lengths (`changes` has one fewer entry). */
export function paceFrom(shares: readonly number[], changes: readonly number[]): Pace {
  if (changes.length !== shares.length - 1) throw new Error(`${shares.length} lengths need ${shares.length - 1} changes, not ${changes.length}`)
  const mean = changes.reduce((sum, change) => sum + change, 0) / Math.max(1, changes.length)
  const floor = PACE_FLOOR * mean + 1e-9
  const done = [0]
  for (const change of changes) done.push(done[done.length - 1] + Math.max(0, change) + floor)
  return { shares, done }
}

/** The line's end moves along the ease, whatever the picture does. */
export function evenPace(start: number): Pace {
  return { shares: [start, 1], done: [0, 1] }
}

/** Monotone cubic Hermite (Fritsch-Carlson) slopes per knot so `shareAt` has smooth velocity without overshooting. */
const slopesCache = new WeakMap<Pace, number[]>()

function paceSlopes(pace: Pace): number[] {
  const cached = slopesCache.get(pace)
  if (cached) return cached
  const { shares, done } = pace
  const n = shares.length
  const m = new Array<number>(n).fill(0)
  if (n >= 2) {
    const h = new Array<number>(n - 1)
    const d = new Array<number>(n - 1)
    for (let k = 0; k < n - 1; k++) {
      h[k] = done[k + 1] - done[k]
      d[k] = h[k] > 0 ? (shares[k + 1] - shares[k]) / h[k] : 0
    }
    if (n === 2) {
      m[0] = d[0]
      m[1] = d[0]
    } else {
      for (let k = 1; k < n - 1; k++) {
        if (d[k - 1] <= 0 || d[k] <= 0) m[k] = 0
        else {
          const w1 = 2 * h[k] + h[k - 1]
          const w2 = h[k] + 2 * h[k - 1]
          m[k] = (w1 + w2) / (w1 / d[k - 1] + w2 / d[k])
        }
      }
      const endSlope = (h0: number, h1: number, d0: number, d1: number) => {
        if (d0 <= 0) return 0
        const s = ((2 * h0 + h1) * d0 - h0 * d1) / Math.max(h0 + h1, 1e-12)
        return Math.min(3 * d0, Math.max(0, s))
      }
      m[0] = endSlope(h[0], h[1], d[0], d[1])
      m[n - 1] = endSlope(h[n - 2], h[n - 3], d[n - 2], d[n - 3])
    }
  }
  slopesCache.set(pace, m)
  return m
}

/** The share of the full line at an eased progress (0..1), using monotone cubic interpolation across the measured knots. */
export function shareAt(pace: Pace, eased: number): number {
  const { shares, done } = pace
  const last = shares.length - 1
  if (last <= 0) return shares[0] ?? 1
  if (eased <= 0) return shares[0]
  if (eased >= 1) return shares[last]
  const target = eased * done[last]
  let i = 0
  while (i < last - 1 && done[i + 1] < target) i++
  const span = done[i + 1] - done[i]
  if (span <= 0) return shares[i]
  const t = Math.min(1, Math.max(0, (target - done[i]) / span))
  if (last === 1) return shares[0] + t * (shares[1] - shares[0])
  const slopes = paceSlopes(pace)
  const t2 = t * t
  const t3 = t2 * t
  const value =
    (2 * t3 - 3 * t2 + 1) * shares[i] +
    (t3 - 2 * t2 + t) * span * slopes[i] +
    (-2 * t3 + 3 * t2) * shares[i + 1] +
    (t3 - t2) * span * slopes[i + 1]
  return Math.min(shares[i + 1], Math.max(shares[i], value))
}

/** The pre-pass's frame size: PACE_SIDE px on the long side in the frame's shape. */
export function paceSize(aspect: number): { width: number; height: number } {
  return aspect >= 1
    ? { width: PACE_SIDE, height: Math.max(1, Math.round(PACE_SIDE / aspect)) }
    : { width: Math.max(1, Math.round(PACE_SIDE * aspect)), height: PACE_SIDE }
}

const LINEAR = Float32Array.from({ length: 256 }, (_, value) => srgbToLinear(value / 255))

/** Oklab of an RGBA8 frame (top row first), averaged in linear light over squares down to PACE_SIDE px or less on its long side. */
export function labThumb(pixels: Uint8Array, width: number, height: number): Float32Array {
  const factor = Math.max(1, Math.floor(Math.max(width, height) / PACE_SIDE))
  const tw = Math.floor(width / factor)
  const th = Math.floor(height / factor)
  const lab = new Float32Array(tw * th * 3)
  const n = factor * factor
  for (let ty = 0; ty < th; ty++) {
    for (let tx = 0; tx < tw; tx++) {
      let r = 0
      let g = 0
      let b = 0
      for (let dy = 0; dy < factor; dy++) {
        let i = ((ty * factor + dy) * width + tx * factor) * 4
        for (let dx = 0; dx < factor; dx++, i += 4) {
          r += LINEAR[pixels[i]]
          g += LINEAR[pixels[i + 1]]
          b += LINEAR[pixels[i + 2]]
        }
      }
      lab.set(linearToOklab([r / n, g / n, b / n]), (ty * tw + tx) * 3)
    }
  }
  return lab
}

/** The mean Oklab ΔE between two thumbs of one size. */
export function meanChange(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) throw new Error('The frames to compare differ in size.')
  let total = 0
  for (let i = 0; i < a.length; i += 3) total += Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2])
  return total / Math.max(1, a.length / 3)
}

/** Draws a scene at a size for a frame of this aspect and gives its RGBA8 pixels, top row first. */
export type DrawPixels = (scene: Scene, width: number, height: number, aspect: number) => Promise<Uint8Array>

export interface PaceRequest {
  /** The look's light at a line, without the color stage or a filter: the pre-pass measures how the light moves. */
  sceneAt: (line: LightDrag) => Scene
  /** The full line, and the share it starts at. */
  line: LightDrag
  start: number
  /** The format's width / height. */
  aspect: number
}

export interface PaceOptions {
  signal?: AbortSignal
  /** Called after each length is drawn, with the share of the pre-pass done. */
  onProgress?: (done: number) => void
}

/** Throws the signal's reason (an AbortError) once it has been aborted. */
export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw signal.reason ?? new DOMException('Stopped', 'AbortError')
}

/** Smooths measured step changes lightly (two [0.25, 0.5, 0.25] passes) so 8-bit quantization noise in the 160 px pre-pass doesn't put kinks in the pace. */
function smoothChanges(changes: readonly number[]): number[] {
  if (changes.length < 2) return [...changes]
  let cur = [...changes]
  for (let pass = 0; pass < 2; pass++) {
    const next = new Array<number>(cur.length)
    for (let i = 0; i < cur.length; i++) {
      const a = cur[Math.max(0, i - 1)]
      const b = cur[i]
      const c = cur[Math.min(cur.length - 1, i + 1)]
      next[i] = 0.25 * a + 0.5 * b + 0.25 * c
    }
    cur = next
  }
  return cur
}

/** Draws the line at each of the pre-pass's lengths and measures the change between neighbours. */
export async function measurePace(request: PaceRequest, draw: DrawPixels, options: PaceOptions = {}): Promise<Pace> {
  const { width, height } = paceSize(request.aspect)
  const shares = paceLengths(request.start)
  const changes: number[] = []
  let previous: Float32Array | null = null
  for (const [i, share] of shares.entries()) {
    throwIfAborted(options.signal)
    const pixels = await draw(request.sceneAt(lineAt(request.line, share)), width, height, request.aspect)
    const thumb = labThumb(pixels, width, height)
    if (previous) changes.push(meanChange(previous, thumb))
    previous = thumb
    options.onProgress?.((i + 1) / shares.length)
  }
  return paceFrom(shares, smoothChanges(changes))
}

/** Paces kept, so the timeline on a path it has had before, and Export video after it, don't draw the pre-pass again. */
const KEPT_PACES = 16
const paces = new Map<string, Pace>()

/** What a pace depends on: the look, seed and format's aspect (`lookKey`), and the line and its start. */
export function paceKey(lookKey: string, line: LightDrag, start: number): string {
  return `${lookKey}|${line.from.join(',')}|${line.to.join(',')}|${start}`
}

export function keptPace(key: string): Pace | undefined {
  return paces.get(key)
}

export function keepPace(key: string, pace: Pace): Pace {
  paces.delete(key)
  paces.set(key, pace)
  while (paces.size > KEPT_PACES) paces.delete(paces.keys().next().value as string)
  return pace
}

/** The next task, so a page drawing many frames in a row still answers clicks between them. */
export const nextTask = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

/**
 * Renders a scene once its shader programs are built, without blocking the page while they compile: a render that
 * finds a program still compiling draws nothing, and it is tried again once the programs are done.
 */
export async function renderWhenReady(renderer: LightRenderer, scene: Scene, options: RenderOptions, signal?: AbortSignal): Promise<void> {
  for (;;) {
    throwIfAborted(signal)
    const stats = renderer.render(scene, { ...options, background: true })
    if (stats.ready) return
    while (!renderer.gpu.compiled(stats.compiling)) {
      await nextTask()
      throwIfAborted(signal)
    }
  }
}

/** Small renders run in a row for up to this long before the page gets a turn: a turn can wait behind a preview frame. */
const SLICE_MS = 12

/** `DrawPixels` on a renderer: 1x renders, read back, several to a task. */
export function drawPixelsWith(renderer: LightRenderer, signal?: AbortSignal): DrawPixels {
  let sliceStart = performance.now()
  return async (scene, width, height, aspect) => {
    if (performance.now() - sliceStart >= SLICE_MS) {
      await nextTask()
      sliceStart = performance.now()
    }
    await renderWhenReady(renderer, scene, { width, height, aspect, supersample: 1, dither: false }, signal)
    return renderer.readPixels()
  }
}

let kept: LightRenderer | null = null

/** The offscreen renderer the timeline's pre-passes draw on, kept so a look's programs are built once. */
export function paceRenderer(): LightRenderer {
  if (kept && !kept.gpu.isLost) return kept
  kept?.dispose()
  kept = new LightRenderer()
  return kept
}
