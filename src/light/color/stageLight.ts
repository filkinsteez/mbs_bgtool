import type { ColorMixSettings, UniformMap } from '../scene'
import { LIGHT_GROUNDS } from './lightMode'
import { linearToOklab } from './oklab'
import type { ColorPack, PackId } from './packs'
import { rampAtLuminance, rampFor, rampLinear, rampOklab } from './ramps'
import { hexToLinear } from './srgb'
import { blurGrid, type StageGrid } from './stageFields'
import type { StageColor } from './stageSolve'

// Light mode (owner, 2026-11-25): the ground under the light is White in Primary and Ice in Atmospheric. Where a
// color's light reaches its own hex's luminance nothing changes; where it is weaker, the light rises toward the
// ground's instead of falling to black, in the color's own paler shades (its ramp in ramps.ts). The shader does that
// per pixel (stageGlsl.ts, mixLightShades); this file gives it the ground, keeps the dark look round the dark colors
// (keptDark) and counts the colors as the light-mode picture shows them for the share solve (lightCounts).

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
/** The share of its own light under which a dark color in slowly changing light has faded fully into the ground (lightFade). */
export const DARK_FADE_FROM = 0.8
/**
 * The light's change per grid cell (the cube root of luminance, StageGrid.slope) over which a dark color goes from the
 * sharp fade to the square root (lightFade).
 */
export const STEEP = [0.01, 0.04] as const

/**
 * A fading color takes the ground's color by (1 - t) to this power, t the share of it that stays (lightFade), so it
 * keeps its own paler shade (its ramp) until near the ground. At 2 (the prototype) Meta Blue's pale halo greyed toward
 * Ice until it read as Steel in Atmospheric.
 */
export const GROUND_MIX_POWER = 4

/** How dark a color is (DARK): 1 for Near-black, 0 for Meta Blue and the lighter colors. */
export const darkness = (c: Pick<StageColor, 'lightness'>): number => 1 - smoothRange(c.lightness, DARK)

/**
 * How much of a color stays in light mode at its light over its own (x, under 1), 1 at its own and 0 at the ground;
 * `slope`: how fast the light changes there (StageGrid.slope). A light color (Meta Blue, Steel) keeps the square root,
 * so a dim glow keeps a pale tint of it. A dark color (Near-black, and Slate mostly) is partly faded in mid greys: where
 * its light changes slowly, as in the faint light of a dim room, which the dark look hides and which lies at half to
 * nine tenths of Near-black's own light, it stays only from DARK_FADE_FROM of its own light up and otherwise fades into
 * the ground, so the faint changes don't show as grey blotches; where its light falls fast (a glow, a thin stroke
 * beside Contour's rim) it keeps the square root, so the fade stays as wide as the falloff and its edge soft. The
 * shader's lightFade is the same.
 */
export function lightFade(x: number, dark: number, slope: number): number {
  const c = Math.min(1, Math.max(0, x))
  const sharp = dark * (1 - smoothRange(slope, STEEP))
  return Math.sqrt(c) * (1 - sharp) + smoothRange(c, [DARK_FADE_FROM, 1]) * sharp
}

/** The shader's light mode: the ground's level and color, and each color's own luminance (its hex's) and darkness. */
export function lightModeUniforms(pack: ColorPack, level: number, colors: readonly StageColor[]): UniformMap {
  const nominal = new Float32Array(5).fill(1)
  const dark = new Float32Array(5)
  colors.slice(0, 5).forEach((c, k) => {
    nominal[k] = luminance(hexToLinear(c.hex))
    dark[k] = darkness(c)
  })
  return { uMixGround: level, uMixGroundColor: groundColor(pack, level), uMixNominal: nominal, uMixDark: dark }
}

/** The blur of the kept dark look, in grid cells, so it reaches across the strip where a lighter color's light dims next to a dark color, and its gain. */
const KEEP_SOFT = 3
const KEEP_GAIN = 2.5
/**
 * How much of a color stays at a light and the luminance it shows: `own` its hex's luminance, `y` the light, `slope`
 * how fast the light changes there, over a ground of luminance `yG`. At or above its own light it stays (t 1) at that
 * light; under it the luminance rises from its own toward the ground's as less of it stays (t, lightFade). The
 * shader's mixLightShades is the same.
 */
export function lightRise(own: number, dark: number, y: number, slope: number, yG: number): { t: number; y: number } {
  if (y >= own) return { t: 1, y }
  const t = lightFade(y / own, dark, slope)
  return { t, y: yG + (own - yG) * t }
}

/**
 * Per stage grid cell, 0 to 1, how much the picture keeps today's dark look in light mode: round a dark color shown at
 * its own light (Near-black, and Slate in part). Without it, where Meta Blue's light dims next to Near-black, Meta Blue
 * would rise to a pale strip between the two (a white line), and where the two share dim light the pale blue and the
 * dark grey would mix into grey blotches. With it, Meta Blue meets Near-black through its own deep shade, as in the
 * dark look, and fades into the ground only away from the dark colors. A color counts by its share (`shares`, one array
 * per color), how dark it is (KEEP_DARK) and how much of it stays at its light (lightFade, as the shader fades it),
 * blurred (KEEP_SOFT) so it changes smoothly across the frame.
 */
export function keptDark(grid: StageGrid, shares: readonly Float32Array[], colors: readonly StageColor[]): Float32Array {
  const { width: w, height: h } = grid
  const n = w * h
  const raw = new Float32Array(n)
  colors.slice(0, 5).forEach((c, k) => {
    const dark = darkness(c)
    const share = shares[k]
    if (dark <= 0 || !share) return
    const own = luminance(hexToLinear(c.hex))
    for (let i = 0; i < n; i++) raw[i] += dark * share[i] * lightRise(own, dark, grid.lightness[i] ** 3, grid.slope?.[i] ?? 0, 1).t
  })
  return blurGrid(raw, w, h, KEEP_SOFT).map((v) => Math.min(1, KEEP_GAIN * v))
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
 * toward the color's share: what the light-mode shader draws for it (its own shade at its light, or its paler shade
 * rising toward the ground, the last of the way taking the ground's color), as the shares reading reads it. A shade
 * that reads as White or Ice, the ground, counts toward nothing, nor does one that reads as another color. The solve
 * (bandShares, carriedShares) then sets each color's place so that it covers its share of what the picture shows as
 * colored. Null for a pack whose colors have no ramps.
 */
export function lightCounts(grid: StageGrid, colors: readonly StageColor[], pack: ColorPack, level: number): Float32Array[] | null {
  const read = readingTables(pack)
  if (!read) return null
  const n = grid.width * grid.height
  const ground = groundColor(pack, level)
  const yG = luminance(ground)
  const groundLab = linearToOklab(ground)
  const shade = [0, 0, 0]
  const ab = [0, 0]
  return colors.map((c) => {
    const j = pack.colors.findIndex((color) => color.hex === c.hex)
    const own = luminance(hexToLinear(c.hex))
    const dark = darkness(c)
    const counts = new Float32Array(n)
    if (j < 0) return counts
    for (let i = 0; i < n; i++) {
      const { t, y: yk } = lightRise(own, dark, grid.lightness[i] ** 3, grid.slope?.[i] ?? 0, yG)
      sampleTable(read.shade[j], 3, Math.cbrt(yk), shade)
      const scale = yk / Math.max(luminance(shade), 1e-9)
      const toGround = (1 - t) ** GROUND_MIX_POWER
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
