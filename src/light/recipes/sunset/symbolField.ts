import type { RecipeTextureData } from '../../scene'
import { metaLogo, type Primitive } from '../contour/shapes'

/** Separable 2D Gaussian blur on a float grid (sigma in cells, edge-clamped). Kept local to avoid a cycle with stageFields. */
function blurGrid(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.ceil(3 * sigma))
  const k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)))
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0
      let ks = 0
      for (let i = Math.max(-r, -x), end = Math.min(r, w - 1 - x); i <= end; i++) {
        s += k[i + r] * src[y * w + x + i]
        ks += k[i + r]
      }
      tmp[y * w + x] = s / ks
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0
      let ks = 0
      for (let i = Math.max(-r, -y), end = Math.min(r, h - 1 - y); i <= end; i++) {
        s += k[i + r] * tmp[(y + i) * w + x]
        ks += k[i + r]
      }
      out[y * w + x] = s / ks
    }
  }
  return out
}

/** Width of `metaLogo()` in logo units (height = 1.0, centered at origin). */
export const META_LOGO_WIDTH = 1504.8272 / 1000
/** Height of `metaLogo()` in logo units. */
export const META_LOGO_HEIGHT = 1

/**
 * Domain in logo units covered by the pre-blurred symbol texture.
 * The Meta logo spans [-0.7524, +0.7524] x [-0.5, +0.5], leaving >= 0.35 logo units
 * of zero padding on every side (> 4 sigma even for the widest blur) so no 10:1 crop
 * ever suffers viewport-edge blur clipping.
 */
export const SYMBOL_DOMAIN = {
  xMin: -1.1,
  xMax: 1.1,
  yMin: -0.85,
  yMax: 0.85,
  width: 2.2,
  height: 1.7,
} as const

/** Texture resolution of the cached blurred Meta symbol field. */
export const SYMBOL_FIELD_WIDTH = 256
export const SYMBOL_FIELD_HEIGHT = 198

/**
 * Four Gaussian blur sigmas (in logo units) packed into RGBA of `uSymbolField`:
 * - R: 0.024 (firm velvet edge)
 * - G: 0.036 (exact Figma 469:7 / Slide 5 velvety Gaussian blur without post-steepening)
 * - B: 0.054 (broad lush blur for multi-color Dark mode packs)
 * - A: 0.085 (wide atmospheric halo)
 */
export const SYMBOL_BLUR_SIGMAS = [0.024, 0.036, 0.054, 0.085] as const

const TAU = Math.PI * 2
const SUPERSAMPLE = 4

interface Crossing {
  x: number
  w: number
}

/**
 * Exact horizontal scanline crossings of `metaLogo()`'s closed contours at height `y`
 * (using the same winding rules as `primitiveWinding` in `shapes.ts`).
 */
function scanlineCrossings(primitives: readonly Primitive[], y: number): Crossing[] {
  const hits: Crossing[] = []
  for (const p of primitives) {
    if (p.kind === 'segment') {
      const [ax, ay] = p.a
      const [bx, by] = p.b
      if (ay <= y && by > y) {
        hits.push({ x: ax + ((y - ay) / (by - ay)) * (bx - ax), w: 1 })
      } else if (by <= y && ay > y) {
        hits.push({ x: ax + ((y - ay) / (by - ay)) * (bx - ax), w: -1 })
      }
      continue
    }
    const dy = y - p.center[1]
    if (Math.abs(dy) >= p.radius) continue
    const dx = Math.sqrt(p.radius * p.radius - dy * dy)
    const dir = Math.sign(p.sweep)
    const absSweep = Math.abs(p.sweep)
    for (const sx of [dx, -dx]) {
      let rel = (Math.atan2(dy, sx) - p.start) * dir
      rel -= TAU * Math.floor(rel / TAU)
      if (rel >= absSweep) continue
      hits.push({ x: p.center[0] + sx, w: dir * Math.sign(sx) })
    }
  }
  hits.sort((a, b) => a.x - b.x)
  return hits
}

/** Rasterizes `metaLogo()` onto a `w x h` grid over `SYMBOL_DOMAIN` with 4x4 box supersampling. */
function rasterizeMetaLogo(w: number, h: number): Float32Array {
  const primitives = metaLogo().contours.flatMap((c) => c.primitives)
  const out = new Float32Array(w * h)
  const sw = w * SUPERSAMPLE
  const sh = h * SUPERSAMPLE
  const invSampleArea = 1 / (SUPERSAMPLE * SUPERSAMPLE)
  const xStep = SYMBOL_DOMAIN.width / sw
  const yStep = SYMBOL_DOMAIN.height / sh

  for (let sy = 0; sy < sh; sy++) {
    const y = SYMBOL_DOMAIN.yMin + (sy + 0.5) * yStep
    if (y < -0.51 || y > 0.51) continue
    const hits = scanlineCrossings(primitives, y)
    if (hits.length === 0) continue
    const ty = Math.floor(sy / SUPERSAMPLE)
    const rowOffset = ty * w
    let winding = 0
    let hitIndex = 0
    for (let sx = 0; sx < sw; sx++) {
      const x = SYMBOL_DOMAIN.xMin + (sx + 0.5) * xStep
      while (hitIndex < hits.length && hits[hitIndex].x <= x) {
        winding += hits[hitIndex].w
        hitIndex++
      }
      if (winding !== 0) {
        out[rowOffset + Math.floor(sx / SUPERSAMPLE)] += invSampleArea
      }
    }
  }
  return out
}

export interface SymbolFieldData {
  width: number
  height: number
  /** Interleaved RGBA float32 (width * height * 4), top row first. */
  rgba: Float32Array
  /** Four individual normalized channel grids matching RGBA. */
  channels: readonly [Float32Array, Float32Array, Float32Array, Float32Array]
  /** GPU texture spec for `RecipeProgram.textures`. */
  texture: RecipeTextureData
}

let cachedField: SymbolFieldData | null = null

/**
 * Builds and caches the exact 4-scale Gaussian-blurred official Meta symbol field.
 * Each scale is normalized so the stroke core reaches ~1.0 smoothly without hard clipping
 * (using the 98th percentile of inside-stroke values so single-stroke curves and the crossing
 * both reach rich full saturation smoothly).
 */
export function getSymbolField(): SymbolFieldData {
  if (cachedField) return cachedField
  const w = SYMBOL_FIELD_WIDTH
  const h = SYMBOL_FIELD_HEIGHT
  const mask = rasterizeMetaLogo(w, h)
  const texelsPerUnitX = w / SYMBOL_DOMAIN.width
  const texelsPerUnitY = h / SYMBOL_DOMAIN.height
  // Domain aspect (2.2 / 1.7 = 1.2941) matches grid aspect (256 / 198 = 1.2929) within 0.1%.
  const texelsPerUnit = 0.5 * (texelsPerUnitX + texelsPerUnitY)

  // Inside-stroke indices for stroke-core normalization so single-arm curves reach 1.0 cleanly.
  const insideIndices: number[] = []
  for (let i = 0; i < w * h; i++) if (mask[i] > 0.9) insideIndices.push(i)

  const channels = SYMBOL_BLUR_SIGMAS.map((sigmaLogo) => {
    const blurred = blurGrid(mask, w, h, sigmaLogo * texelsPerUnit)
    // Normalize by the 85th percentile inside the stroke (the full stroke centerline value)
    // with a soft shoulder past 1.0 so the thicker crossing doesn't clip harshly.
    const samples = Float32Array.from(insideIndices, (idx) => blurred[idx]).sort()
    const ref = Math.max(0.1, samples[Math.floor(samples.length * 0.85)] ?? 1)
    const normalized = new Float32Array(w * h)
    for (let i = 0; i < w * h; i++) {
      const v = blurred[i] / ref
      // Soft knee above 0.92 keeps crossing smoothly bounded in [0, 1].
      normalized[i] = v <= 0.92 ? v : 0.92 + 0.08 * Math.tanh((v - 0.92) / 0.08)
    }
    return normalized
  }) as [Float32Array, Float32Array, Float32Array, Float32Array]

  const rgba = new Float32Array(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    rgba[4 * i] = channels[0][i]
    rgba[4 * i + 1] = channels[1][i]
    rgba[4 * i + 2] = channels[2][i]
    rgba[4 * i + 3] = channels[3][i]
  }

  cachedField = {
    width: w,
    height: h,
    rgba,
    channels,
    texture: {
      key: `meta-symbol-field-v4-${w}x${h}`,
      width: w,
      height: h,
      data: rgba,
    },
  }
  return cachedField
}

/** Converts logo coordinates `(lx, ly)` to texture UV `[0, 1] x [0, 1]` on `uSymbolField`. */
export function logoToFieldUv(lx: number, ly: number): [number, number] {
  return [(lx - SYMBOL_DOMAIN.xMin) / SYMBOL_DOMAIN.width, (ly - SYMBOL_DOMAIN.yMin) / SYMBOL_DOMAIN.height]
}

/** Bilinear CPU sample of all 4 blur channels at logo coordinates `(lx, ly)`. */
export function sampleSymbolField(lx: number, ly: number): [number, number, number, number] {
  const { width: w, height: h, rgba } = getSymbolField()
  const [u, v] = logoToFieldUv(lx, ly)
  const fx = Math.min(w - 1, Math.max(0, u * w - 0.5))
  const fy = Math.min(h - 1, Math.max(0, v * h - 0.5))
  const x0 = Math.floor(fx)
  const y0 = Math.floor(fy)
  const x1 = Math.min(w - 1, x0 + 1)
  const y1 = Math.min(h - 1, y0 + 1)
  const tx = fx - x0
  const ty = fy - y0
  const i00 = 4 * (y0 * w + x0)
  const i10 = 4 * (y0 * w + x1)
  const i01 = 4 * (y1 * w + x0)
  const i11 = 4 * (y1 * w + x1)
  const out: [number, number, number, number] = [0, 0, 0, 0]
  for (let c = 0; c < 4; c++) {
    const top = rgba[i00 + c] * (1 - tx) + rgba[i10 + c] * tx
    const bot = rgba[i01 + c] * (1 - tx) + rgba[i11 + c] * tx
    out[c] = top * (1 - ty) + bot * ty
  }
  return out
}

/** Primary Light-mode blurred symbol scalar field at `(lx, ly)`: exact single velvety Gaussian blur matching 469:7. */
export function symbolLightValue(sample: readonly [number, number, number, number]): number {
  return Math.min(1, Math.max(0, sample[1]))
}

/** Dark-mode blurred symbol scalar field at `(lx, ly)`: crisp yet lush broad Gaussian sweep across all packs. */
export function symbolDarkValue(sample: readonly [number, number, number, number]): number {
  return Math.min(1, Math.max(0, 0.45 * sample[1] + 0.55 * sample[2]))
}
