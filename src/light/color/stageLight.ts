import type { ColorMixSettings, UniformMap } from '../scene'
import { LIGHT_GROUNDS } from './lightMode'
import { linearToOklab } from './oklab'
import type { ColorPack, PackId } from './packs'
import { rampAtLuminance, rampFor, rampLinear, rampOklab } from './ramps'
import { hexToLinear } from './srgb'
import type { StageGrid } from './stageFields'
import type { StageColor } from './stageSolve'

// Light mode: the ground under the light is White in Primary and Ice in Atmospheric. Each frame's design lightness is
// mapped monotonically from its ambient floor (White/Ice ground, t = 0) up to its bright end (peak color, t = 1),
// evaluated along each color's own pale ramp in ramps.ts. Every color shares the same normalized light curve so
// neighbouring colors blend smoothly with no white seams, no grey blotches, and no solarization lines, and bright
// full-frame looks (Contour Wash, Sunrise, Rush) open cleanly onto the White/Ice canvas just like dark-room Contour.

const luminance = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

function smoothRange(v: number, [lo, hi]: readonly [number, number]): number {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)))
  return t * t * (3 - 2 * t)
}

/** The ground's level a scene asks for, 0 to 1, or 0 for a pack without light mode (Bold and Elemental ignore it). */
export function lightGroundLevel(pack: ColorPack, settings: Pick<ColorMixSettings, 'ground'>): number {
  if (LIGHT_GROUNDS[pack.id] === undefined) return 0
  const level = settings.ground ?? 0
  return Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0
}

/**
 * The ground in linear light at a level: black at 0, the light ground's hex at 1, and between them the light ground's
 * own shade (its ramp) at that share of its lightness.
 */
export function groundColor(pack: ColorPack, level: number): [number, number, number] {
  const hex = LIGHT_GROUNDS[pack.id]
  if (hex === undefined || level <= 0) return [0, 0, 0]
  if (level >= 1) return hexToLinear(hex)
  const ramp = rampFor(hex, pack.id)
  const own = linearToOklab(hexToLinear(hex))[0]
  return ramp ? rampLinear(ramp, level * own) : (hexToLinear(hex).map((v) => v * level ** 3) as [number, number, number])
}

/**
 * How dark a color is, by its hex's Oklab lightness: fully at the first value and under (Near-black), not at all from
 * the second (Meta Blue, Steel and lighter); Slate is mostly dark.
 */
const DARK = [0.35, 0.5] as const

/** How dark a color is (DARK): 1 for Near-black, 0 for Meta Blue and the lighter colors. */
export const darkness = (c: Pick<StageColor, 'lightness'>): number => 1 - smoothRange(c.lightness, DARK)

/** Tunable parameters for the monotone light-mode tone curve. */
export interface LightModeProfile {
  /** Multiplier on (ambientFloor - floorDead) subtracted from design lightness, capped at floorCap. */
  floorGain: number
  floorDead: number
  floorCap: number
  /** Minimum upper anchor for normalizing design lightness (p98 is clamped to [hiMin, 1]). */
  hiMin: number
  /** Exponent on normalized lightness u in [0, 1]; higher values keep more of the dim-to-mid field White/Ice. */
  pow: number
  /** Peak lightness lift toward white: ownL + (1 - ownL) * (lightLift + darkLift * dark). */
  lightLift: number
  darkLift: number
  /** Exponent for blending into exact groundColor as t approaches 0. */
  groundMixPow: number
}

/** Option 1: clean White/Ice canvas with crisp vibrant Meta Blue and refined cool slate accents. */
export const LIGHT_MODE_OPTION_1: LightModeProfile = {
  floorGain: 0.9,
  floorDead: 0.04,
  floorCap: 0.48,
  hiMin: 0.82,
  pow: 1.45,
  lightLift: 0.05,
  darkLift: 0.25,
  groundMixPow: 3.4,
}

/** Option 2: airier "almost white with blue hues", lifting Meta Blue and dark accents into a brighter pastel-sky register. */
export const LIGHT_MODE_OPTION_2: LightModeProfile = {
  floorGain: 0.96,
  floorDead: 0.025,
  floorCap: 0.52,
  hiMin: 0.86,
  pow: 1.68,
  lightLift: 0.32,
  darkLift: 0.38,
  groundMixPow: 2.6,
}

/** Active light-mode profile used by the shader and share solve. */
export const ACTIVE_LIGHT_MODE: LightModeProfile = LIGHT_MODE_OPTION_1

const rangeCache = new WeakMap<Float32Array, { lo: number; hi: number }>()

/**
 * Smooth ambient floor (mean of the lowest 15% of design lightness cells) and bright end (p98) from the design grid.
 * Computed from the design pack alone, so it is identical across packs and never changes when color sliders move.
 */
export function designLightRange(lightness: Float32Array, profile: LightModeProfile = ACTIVE_LIGHT_MODE): { floorSub: number; hi: number } {
  let cached = rangeCache.get(lightness)
  if (!cached) {
    const sorted = Float32Array.from(lightness).sort()
    const n = sorted.length
    const tail = Math.max(1, Math.floor(0.15 * n))
    let sum = 0
    for (let i = 0; i < tail; i++) sum += sorted[i]
    const lo = sum / tail
    const hi = sorted[Math.min(n - 1, Math.floor(0.98 * n))] ?? 1
    cached = { lo, hi }
    rangeCache.set(lightness, cached)
  }
  const floorSub = Math.min(profile.floorCap, Math.max(0, profile.floorGain * Math.max(0, cached.lo - profile.floorDead)))
  const hi = Math.min(1, Math.max(profile.hiMin, cached.hi))
  return { floorSub, hi: Math.max(hi, floorSub + 0.3) }
}

/**
 * Color strength t (0 = White/Ice ground, 1 = peak color) and output linear luminance y for a pixel of exposed design
 * luminance y over a ground of luminance yG. Strictly monotone in y (t rises with y, Lout falls smoothly from the
 * ground to the color's light-mode peak lightness), matching mixLightShades in stageGlsl.ts.
 */
export function lightRise(
  own: number,
  dark: number,
  y: number,
  yG: number,
  floorSub = 0,
  hi = 1,
  profile: LightModeProfile = ACTIVE_LIGHT_MODE,
): { t: number; y: number } {
  const L = Math.cbrt(Math.max(y, 0))
  const LG = Math.cbrt(Math.max(yG, 0))
  const ownL = Math.cbrt(Math.max(own, 1e-6))
  const u = Math.min(1, Math.max(0, (L - floorSub) / Math.max(hi - floorSub, 0.3)))
  const t = u ** profile.pow
  const peakL = ownL + (1 - ownL) * (profile.lightLift + profile.darkLift * dark)
  const Lout = LG + (peakL - LG) * t
  return { t, y: Lout * Lout * Lout }
}

/** The shader's light mode: ground level/color, per-color own luminance and darkness, and the frame's light-mode curve. */
export function lightModeUniforms(
  pack: ColorPack,
  level: number,
  colors: readonly StageColor[],
  lightness?: Float32Array,
  profile: LightModeProfile = ACTIVE_LIGHT_MODE,
): UniformMap {
  const nominal = new Float32Array(5).fill(1)
  const dark = new Float32Array(5)
  colors.slice(0, 5).forEach((c, k) => {
    nominal[k] = luminance(hexToLinear(c.hex))
    dark[k] = darkness(c)
  })
  const { floorSub, hi } = level > 0 && lightness ? designLightRange(lightness, profile) : { floorSub: 0, hi: 1 }
  return {
    uMixGround: level,
    uMixGroundColor: groundColor(pack, level),
    uMixNominal: nominal,
    uMixDark: dark,
    uMixLightCurve: [floorSub, hi, profile.pow, profile.groundMixPow],
    uMixLightLift: [profile.lightLift, profile.darkLift],
  }
}

// The shares reading (scripts/light/lib/color-read.mjs) as the solve uses it: a pixel darker than READ_VISIBLE (Oklab
// L) is black and one near the ground (READ_GROUND_NEAR) is the ground; otherwise it reads as the pack color whose ramp
// shade at its lightness is nearest in Oklab a and b, when within READ_NEAR; a chromatic color's dim shades count less
// (READ_NEAR_BLACK), greys count fully.
const READ_VISIBLE = 0.15
const READ_NEAR = 0.04
const READ_NEAR_BLACK = [0.15, 0.35] as const
/** In light mode a pixel within this Oklab distance of the ground reads as the ground, no color (READ.groundNear). */
const READ_GROUND_NEAR = 0.03
const NEUTRAL_CHROMA = 0.04
/** Samples of each ramp: over Oklab lightness, and over the cube root of luminance. */
const TABLE_STEPS = 129

interface ReadingTables {
  /** Per pack color, its ramp's Oklab a and b at each lightness step. */
  ab: Float32Array[]
  /** Per pack color, its ramp's shade in linear light at each step of the cube root of luminance. */
  shade: Float32Array[]
  neutral: boolean[]
  lightness: number[]
}

const tables = new Map<PackId, ReadingTables | null>()

function readingTables(pack: ColorPack): ReadingTables | null {
  if (tables.has(pack.id)) return tables.get(pack.id) ?? null
  const ramps = pack.colors.map((c) => rampFor(c.hex, pack.id))
  let made: ReadingTables | null = null
  if (ramps.every((ramp) => ramp !== undefined)) {
    made = { ab: [], shade: [], neutral: [], lightness: [] }
    for (const [j, ramp] of ramps.entries()) {
      if (!ramp) continue
      const ab = new Float32Array(2 * TABLE_STEPS)
      const shade = new Float32Array(3 * TABLE_STEPS)
      for (let s = 0; s < TABLE_STEPS; s++) {
        const lab = rampOklab(ramp, s / (TABLE_STEPS - 1))
        ab.set([lab[1], lab[2]], 2 * s)
        shade.set(rampAtLuminance(ramp, (s / (TABLE_STEPS - 1)) ** 3), 3 * s)
      }
      const [L, a, b] = linearToOklab(hexToLinear(pack.colors[j].hex))
      made.ab.push(ab)
      made.shade.push(shade)
      made.neutral.push(Math.hypot(a, b) < NEUTRAL_CHROMA)
      made.lightness.push(L)
    }
  }
  tables.set(pack.id, made)
  return made
}

/** A table's value at x (0 to 1), linear between steps, `size` numbers per step. */
function sampleTable(table: Float32Array, size: number, x: number, out: number[]): void {
  const f = Math.min(1, Math.max(0, x)) * (TABLE_STEPS - 1)
  const i = Math.min(TABLE_STEPS - 2, Math.floor(f))
  const t = f - i
  for (let c = 0; c < size; c++) out[c] = table[size * i + c] * (1 - t) + table[size * (i + 1) + c] * t
}

/**
 * In light mode, per color (as `colors`) and grid cell, how much a pixel of that color at the cell's light counts
 * toward the color's share: what the light-mode shader draws for it (its own pale shade rising toward the ground,
 * taking the ground's color as t approaches 0), as the shares reading reads it. A shade that reads as White or Ice,
 * the ground, counts toward nothing, nor does one that reads as another color. The solve (bandShares, carriedShares)
 * then sets each color's place so that it covers its share of what the picture shows as colored. Null for a pack whose
 * colors have no ramps.
 */
export function lightCounts(
  grid: StageGrid,
  colors: readonly StageColor[],
  pack: ColorPack,
  level: number,
  profile: LightModeProfile = ACTIVE_LIGHT_MODE,
): Float32Array[] | null {
  const read = readingTables(pack)
  if (!read) return null
  const n = grid.width * grid.height
  const ground = groundColor(pack, level)
  const yG = luminance(ground)
  const groundLab = linearToOklab(ground)
  const { floorSub, hi } = designLightRange(grid.lightness, profile)
  const shade = [0, 0, 0]
  const ab = [0, 0]
  return colors.map((c) => {
    const j = pack.colors.findIndex((color) => color.hex === c.hex)
    const own = luminance(hexToLinear(c.hex))
    const dark = darkness(c)
    const counts = new Float32Array(n)
    if (j < 0) return counts
    for (let i = 0; i < n; i++) {
      const { t, y: yk } = lightRise(own, dark, grid.lightness[i] ** 3, yG, floorSub, hi, profile)
      sampleTable(read.shade[j], 3, Math.cbrt(yk), shade)
      const scale = yk / Math.max(luminance(shade), 1e-9)
      const toGround = (1 - t) ** profile.groundMixPow
      const rgb = shade.map((v, ch) => v * scale * (1 - toGround) + ground[ch] * toGround)
      const [L, a, b] = linearToOklab(rgb)
      if (L < READ_VISIBLE || Math.hypot(L - groundLab[0], a - groundLab[1], b - groundLab[2]) <= READ_GROUND_NEAR) continue
      let best = -1
      let bestGap = Infinity
      for (let m = 0; m < read.ab.length; m++) {
        sampleTable(read.ab[m], 2, L, ab)
        const gap = Math.hypot(a - ab[0], b - ab[1])
        if (gap < bestGap) {
          bestGap = gap
          best = m
        }
      }
      if (best !== j || bestGap > READ_NEAR) continue
      counts[i] = read.neutral[j] ? 1 : Math.min(1, smoothRange(L, READ_NEAR_BLACK) / Math.max(1e-6, smoothRange(read.lightness[j], READ_NEAR_BLACK)))
    }
    return counts
  })
}
