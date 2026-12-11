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
 * The 4 fixed Sunrise crop positions from Figma Slides 4 & 5 (`469:6` and `469:7`),
 * matched directly to seeds 1..4 so Sunrise's 4 Position tiles show them cleanly:
 * 1. Top Arch: upper-left crest of the left loop (Slide 5 #1, 16:9)
 * 2. Crossover: left edge of the center crossing meeting the left inner hole (Slide 5 #3, 1:1)
 * 3. Outer Curve: upper-right outer flank of the right loop (Slide 5 #4, 16:9)
 * 4. Inner Sweep: lower inner curve of the right loop (Slide 5 #2, 9:16)
 */
export const FIXED_SUNRISE_CROPS: readonly SymbolCrop[] = [
  { name: 'Top Arch', center: [-0.43, -0.49], rotate: 0, flip: false },
  { name: 'Crossover', center: [-0.14, -0.21], rotate: 0, flip: false },
  { name: 'Outer Curve', center: [0.65, -0.34], rotate: 0, flip: false },
  { name: 'Inner Sweep', center: [0.38, 0.16], rotate: 0, flip: false },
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
  { name: 'Mirrored Top Arch', center: [-0.43, -0.49], rotate: 12, flip: true },
  { name: 'Mirrored Crossover', center: [-0.14, -0.21], rotate: -14, flip: true },
  { name: 'Mirrored Outer Curve', center: [0.65, -0.34], rotate: 16, flip: true },
  { name: 'Mirrored Inner Sweep', center: [0.38, 0.16], rotate: -12, flip: true },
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
 * By the 10:1 Meta Symbol : Asset Width rule (Slide 3, `469:5`), the composition width is `1 / 10` of the
 * Meta symbol width (`META_LOGO_WIDTH / 10 = 0.15048`). For extreme narrow custom aspects (< 0.4), gently
 * caps `cropH <= 0.38` so the whole symbol never fits inside a tall strip.
 */
export function cropExtent(aspect: number): readonly [number, number] {
  const safeAspect = Math.max(0.25, Math.min(4, Number.isFinite(aspect) && aspect > 0 ? aspect : 16 / 9))
  let cropW = META_LOGO_WIDTH / 10
  let cropH = cropW / safeAspect
  if (cropH > 0.38) {
    const scale = 0.38 / cropH
    cropW *= scale
    cropH = 0.38
  }
  return [cropW, cropH]
}

/**
 * The 10:1 Meta symbol crop for a seed:
 * - Seeds 1..4 are the 4 fixed Position tiles (`Top Arch`, `Crossover`, `Outer Curve`, `Inner Sweep`).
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
 * Blending the empirical CDF with linear normalization (`linearMix`) keeps transitions wide and silky even when
 * a crop has a broad open corner, while preserving slider share fidelity across the frame.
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
      // Smooth step around x (width 0.04) prevents staircase kinks in the empirical CDF.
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
  // Light 1D smoothing pass + strict monotonicity + anchored endpoints [0, 1].
  const smoothed = new Float32Array(CDF_STEPS)
  for (let k = 0; k < CDF_STEPS; k++) {
    const a = lut[Math.max(0, k - 1)]
    const b = lut[k]
    const c = lut[Math.min(CDF_STEPS - 1, k + 1)]
    smoothed[k] = k === 0 ? 0 : k === CDF_STEPS - 1 ? 1 : 0.25 * a + 0.5 * b + 0.25 * c
  }
  // Normalize over [0, 1] and enforce strictly non-decreasing values.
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
      // Light mode weights count cells where the blurred symbol carries visible color (above the white/mist ground).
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
  /** Focal center of the dragged glow in short-side coordinates from frame center. */
  hot: readonly [number, number]
  /** Unit drag direction in short-side coordinates. */
  dir: readonly [number, number]
  /** Elliptical radii `[ahead, behind, across]` in short-side units. */
  reach: readonly [number, number, number]
  /** Blend toward full undragged sweep (0 = concentrated short drag, 1 = full sweep across frame). */
  fullMix: number
  /** Peak symbol intensity scale (rich even on short drags, 1.0 on medium/long drags). */
  peak: number
}

const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/**
 * Contour-style drag envelope for Sunrise:
 * Keeps the 10:1 Meta symbol crop anchored in place; dragging moves where the light/gradient concentrates
 * along the visible symbol curve (`from`) and controls how far the glow spreads along the arrow (`to`).
 * - Short drag: concentrated luminous glow centered near `from` on the symbol curve.
 * - Medium drag: directional sweep extending from `from` along the arrow toward `to`.
 * - Long drag: full wide velvety sweep across the entire frame.
 */
export function sunriseDragEnvelope(seed: number, aspect: number, drag?: ControlValues['drag']): DragEnvelope {
  const metrics = cropMetrics(seed, aspect)
  if (!drag) {
    return { on: false, hot: metrics.focal, dir: metrics.outward, reach: [2.4, 2.4, 2.4], fullMix: 1, peak: 1 }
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
  const dir: [number, number] = len > 1e-6 ? [vx / len, vy / len] : [metrics.outward[0], metrics.outward[1]]

  // Check how strong the symbol is right at `from`; if the user started dragging far into the open canvas,
  // softly pull the focal spot toward the nearest bright symbol point so a short drag always lights the symbol curve.
  const crop = cropForSeed(seed)
  const [flx, fly] = framePointToLogo(fx, fy, crop, aspect)
  const localStrength = symbolLightValue(sampleSymbolField(flx, fly))
  let hx = fx
  let hy = fy
  if (localStrength < 0.45) {
    // Soft weighted nearest point on the visible symbol stroke (12x9 coarse search, smooth in `from`).
    let wx = 0
    let wy = 0
    let ws = 0
    for (let j = 0; j < 9; j++) {
      for (let i = 0; i < 12; i++) {
        const px = ((i + 0.5) / 12 - 0.5) * frameW
        const py = ((j + 0.5) / 9 - 0.5) * frameH
        const [lx, ly] = framePointToLogo(px, py, crop, aspect)
        const s = symbolLightValue(sampleSymbolField(lx, ly))
        if (s < 0.35) continue
        const d = Math.hypot(px - fx, py - fy)
        const w = s * s * Math.exp(-d / 0.28)
        wx += w * px
        wy += w * py
        ws += w
      }
    }
    if (ws > 1e-6) {
      const pull = (1 - smoothstep(0.12, 0.45, localStrength)) * 0.65
      hx = fx + (wx / ws - fx) * pull
      hy = fy + (wy / ws - fy) * pull
    }
  }

  // Compute local tangent of the blurred symbol curve at `H` so even a short drag blooms organically
  // ALONG the sweeping Meta symbol curve instead of stamping a circular dot, then smoothly aligns with the
  // drag arrow direction as the arrow lengthens.
  const eps = 0.03
  const sAt = (px: number, py: number) => {
    const [lx, ly] = framePointToLogo(px, py, crop, aspect)
    return symbolLightValue(sampleSymbolField(lx, ly))
  }
  const gx = (sAt(hx + eps, hy) - sAt(hx - eps, hy)) / (2 * eps)
  const gy = (sAt(hx, hy + eps) - sAt(hx, hy - eps)) / (2 * eps)
  const glen = Math.hypot(gx, gy)
  const tang: [number, number] = glen > 1e-4 ? [-gy / glen, gx / glen] : [dir[0], dir[1]]
  // Align tangent with the drag direction's hemisphere so orientation never flips abruptly.
  const tSign = tang[0] * dir[0] + tang[1] * dir[1] >= 0 ? 1 : -1
  const curveDir: [number, number] = [tang[0] * tSign, tang[1] * tSign]

  const normLen = len / diag
  const dirBlend = smoothstep(0.08, 0.35, normLen)
  const mixDx = curveDir[0] * (1 - dirBlend) + dir[0] * dirBlend
  const mixDy = curveDir[1] * (1 - dirBlend) + dir[1] * dirBlend
  const mixLen = Math.hypot(mixDx, mixDy) || 1
  const envDir: [number, number] = [mixDx / mixLen, mixDy / mixLen]

  // Short drag (~0.06..0.14): organic luminous glow elongated along that stretch of the symbol curve.
  // Medium drag (~0.24..0.38): sweeps strongly along the arrow direction across the blurred symbol.
  // Full drag (>= 0.55): opens smoothly to the full wide velvety sweep across the frame.
  const grow = smoothstep(0.0, 0.62, normLen)
  const ahead = 0.44 + 1.95 * grow + 0.55 * len
  const behind = 0.36 + 1.25 * grow
  const across = 0.28 + 1.60 * grow
  const shift = Math.min(0.30 * len, 0.24 * diag)
  const fullMix = smoothstep(0.36, 0.66, normLen)
  // Short drags glow brightly in rich primary color without over-darkening the center; full drags hit 1.0.
  const peak = 0.72 + 0.28 * smoothstep(0.0, 0.45, normLen)

  return {
    on: true,
    hot: [hx + dir[0] * shift * 0.42, hy + dir[1] * shift * 0.42],
    dir: envDir,
    reach: [ahead, behind, across],
    fullMix,
    peak,
  }
}
