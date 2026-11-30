import type { UniformMap } from '../scene'
import type { RampPoint } from './ramps'
import type { StageColor } from './stageSolve'

/**
 * With no white or light color on, the brightest light stays a light shade of the colors that are on instead of
 * turning white (owner, 2026-11-30; stakeholders, 2026-11-23: "white is off, but you still see white, so it feels kind
 * of broken"). White, Ice and the light colors (Cyan, Yellow, Lime) bring the white back by their share.
 *
 * Prototype: the style is picked per render (ColorMixSettings.noWhite, read by prepareColorStage) so the owner can
 * compare them side by side. 0 draws as today.
 *   1  less light: the bright half of the design's light is moved down, most at the top, so it keeps its whole rise
 *      and fall and its brightest light reaches the lightest color's swatch plus TOP_OVER, a light shade of that
 *      color; the darks stay as they are;
 *   2  each color its own light: as 1, but each color's brightest light reaches its own swatch plus TOP_OVER (Meta
 *      Blue a light blue, Near-black a navy, Plum an orchid), with a wider hand-over between the colors so the light
 *      changes gradually from one to the other;
 *   3  less light, with a wider hand-over between the colors.
 */
export type NoWhiteStyle = 0 | 1 | 2 | 3 | 4

let prototypeStyle: NoWhiteStyle = 0

/** Prototype: the style the next frames draw with (prepareColorStage sets it from the scene). */
export function setNoWhiteStyle(style: NoWhiteStyle): void {
  prototypeStyle = style
}

export function noWhiteStyle(): NoWhiteStyle {
  return prototypeStyle
}

/** The colors whose swatch is white or nearly (White, Ice): with either on, bright light may go white. */
const WHITE_HEXES = new Set(['#FFFFFF', '#F2F4F7'])
/** Oklab L over which a color counts as light: Cyan (0.78) counts 0.9, Yellow and Lime in full, Tan (0.70) not. */
const LIGHT_COLOR = [0.7, 0.8] as const
/** The share of White, Ice and the light colors under which the change starts, all of it at 0. */
const OPEN_AT = 0.1
/** How far over the lightest color's swatch (Oklab L) the brightest light goes. */
const TOP_OVER = 0.29
/** The share of the design's light (cube root of luminance) taken as its brightest: thin lines above it are capped. */
const PEAK_SHARE = 0.995
/** How strongly a lighter color counts in the lightest color's lightness, so a color fading out moves it smoothly. */
const LIGHTEST_WEIGHT = 8
/** The lowest top while the colors on are greys, so a grey pair (Slate and Near-black) keeps a light grey shine. */
const GREY_TOP = 0.8
/** Oklab chroma over which a color counts as a color rather than a grey: Near-black is 0.025, Plum 0.11. */
const HUEFUL = [0.03, 0.07] as const
/** The share of the colors on that are colors, not greys, over which the grey top goes away. */
const GREY_SHARE = 0.3

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

const isWhite = (c: StageColor) => WHITE_HEXES.has(c.hex.toUpperCase())

/** How much of the change applies to a mix: none while White, Ice and the light colors hold OPEN_AT or more. */
export function noWhiteAmount(colors: readonly StageColor[]): number {
  let light = 0
  for (const c of colors) light += isWhite(c) ? c.share : c.share * smooth(LIGHT_COLOR[0], LIGHT_COLOR[1], c.lightness)
  return 1 - Math.min(1, light / OPEN_AT)
}

/** The lowest top for a mix of greys, none once a fair share of the colors on have a hue. */
function greyTop(colors: readonly StageColor[]): number {
  let share = 0
  let hueful = 0
  for (const c of colors) {
    if (isWhite(c)) continue
    share += c.share
    hueful += c.share * smooth(HUEFUL[0], HUEFUL[1], c.chroma)
  }
  return GREY_TOP * (1 - smooth(0, GREY_SHARE, share > 0 ? hueful / share : 1))
}

/** The lightness of the lightest color that is on (not White or Ice), a lighter color counting more. */
function lightest(colors: readonly StageColor[]): number {
  let weight = 0
  let lightness = 0
  for (const c of colors) {
    if (isWhite(c)) continue
    const w = c.share * Math.exp(LIGHTEST_WEIGHT * c.lightness)
    weight += w
    lightness += w * c.lightness
  }
  return weight > 0 ? lightness / weight : 1
}

/** The top for the whole picture (Oklab L): the lightest color's swatch plus TOP_OVER, a grey pair's floor. */
export function noWhiteTop(colors: readonly StageColor[]): number {
  return Math.max(lightest(colors) + TOP_OVER, greyTop(colors))
}

const peaks = new WeakMap<Float32Array, number>()

/** The design's brightest light as the picture shows it (cube root of luminance), from its light on the stage grid. */
export function designPeak(seen: Float32Array): number {
  let peak = peaks.get(seen)
  if (peak === undefined) {
    const sorted = Float32Array.from(seen).sort()
    peak = sorted[Math.min(sorted.length - 1, Math.floor(PEAK_SHARE * sorted.length))] ?? 1
    peaks.set(seen, peak)
  }
  return peak
}

/**
 * Each color's own top for styles 2 and 4 (Oklab L): its swatch plus TOP_OVER (style 2) or DARK_OVER (style 4), at
 * most the whole picture's top and at least a grey pair's floor; 2, none, for White and Ice.
 */
export function noWhiteTops(colors: readonly StageColor[], style: NoWhiteStyle = prototypeStyle): number[] {
  const floor = greyTop(colors)
  const whole = noWhiteTop(colors)
  const over = style === 4 ? DARK_OVER : TOP_OVER
  return colors.map((c) => (isWhite(c) ? 2 : Math.max(Math.min(c.lightness + over, whole), floor)))
}

/** How far over a dark color's swatch its brightest light goes in style 4. */
const DARK_OVER = 0.4

/**
 * The stage's uniforms: how much applies, the design's peak light, the whole picture's top and the style. `seen` is
 * the design's light as the picture shows it, on the stage grid; without it nothing changes.
 */
export function noWhiteUniforms(colors: readonly StageColor[], seen: Float32Array | undefined, style: NoWhiteStyle = prototypeStyle): UniformMap {
  if (style === 0 || !seen) return { uMixNoWhite: [0, 1, 2, 0] }
  return { uMixNoWhite: [noWhiteAmount(colors), designPeak(seen), noWhiteTop(colors), byColor(style) ? 2 : 1] }
}

/** How much wider the hand-over between two colors is (1 as today), for styles 2 and 3. */
export function noWhiteWidening(colors: readonly StageColor[], style: NoWhiteStyle = prototypeStyle): number {
  return style === 2 || style === 3 || style === 4 ? 1 + WIDER * noWhiteAmount(colors) : 1
}

/** Whether a style moves each color's light to its own top (2, and 4 with the dark colors' tops higher). */
const byColor = (style: NoWhiteStyle) => style === 2 || style === 4

/**
 * In styles 1 and 3, a color's shades over its most colorful one keep at least PALE_CHROMA of that chroma, less toward
 * white (PALE_FADE), so a dark color's pale shades read as a light shade of it, not grey: Primary's Near-black goes a
 * light slate blue. Colors whose pale shades already have that much (Meta Blue, Plum, Forest) and the greys keep theirs.
 */
export function noWhiteRamp(ramp: readonly RampPoint[], colors: readonly StageColor[], style: NoWhiteStyle = prototypeStyle): readonly RampPoint[] {
  if (style !== 1 && style !== 3) return ramp
  const amount = noWhiteAmount(colors)
  if (amount <= 0) return ramp
  let most = 0
  for (let k = 1; k < ramp.length; k++) if (ramp[k][1] > ramp[most][1]) most = k
  const floor = PALE_CHROMA * ramp[most][1]
  return ramp.map((p, k) => (k <= most || p[1] <= 0 ? p : ([p[0], Math.max(p[1], amount * floor * (1 - smooth(PALE_FADE[0], PALE_FADE[1], p[0]))), p[2]] as const)))
}

const PALE_CHROMA = 0.75
const PALE_FADE = [0.55, 1.05] as const
/** How much wider the hand-over gets in styles 2 and 3 with all of the change on (1 more is twice as wide). */
const WIDER = 3
/** The light (cube root of luminance) under which the darks stay as they are. */
const MOVE_FROM = 0.3
/** The soft cap over the top for thin lines brighter than the design's peak: where it starts under the top, and its reach. */
const CAP_UNDER = 0.03
const CAP = 0.06

/**
 * GLSL: `float noWhiteLight(float yE, float top, float whiteShare)`, the pixel's luminance after exposure with the
 * bright half moved down under the top. Needs uMixCount, uMixField and mixFieldValue from the stage.
 */
export const NO_WHITE_GLSL = /* glsl */ `
uniform vec4 uMixNoWhite;

// White's and Ice's share of the pixel (their own lightness is over 0.95): there the light keeps its white.
float noWhiteWhiteShare(vec4 fa, vec4 fb) {
  float total = 0.0;
  float white = 0.0;
  for (int k = 0; k < 5; k++) {
    if (k >= uMixCount) continue;
    float f = max(mixFieldValue(int(uMixField[k].x + 0.5), fa, fb), 0.0);
    total += f;
    if (uMixField[k].z > 0.857) white += f;
  }
  return total > 1e-9 ? white / total : 0.0;
}

// The top at this pixel: the whole picture's (uMixNoWhite.z), or in style 2 each color's own top (uMixField[k].w)
// averaged by the shares of the colors holding the pixel.
float noWhiteTop(vec4 fa, vec4 fb) {
  if (uMixNoWhite.w < 1.5 || uMixNoWhite.w > 2.5) return uMixNoWhite.z;
  float w = 0.0;
  float top = 0.0;
  for (int k = 0; k < 5; k++) {
    if (k >= uMixCount || uMixField[k].w > 1.5) continue;
    float f = max(uMixField[k].y * mixFieldValue(int(uMixField[k].x + 0.5), fa, fb), 0.0);
    w += f;
    top += f * uMixField[k].w;
  }
  return w > 1e-9 ? top / w : 2.0;
}

float noWhiteLight(float yE, float top, float whiteShare) {
  float amount = uMixNoWhite.x * (1.0 - whiteShare) * (1.0 - smoothstep(0.95, 1.05, top));
  if (amount <= 0.0) return yE;
  // The design's light moved down by how far its peak is over the top, all of that at the peak and none in the darks,
  // so the bright half keeps its whole rise and fall.
  float l = pow(max(yE, 0.0), 1.0 / 3.0);
  float over = max(uMixNoWhite.y - top, 0.0);
  float held = l - over * smoothstep(${MOVE_FROM.toFixed(3)}, max(uMixNoWhite.y, ${(MOVE_FROM + 0.1).toFixed(3)}), l);
  // Thin lines brighter than the design's peak level off just over the top.
  float knee = top - ${CAP_UNDER.toFixed(3)};
  if (held > knee) held = knee + ${CAP.toFixed(3)} * tanh((held - knee) / ${CAP.toFixed(3)});
  float shown = mix(l, held, amount);
  return shown * shown * shown;
}
`
