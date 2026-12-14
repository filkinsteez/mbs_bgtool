import type { ControlValues } from '../../scene'
import { META_LOGO_WIDTH, sampleSymbolField, symbolDarkValue, symbolLightValue } from './symbolField'

/** A 10:1 Meta symbol crop definition in logo coordinates (metaLogo: 1.505 wide x 1.0 tall, centered at origin). */
export interface SymbolCrop {
  readonly name: string
  /** Crop center in logo units. */
  readonly center: readonly [number, number]
  /** Rotation in degrees. */
  readonly rotate: number
  /** Horizontal mirror across logo x = 0 before rotating. */
  readonly flip: boolean
}

/**
 * The 4 fixed Sunrise crop positions measured directly from Figma Slide 4 (`469:6`) and verified against
 * Slide 5 (`469:7`), matched directly to seeds 1..4 so Sunrise's 4 Position tiles show them in a single row:
 * 1. Arch  (Box 1, Top-Left 3:2  -> Slide 5 Card 1): upper-left crest of the left loop
 * 2. Cross (Box 2, Mid-Left 1:1  -> Slide 5 Card 3): upper-left edge of the center crossing meeting the left hole
 * 3. Outer (Box 3, Top-Right 3:2 -> Slide 5 Card 4): upper-right outer flank of the right loop
 * 4. Inner (Box 4, Bot-Right 2:3 -> Slide 5 Card 2): lower inner curve of the right loop
 */
export const FIXED_SUNRISE_CROPS: readonly SymbolCrop[] = [
  { name: 'Arch', center: [-0.419, -0.47], rotate: 0, flip: false },
  { name: 'Cross', center: [-0.074, -0.175], rotate: 0, flip: false },
  { name: 'Outer', center: [0.672, -0.371], rotate: 0, flip: false },
  { name: 'Inner', center: [0.444, 0.192], rotate: 0, flip: false },
]

/**
 * Curated "no-fail" 10:1 Meta symbol crops for Shuffle (seeds 5..100).
 * Every crop places a single sweeping outer curve, inner curve, arch, bend, or crossover flank across the frame
 * with verified balanced dark-to-light dynamic range across 16:9, 9:16, 1:1, and 4:5 (zero empty or flat frames,
 * never showing the whole logo).
 */
export const SHUFFLE_SUNRISE_CROPS: readonly SymbolCrop[] = [
  { name: 'Left Arch Rise', center: [-0.36, -0.49], rotate: -8, flip: false },
  { name: 'Right Arch Crest', center: [0.42, -0.47], rotate: 6, flip: false },
  { name: 'Left Outer Flank', center: [-0.66, -0.26], rotate: 0, flip: false },
  { name: 'Right Outer Sweep', center: [0.69, -0.14], rotate: 10, flip: false },
  { name: 'Upper Crossing Saddle', center: [-0.01, -0.35], rotate: -12, flip: false },
  { name: 'Lower Crossing Sweep', center: [0.09, 0.08], rotate: 14, flip: false },
  { name: 'Left Inner Bowl', center: [-0.35, 0.24], rotate: 0, flip: false },
  { name: 'Right Lower Bend', center: [0.68, 0.42], rotate: -10, flip: false },
  { name: 'Left Lower Bend', center: [-0.67, 0.43], rotate: 12, flip: false },
  { name: 'Left Shoulder Arc', center: [-0.57, -0.35], rotate: 18, flip: false },
  { name: 'Right Inner Rise', center: [0.22, -0.22], rotate: -16, flip: false },
  { name: 'Left Inner Rise', center: [-0.21, -0.24], rotate: 16, flip: false },
  { name: 'Right Outer Turn', center: [0.72, 0.14], rotate: -8, flip: false },
  { name: 'Left Outer Turn', center: [-0.72, 0.15], rotate: 8, flip: false },
  { name: 'Lower Left Arch', center: [-0.46, 0.47], rotate: -6, flip: false },
  { name: 'Lower Right Arch', center: [0.48, 0.47], rotate: 6, flip: false },
  { name: 'Mirrored Arch', center: [-0.419, -0.47], rotate: 12, flip: true },
  { name: 'Mirrored Cross', center: [-0.074, -0.175], rotate: -14, flip: true },
  { name: 'Mirrored Outer', center: [0.672, -0.371], rotate: 16, flip: true },
  { name: 'Mirrored Inner', center: [0.444, 0.192], rotate: -12, flip: true },
  { name: 'Crossing Right Inner', center: [0.16, -0.15], rotate: 20, flip: false },
  { name: 'Right Top Sweep', center: [0.51, -0.43], rotate: -14, flip: false },
  { name: 'Left Mid Curve', center: [-0.68, -0.04], rotate: 14, flip: false },
  { name: 'Right Inner Lower', center: [0.42, 0.28], rotate: -18, flip: false },
]

/** Seeded deterministic PRNG in [0, 1). */
function seededRand(seed: number): () => number {
  let t = (Math.imul((Math.round(seed) | 0) ^ 0x2c1b3c6d, 0x9e3779b1) ^ 0x6a09e667) >>> 0
  return () => {
    t = (t + 0x6d2b79f5) >>> 0
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

/**
 * Exact 10:1 Meta symbol crop extent `(cropW, cropH)` in logo units for an asset of aspect `width / height`.
 * In Figma Slide 4 (`469:6`), all four 3:2, 1:1, and 2:3 crop frames share the exact same short side equal to
 * `1 / 10` of the Meta symbol width (`META_LOGO_WIDTH / 10 = 0.15048`, measured 47 px inside a 471 px symbol).
 * For extreme wide or tall strips (> 2.52:1), gently caps the long side at `0.38` so the whole symbol never fits.
 */
export function cropExtent(aspect: number): readonly [number, number] {
  const safeAspect = Math.max(0.25, Math.min(4, Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9))
  const shortSide = META_LOGO_WIDTH / 10
  let cropW = safeAspect >= 1 ? shortSide * safeAspect : shortSide
  let cropH = safeAspect >= 1 ? shortSide : shortSide / safeAspect
  const longest = Math.max(cropW, cropH)
  if (longest > 0.38) {
    const scale = 0.38 / longest
    cropW *= scale
    cropH *= scale
  }
  return [cropW, cropH]
}

/**
 * The 10:1 Meta symbol crop for a seed:
 * - Seeds 1..4 are the 4 fixed Position tiles (`Arch`, `Cross`, `Outer`, `Inner`).
 * - Seeds 5..100 cycle through the 24 curated no-fail crops with subtle deterministic variation for repeated cycles.
 */
export function cropForSeed(seed: number): SymbolCrop {
  const s = Math.max(1, Math.round(seed))
  if (s <= FIXED_SUNRISE_CROPS.length) return FIXED_SUNRISE_CROPS[s - 1]
  const offset = s - FIXED_SUNRISE_CROPS.length - 1
  const base = SHUFFLE_SUNRISE_CROPS[offset % SHUFFLE_SUNRISE_CROPS.length]
  const cycle = Math.floor(offset / SHUFFLE_SUNRISE_CROPS.length)
  if (cycle === 0) return base
  const rand = seededRand(s * 7919 + 31)
  const slideX = (rand() - 0.5) * 0.025
  const slideY = (rand() - 0.5) * 0.025
  const turn = (rand() - 0.5) * 14
  const flip = cycle % 2 === 1 ? !base.flip : base.flip
  return {
    name: base.name,
    center: [base.center[0] + slideX, base.center[1] + slideY],
    rotate: base.rotate + turn,
    flip,
  }
}

/** Maps a frame point `p` (short-side units from frame center, y down) to logo coordinates `(lx, ly)`. */
export function framePointToLogo(px: number, py: number, crop: SymbolCrop, aspect: number): [number, number] {
  const frameW = Math.max(aspect, 1)
  const frameH = Math.max(1 / aspect, 1)
  const [cropW, cropH] = cropExtent(aspect)
  let dx = (px / frameW) * cropW
  const dy = (py / frameH) * cropH
  if (crop.flip) dx = -dx
  const rad = (crop.rotate * Math.PI) / 180
  const c = Math.cos(rad)
  const s = Math.sin(rad)
  return [crop.center[0] + dx * c - dy * s, crop.center[1] + dx * s + dy * c]
}

export const CDF_STEPS = 32

export interface CropMetrics {
  /** Regularized smooth CDF for Dark mode (maps raw dark symbol field [0, 1] -> uniform area [0, 1]). */
  darkCdf: Float32Array
  /** Regularized smooth CDF for Light mode over the colored symbol region (maps raw light symbol field [0, 1] -> [0, 1]). */
  lightCdf: Float32Array
  /** Observed `[min, max]` of `symbolLightValue` across the frame. */
  lightRange: readonly [number, number]
  /** Observed `[min, max]` of `symbolDarkValue` across the frame. */
  darkRange: readonly [number, number]
  /** Natural focal point on the visible symbol stroke (short sides from frame center, y down). */
  focal: readonly [number, number]
  /** Unit vector pointing from the symbol stroke outward across the blurred gradient toward open canvas. */
  outward: readonly [number, number]
}

const metricsCache = new Map<string, CropMetrics>()

/**
 * Builds a smooth, strictly monotone, slope-bounded CDF LUT over `CDF_STEPS` entries from `samples` in [0, 1].
 */
function buildRegularizedCdf(samples: Float32Array, weights: Float32Array | null, lo: number, hi: number, linearMix: number): Float32Array {
  const span = Math.max(0.08, hi - lo)
  const lut = new Float32Array(CDF_STEPS)
  const n = samples.length
  let totalW = 0
  if (weights) {
    for (let i = 0; i < n; i++) totalW += weights[i]
  } else {
    totalW = n
  }
  const safeTotal = Math.max(totalW, 1e-6)
  for (let k = 0; k < CDF_STEPS; k++) {
    const x = k / (CDF_STEPS - 1)
    let below = 0
    for (let i = 0; i < n; i++) {
      const s = samples[i]
      const w = weights ? weights[i] : 1
      if (s <= x - 0.04) below += w
      else if (s < x + 0.04) {
        const t = (x + 0.04 - s) / 0.08
        below += w * t * t * (3 - 2 * t)
      }
    }
    const emp = below / safeTotal
    const lin = Math.min(1, Math.max(0, (x - lo) / span))
    lut[k] = (1 - linearMix) * emp + linearMix * lin
  }
  const smoothed = new Float32Array(CDF_STEPS)
  for (let k = 0; k < CDF_STEPS; k++) {
    const a = lut[Math.max(0, k - 1)]
    const b = lut[k]
    const c = lut[Math.min(CDF_STEPS - 1, k + 1)]
    smoothed[k] = k === 0 ? 0 : k === CDF_STEPS - 1 ? 1 : 0.25 * a + 0.5 * b + 0.25 * c
  }
  for (let k = 1; k < CDF_STEPS - 1; k++) {
    smoothed[k] = Math.max(smoothed[k - 1] + 1e-4, Math.min(1 - (CDF_STEPS - 1 - k) * 1e-4, smoothed[k]))
  }
  smoothed[0] = 0
  smoothed[CDF_STEPS - 1] = 1
  return smoothed
}

/** Computes and caches field statistics, regularized CDFs, focal curve point, and outward sweep vector for a crop. */
export function cropMetrics(seed: number, aspect: number): CropMetrics {
  const s = Math.max(1, Math.round(seed))
  const key = `${s}|${aspect.toFixed(4)}`
  const hit = metricsCache.get(key)
  if (hit) return hit

  const crop = cropForSeed(s)
  const frameW = Math.max(aspect, 1)
  const frameH = Math.max(1 / aspect, 1)
  const cols = 32
  const rows = 24
  const n = cols * rows
  const darkSamples = new Float32Array(n)
  const lightSamples = new Float32Array(n)
  const lightWeights = new Float32Array(n)

  let dLo = 1
  let dHi = 0
  let lLo = 1
  let lHi = 0
  let highX = 0
  let highY = 0
  let highW = 0
  let lowX = 0
  let lowY = 0
  let lowW = 0

  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const px = ((i + 0.5) / cols - 0.5) * frameW
      const py = ((j + 0.5) / rows - 0.5) * frameH
      const [lx, ly] = framePointToLogo(px, py, crop, aspect)
      const sample = sampleSymbolField(lx, ly)
      const d = symbolDarkValue(sample)
      const l = symbolLightValue(sample)
      const idx = j * cols + i
      darkSamples[idx] = d
      lightSamples[idx] = l
      const vis = Math.min(1, Math.max(0, (l - 0.1) / 0.35))
      lightWeights[idx] = vis * vis * (3 - 2 * vis)
      dLo = Math.min(dLo, d)
      dHi = Math.max(dHi, d)
      lLo = Math.min(lLo, l)
      lHi = Math.max(lHi, l)

      const hw = l ** 3
      highX += hw * px
      highY += hw * py
      highW += hw
      const lw = (1 - l) ** 3
      lowX += lw * px
      lowY += lw * py
      lowW += lw
    }
  }

  const focal: [number, number] = highW > 1e-6 ? [highX / highW, highY / highW] : [0, 0]
  const openAt: [number, number] = lowW > 1e-6 ? [lowX / lowW, lowY / lowW] : [0, -0.5]
  const ox = openAt[0] - focal[0]
  const oy = openAt[1] - focal[1]
  const olen = Math.hypot(ox, oy)
  const outward: [number, number] = olen > 1e-4 ? [ox / olen, oy / olen] : [0, -1]

  const metrics: CropMetrics = {
    darkCdf: buildRegularizedCdf(darkSamples, null, dLo, dHi, 0.45),
    lightCdf: buildRegularizedCdf(lightSamples, lightWeights, Math.max(0.08, lLo), lHi, 0.55),
    lightRange: [lLo, lHi],
    darkRange: [dLo, dHi],
    focal,
    outward,
  }
  if (metricsCache.size > 256) metricsCache.clear()
  metricsCache.set(key, metrics)
  return metrics
}

export interface DragEnvelope {
  on: boolean
  /** Focal center along the visible Meta symbol curve (short-side coordinates from frame center). */
  hot: readonly [number, number]
  /** Unit curve-tangent direction at `hot`, aligned with the drag hemisphere so the glow hugs the sweeping curve. */
  dir: readonly [number, number]
  /** Elliptical radii `[aheadAlongCurve, behindAlongCurve, acrossCurve]` in short-side units. */
  reach: readonly [number, number, number]
  /** Blend toward full undragged sweep (0 = focused curve stretch, 1 = full wide sweep across frame). */
  fullMix: number
  /** Exponent focusing the blurred symbol's own curved edge on short drags (1.9 -> 1.0 as drag lengthens). */
  focusPow: number
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * Curve-preserving Contour-style drag envelope for Sunrise:
 * - Keeps the 10:1 Meta symbol crop strictly anchored in place.
 * - A short drag tightens the blurred symbol's own curved edge (`focusPow > 1`) and illuminates a localized
 *   stretch ALONG the sweeping Meta symbol curve (wide across the curve so the symbol's own arc shapes the edge,
 *   never stamping a floating round oval dot!).
 * - Pulling the arrow longer smoothly expands illumination along the curve and softens `focusPow -> 1.0`,
 *   seamlessly reaching the full wide sweep at full drag.
 */
export function sunriseDragEnvelope(seed: number, aspect: number, drag?: ControlValues['drag']): DragEnvelope {
  const metrics = cropMetrics(seed, aspect)
  if (!drag) {
    return { on: false, hot: metrics.focal, dir: metrics.outward, reach: [3, 3, 3], fullMix: 1, focusPow: 1 }
  }
  const frameW = Math.max(aspect, 1)
  const frameH = Math.max(1 / aspect, 1)
  const diag = Math.hypot(frameW, frameH)
  const fx = (drag.from[0] - 0.5) * frameW
  const fy = (drag.from[1] - 0.5) * frameH
  const tx = (drag.to[0] - 0.5) * frameW
  const ty = (drag.to[1] - 0.5) * frameH
  const vx = tx - fx
  const vy = ty - fy
  const len = Math.hypot(vx, vy)
  const arrowDir: [number, number] = len > 1e-6 ? [vx / len, vy / len] : [metrics.outward[0], metrics.outward[1]]

  const crop = cropForSeed(seed)
  const sAt = (px: number, py: number) => {
    const [lx, ly] = framePointToLogo(px, py, crop, aspect)
    return symbolLightValue(sampleSymbolField(lx, ly))
  }

  // Pull focal point gently onto the nearest lit stretch of the visible Meta symbol curve if `from` lands out in
  // the open canvas, so short drags always illuminate the sweeping symbol curve rather than empty space.
  const localStrength = sAt(fx, fy)
  let hx = fx
  let hy = fy
  if (localStrength < 0.55) {
    let wx = 0
    let wy = 0
    let ws = 0
    for (let j = 0; j < 9; j++) {
      for (let i = 0; i < 12; i++) {
        const px = ((i + 0.5) / 12 - 0.5) * frameW
        const py = ((j + 0.5) / 9 - 0.5) * frameH
        const s = sAt(px, py)
        if (s < 0.4) continue
        const d = Math.hypot(px - fx, py - fy)
        const w = s * s * Math.exp(-d / 0.35)
        wx += w * px
        wy += w * py
        ws += w
      }
    }
    if (ws > 1e-6) {
      const pull = (1 - smoothstep(0.15, 0.55, localStrength)) * 0.72
      hx = fx + (wx / ws - fx) * pull
      hy = fy + (wy / ws - fy) * pull
    }
  }

  // Local tangent of the Meta symbol curve at `H`: perpendicular to the symbol field gradient.
  const eps = 0.04
  const gx = (sAt(hx + eps, hy) - sAt(hx - eps, hy)) / (2 * eps)
  const gy = (sAt(hx, hy + eps) - sAt(hx, hy - eps)) / (2 * eps)
  const glen = Math.hypot(gx, gy)
  const tang: [number, number] = glen > 1e-4 ? [-gy / glen, gx / glen] : [-metrics.outward[1], metrics.outward[0]]
  const tSign = tang[0] * arrowDir[0] + tang[1] * arrowDir[1] >= 0 ? 1 : -1
  const curveTangent: [number, number] = [tang[0] * tSign, tang[1] * tSign]

  const normLen = len / diag
  const grow = smoothstep(0.0, 0.65, normLen)
  // Keep `across` generous so the symbol's OWN sweeping curved edge forms the boundary on short drags, while
  // narrowing primarily along the curve tangent and expanding smoothly along the curve + arrow as drag grows.
  const ahead = 0.72 + 2.1 * grow + 0.6 * len
  const behind = 0.52 + 1.5 * grow
  const across = 0.95 + 1.8 * grow
  const shift = Math.min(0.28 * len, 0.22 * diag)
  const fullMix = smoothstep(0.38, 0.68, normLen)
  // Focuses the blurred Meta symbol's own sweeping edge tightly on short drags (1.95 -> 1.0) so it hugs the
  // symbol's curve cleanly instead of collapsing into a floating circular dot.
  const focusPow = 1.0 + 0.95 * (1 - smoothstep(0.0, 0.55, normLen))

  return {
    on: true,
    hot: [hx + arrowDir[0] * shift * 0.35, hy + arrowDir[1] * shift * 0.35],
    dir: curveTangent,
    reach: [ahead, behind, across],
    fullMix,
    focusPow,
  }
}
