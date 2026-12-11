import type { UniformMap } from '../scene'
import { defaultMix } from './mix'
import { linearToOklab } from './oklab'
import type { ColorPack, PackId } from './packs'
import type { RampPoint } from './ramps'
import { hexToLinear } from './srgb'
import type { StageColor } from './stageSolve'

/**
 * Two-color pictures without white (owner, 2026-11-30, picking "light blue instead of white"; stakeholders,
 * 2026-11-23: "white is off, but you still see white, so it feels kind of broken"). With no white or light color on,
 * the bright half of the design's light moves down, most at the very top and none in the darks, as a lower exposure
 * would: it keeps its whole rise and fall, and its brightest light reaches the lightest color's swatch plus TOP_OVER
 * (a light Meta Blue) instead of white. White, Ice and the light colors (Cyan, Yellow, Lime) bring the white back by
 * their share, and light mode's White or Ice ground counts as White on.
 */

/** The colors whose swatch is white or nearly (White, Ice/Mist): with either on, bright light may go white. */
const WHITE_HEXES = new Set(['#FFFFFF', '#D7E7EE'])
/** Oklab L over which a color counts as light: Cyan (0.78) counts 0.89, Yellow and Lime in full, Tan (0.70) not. */
const LIGHT_COLOR = [0.72, 0.8] as const
/**
 * The most of White's, Ice's and the light colors' share over which the change fades in, from none to all of it at 0.
 * A pack whose default mix holds less (Elemental's Lime, Atmospheric's Ice, 10%) fades over that share instead, so the
 * default pictures stay as they are.
 */
const OPEN_MOST = 0.2
/** How far over the lightest color's swatch (Oklab L) the brightest light goes. */
const TOP_OVER = 0.29
/** How strongly a lighter color counts in the lightest color's lightness, so a color fading out moves it smoothly. */
const LIGHTEST_WEIGHT = 8
/** The lowest top while the colors on are greys, so a grey pair (Slate and Near-black) keeps a light grey shine. */
const GREY_TOP = 0.8
/** Oklab chroma over which a color counts as a color rather than a grey: Near-black is 0.025, Plum 0.11. */
const HUEFUL = [0.03, 0.07] as const
/** The share of the colors on that are colors, not greys, over which the grey top goes away. */
const GREY_SHARE = 0.3
/** The share of the design's light taken as its brightest; thin lines brighter than that level off under the cap. */
const PEAK_SHARE = 0.995
/** The light (cube root of luminance) under which the darks stay as they are. */
const MOVE_FROM = 0.3
/** The soft cap for thin lines brighter than the design's peak: where it starts under the top, and how far it reaches. */
const CAP_UNDER = 0.03
const CAP = 0.06
/**
 * A color's shades over its most colorful one keep at least PALE_CHROMA of that chroma, less toward white (PALE_FADE),
 * so a dark color's pale shades read as a light shade of it, not grey: Primary's Near-black goes a light slate blue.
 * Colors whose pale shades have that much already (Meta Blue, Plum, Forest) and the greys keep theirs.
 */
const PALE_CHROMA = 0.75
const PALE_FADE = [0.55, 1.05] as const

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

const isWhite = (hex: string) => WHITE_HEXES.has(hex.toUpperCase())
/** How much a color of this Oklab lightness counts as light (LIGHT_COLOR). */
const lightWeight = (lightness: number) => smooth(LIGHT_COLOR[0], LIGHT_COLOR[1], lightness)

/** White's, Ice's and the light colors' share of the colors on. */
function lightShare(colors: readonly StageColor[]): number {
  let light = 0
  for (const c of colors) light += isWhite(c.hex) ? c.share : c.share * lightWeight(c.lightness)
  return light
}

const openShares = new Map<PackId, number>()

/** The share over which the change fades in for a pack: OPEN_MOST, or the light share of its default mix if less. */
export function openShare(pack: ColorPack): number {
  let open = openShares.get(pack.id)
  if (open === undefined) {
    const shares = defaultMix(pack).shares
    let light = 0
    pack.colors.forEach((color, i) => {
      light += shares[i] * (isWhite(color.hex) ? 1 : lightWeight(linearToOklab(hexToLinear(color.hex))[0]))
    })
    open = Math.min(OPEN_MOST, light)
    openShares.set(pack.id, open)
  }
  return open
}

/**
 * How much of the change applies, 0 to 1: none while White, Ice and the light colors hold the pack's open share or
 * more, all of it once they are off, evenly between, so each slider step changes the picture by about as much; none
 * in light mode (`ground`, its White or Ice ground's level, 0 to 1), whose ground counts as White on.
 */
export function noWhiteAmount(pack: ColorPack, colors: readonly StageColor[], ground = 0): number {
  const open = openShare(pack)
  const light = lightShare(colors)
  const amount = open > 0 ? 1 - Math.min(1, light / open) : light > 0 ? 0 : 1
  return amount * (1 - Math.min(1, Math.max(0, ground)))
}

/** The lowest top for a mix of greys, none once a fair share of the colors on have a hue. */
function greyTop(colors: readonly StageColor[]): number {
  let share = 0
  let hueful = 0
  for (const c of colors) {
    if (isWhite(c.hex)) continue
    share += c.share
    hueful += c.share * smooth(HUEFUL[0], HUEFUL[1], c.chroma)
  }
  return GREY_TOP * (1 - smooth(0, GREY_SHARE, share > 0 ? hueful / share : 1))
}

/**
 * The lightness of the lightest color on, a lighter color counting more. White, Ice and the light colors don't count:
 * they bring the white back through the amount, so one fading out (Lime at 5%) doesn't hold the top up.
 */
function lightest(colors: readonly StageColor[]): number {
  let weight = 0
  let lightness = 0
  for (const c of colors) {
    if (isWhite(c.hex)) continue
    const w = c.share * Math.exp(LIGHTEST_WEIGHT * c.lightness) * (1 - lightWeight(c.lightness))
    weight += w
    lightness += w * c.lightness
  }
  return weight > 0 ? lightness / weight : 1
}

/** The brightest light's Oklab L: the lightest color's swatch plus TOP_OVER, at least a grey pair's floor. */
export function noWhiteTop(colors: readonly StageColor[]): number {
  return Math.max(lightest(colors) + TOP_OVER, greyTop(colors))
}

const peaks = new WeakMap<Float32Array, number>()

/** The design's brightest light (cube root of luminance) from its light as the picture shows it on the stage grid. */
export function designPeak(seen: Float32Array): number {
  let peak = peaks.get(seen)
  if (peak === undefined) {
    const sorted = Float32Array.from(seen).sort()
    peak = sorted[Math.min(sorted.length - 1, Math.floor(PEAK_SHARE * sorted.length))] ?? 1
    peaks.set(seen, peak)
  }
  return peak
}

/** The stage's uniforms: how much applies, the design's peak light and the top; all 0 while nothing changes. */
export function noWhiteUniforms(colors: readonly StageColor[], amount: number, seen: Float32Array): UniformMap {
  if (amount <= 0) return { uMixNoWhite: [0, 1, 2, 0] }
  return { uMixNoWhite: [amount, designPeak(seen), noWhiteTop(colors), 0] }
}

/** A color's ramp with its pale shades kept a light shade of it (PALE_CHROMA) by `amount`. */
export function noWhiteRamp(ramp: readonly RampPoint[], amount: number): readonly RampPoint[] {
  if (amount <= 0) return ramp
  let most = 0
  for (let k = 1; k < ramp.length; k++) if (ramp[k][1] > ramp[most][1]) most = k
  const floor = amount * PALE_CHROMA * ramp[most][1]
  return ramp.map((p, k) => (k <= most || p[1] <= 0 ? p : ([p[0], Math.max(p[1], floor * (1 - smooth(PALE_FADE[0], PALE_FADE[1], p[0]))), p[2]] as const)))
}

/**
 * GLSL: `float noWhiteLight(float yE, float whiteShare)`, the pixel's luminance after exposure with the bright half
 * moved down under the top (uMixNoWhite: how much applies, the design's peak, the top), and `float
 * noWhiteWhiteShare(vec4 fa, vec4 fb)`, White's and Ice's share of the pixel. Needs uMixCount, uMixField and
 * mixFieldValue from the stage.
 */
export const NO_WHITE_GLSL = /* glsl */ `
uniform vec4 uMixNoWhite;

// White's and Ice/Mist's share of the pixel (their own lightness cubed is over 0.75): there the light keeps its white.
float noWhiteWhiteShare(vec4 fa, vec4 fb) {
  float total = 0.0;
  float white = 0.0;
  for (int k = 0; k < 5; k++) {
    if (k >= uMixCount) continue;
    float f = max(mixFieldValue(int(uMixField[k].x + 0.5), fa, fb), 0.0);
    total += f;
    if (uMixField[k].z > 0.75) white += f;
  }
  return total > 1e-9 ? white / total : 0.0;
}

float noWhiteLight(float yE, float whiteShare) {
  float top = uMixNoWhite.z;
  float amount = uMixNoWhite.x * (1.0 - whiteShare) * (1.0 - smoothstep(0.95, 1.05, top));
  if (amount <= 0.0) return yE;
  // Moved down by how far the design's peak is over the top: all of that at the peak, none in the darks.
  float l = pow(max(yE, 0.0), 1.0 / 3.0);
  float peak = max(uMixNoWhite.y, ${(MOVE_FROM + 0.1).toFixed(3)});
  float held = l - max(peak - top, 0.0) * smoothstep(${MOVE_FROM.toFixed(3)}, peak, l);
  // Thin lines brighter than the design's peak level off just over the top.
  float knee = top - ${CAP_UNDER.toFixed(3)};
  if (held > knee) held = knee + ${CAP.toFixed(3)} * tanh((held - knee) / ${CAP.toFixed(3)});
  float shown = mix(l, held, amount);
  return shown * shown * shown;
}
`
