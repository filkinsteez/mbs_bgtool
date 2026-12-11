import type { UniformMap } from '../scene'
import { defaultMix, mixColors, mixFromShares, type ColorMix } from './mix'
import { linearToOklab } from './oklab'
import { getPack, isPackId, type ColorPack, type PackId } from './packs'
import { sunriseOrder } from './saffron'
import { hexToLinear } from './srgb'
import { groundColor, lightGroundLevel } from './stageLight'
import { CDF_STEPS, cropMetrics } from '../recipes/sunset/symbolCrops'
import type { ColorStageInput, PreparedColorStage } from './stage'

const MAX_STOPS = 5

/**
 * Computes continuous, wide, boundary-anchored Oklab color stops for Sunrise's blurred 10:1 Meta symbol gradient:
 * - Uses ONLY the active pack's exact hexes (zero stray in-between colors).
 * - Orders active colors via `sunriseOrder` so every adjacent pair honors Saffron's allowed-pair rules.
 * - Each transition `[from, to]` spans continuously between adjacent color cores (zero narrow stripes or flat
 *   plateaus on small shares) while crossing 50/50 at the exact slider boundary `b` via power warp `pow`.
 */
export function sunsetStopTable(pack: ColorPack, mix: ColorMix, lightMode: boolean): {
  hexes: string[]
  labs: [number, number, number][]
  shares: number[]
  /** Start of each transition i -> i+1. */
  transFrom: number[]
  /** End of each transition i -> i+1. */
  transTo: number[]
  /** Power exponent keeping the 50/50 midpoint right on the slider boundary. */
  transPow: number[]
} {
  const on = mixColors(pack, mix)
  const activeIndices = on.map(({ color }) => pack.colors.indexOf(color))
  const ordered = sunriseOrder(pack, activeIndices, lightMode)
  const shareByIndex = new Map(on.map(({ color, share }) => [pack.colors.indexOf(color), share]))
  const rawShares = ordered.map((idx) => shareByIndex.get(idx) ?? 0)
  const total = rawShares.reduce((a, b) => a + b, 0) || 1
  const shares = rawShares.map((s) => s / total)
  const hexes = ordered.map((idx) => pack.colors[idx].hex)
  const labs = hexes.map((hex) => linearToOklab(hexToLinear(hex)))

  const K = shares.length
  const bounds = [0]
  for (let i = 0; i < K; i++) bounds.push(bounds[i] + shares[i])

  // Generous feather margin: small colors peak cleanly at their midpoint with continuous velvety blending on both
  // sides; dominant colors keep a rich pure swatch body before feathering broadly into neighbors.
  const feather = lightMode ? 0.36 : K >= 5 ? 0.28 : 0.24
  const lo = new Array<number>(K)
  const hi = new Array<number>(K)
  for (let i = 0; i < K; i++) {
    const w = shares[i]
    if (i === 0) {
      lo[i] = 0
      hi[i] = Math.max(0.02, Math.min(bounds[1] - 0.02, w - feather))
    } else if (i === K - 1) {
      lo[i] = Math.min(0.98, Math.max(bounds[K - 1] + 0.02, 1 - Math.max(0.02, w - feather)))
      hi[i] = 1
    } else {
      const mid = 0.5 * (bounds[i] + bounds[i + 1])
      const halfCore = Math.max(0, 0.5 * w - feather)
      lo[i] = mid - halfCore
      hi[i] = mid + halfCore
    }
  }

  const transFrom: number[] = []
  const transTo: number[] = []
  const transPow: number[] = []
  for (let i = 0; i < K - 1; i++) {
    const a = hi[i]
    const b = Math.max(a + 0.04, lo[i + 1])
    const boundary = bounds[i + 1]
    // Keep 50/50 midpoint aligned with the slider boundary without creating a steep edge on either side.
    const rel = Math.min(0.78, Math.max(0.22, (boundary - a) / (b - a)))
    const p = Math.log(0.5) / Math.log(rel)
    transFrom.push(a)
    transTo.push(b)
    transPow.push(p)
  }

  return { hexes, labs, shares, transFrom, transTo, transPow }
}

/**
 * GLSL color stage for the 10:1 blurred Meta symbol Sunrise recipe (`sunset.merged`):
 * - Maps the full-resolution broadly blurred symbol field directly through Saffron-ordered pack-only Oklab stops.
 * - Continuous C2 quintic-eased transitions eliminate banding, hard stripes, and Mach edges.
 * - Light mode (Primary on White, Atmospheric on Mist) keeps an airy luminous canvas sweeping smoothly into
 *   rich Meta Blue and deepening organically into dark accents toward the core, matching Slide 5.
 * - Subtle high-frequency TPDF micro-dither across soft gradient edges (Slide 2 at 200%) prevents 8-bit/JPEG banding.
 */
export const SUNSET_SYMBOL_STAGE_GLSL = /* glsl */ `
uniform int uSymCount;
uniform vec3 uSymLab[${MAX_STOPS}];
uniform vec4 uSymFrom;
uniform vec4 uSymTo;
uniform vec4 uSymPow;
uniform float uSymLightMode;
uniform vec3 uSymGroundLab;
uniform float uSymDarkCdf[${CDF_STEPS}];
uniform float uSymLightCdf[${CDF_STEPS}];

float symSampleCdf(float lut[${CDF_STEPS}], float x) {
  float f = clamp(x, 0.0, 1.0) * float(${CDF_STEPS - 1});
  int i = int(floor(f));
  int j = min(i + 1, ${CDF_STEPS - 1});
  return mix(lut[i], lut[j], f - float(i));
}

float symEase(float x) {
  float t = clamp(x, 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

float symTrans(float fromAt, float toAt, float power, float u) {
  float x = clamp((u - fromAt) / max(toAt - fromAt, 1e-5), 0.0, 1.0);
  if (x <= 0.0) return 0.0;
  if (x >= 1.0) return 1.0;
  return symEase(pow(x, power));
}

// Evaluates the Saffron-ordered pack-only Oklab gradient at normalized position u in [0, 1].
vec3 symEvalGradient(float u) {
  if (uSymCount <= 1) return uSymLab[0];
  vec3 lab = uSymLab[0];
  if (uSymCount >= 2) lab = mix(lab, uSymLab[1], symTrans(uSymFrom.x, uSymTo.x, uSymPow.x, u));
  if (uSymCount >= 3) lab = mix(lab, uSymLab[2], symTrans(uSymFrom.y, uSymTo.y, uSymPow.y, u));
  if (uSymCount >= 4) lab = mix(lab, uSymLab[3], symTrans(uSymFrom.z, uSymTo.z, uSymPow.z, u));
  if (uSymCount >= 5) lab = mix(lab, uSymLab[4], symTrans(uSymFrom.w, uSymTo.w, uSymPow.w, u));
  return lab;
}

vec3 colorStage(vec2 uv, vec3 radiance) {
  if (uSymCount <= 0) return radiance;
  float symDark = clamp(radiance.r, 0.0, 1.0);
  float symLight = clamp(radiance.g, 0.0, 1.0);

  vec3 lab;
  if (uSymLightMode > 0.5) {
    // Light mode (Primary on White, Atmospheric on Mist):
    // Airy bright canvas outside the symbol; across the broad blurred outer edge the symbol sweeps purely from
    // White/Mist into vivid Meta Blue (alpha hits full saturation before dark accents enter, preventing any grey
    // wash), then deepens organically into darker accents toward the deepest core (matching Slide 5).
    float rawDepth = clamp((symLight - 0.14) / 0.86, 0.0, 1.0);
    float cdfDepth = symSampleCdf(uSymLightCdf, symLight);
    float inkU = mix(rawDepth, cdfDepth, 0.35);
    float coreU = pow(inkU, 1.55);
    vec3 inkLab = symEvalGradient(coreU);
    float alpha = symEase(clamp((symLight - 0.025) / 0.74, 0.0, 1.0));
    lab = mix(uSymGroundLab, inkLab, alpha);
  } else {
    // Dark mode (Primary Dark, Bold, Elemental, Atmospheric Dark):
    // Full frame sweeps continuously through Saffron-ordered pack colors along the broadly blurred 10:1 symbol.
    float u = symSampleCdf(uSymDarkCdf, symDark);
    lab = symEvalGradient(u);
  }

  // Subtle high-frequency TPDF micro-dither across soft gradient transitions (Slide 2 at 200%) so wide sweeps
  // never band while pure white and pure dark stay clean.
  vec2 pxCoord = gl_FragCoord.xy + uTileOrigin;
  uvec3 h1 = hashKey(ivec3(int(pxCoord.x), int(pxCoord.y), uSeed + 4127));
  uvec3 h2 = pcg3d(h1 ^ uvec3(0x9E3779B9u, 0x85EBCA6Bu, 0xC2B2AE35u));
  float micro = (unitFromUint(h1).x + unitFromUint(h2).x - 1.0);
  float edgeMask = smoothstep(0.03, 0.14, lab.x) * (1.0 - smoothstep(0.93, 0.992, lab.x));
  lab.x = clamp(lab.x + micro * 0.008 * edgeMask, 0.0, 1.0);

  return saturate(oklabToLinear(lab));
}
`

/** Prepares the direct pack-only Saffron-ordered color stage for `sunset.merged`. */
export function prepareSunsetSymbolStage(input: ColorStageInput, defaultPackId: PackId): {
  prepared: PreparedColorStage
  report: { hexes: string[]; light: number[]; reads: number[]; fields: string[] }
} {
  const pack = getPack(isPackId(input.settings.pack) ? input.settings.pack : defaultPackId)
  const mix = mixFromShares(pack, input.settings.shares) ?? defaultMix(pack)
  const level = lightGroundLevel(pack, input.settings)
  const lightMode = level > 0
  const table = sunsetStopTable(pack, mix, lightMode)
  const metrics = cropMetrics(input.ctx.seed, input.ctx.aspect)

  const labFlat = new Float32Array(MAX_STOPS * 3)
  for (let k = 0; k < MAX_STOPS; k++) {
    const lab = table.labs[Math.min(k, table.labs.length - 1)] ?? [0, 0, 0]
    labFlat.set(lab, 3 * k)
  }
  const fromArr = [0, 1, 2, 3].map((i) => table.transFrom[i] ?? 1)
  const toArr = [0, 1, 2, 3].map((i) => table.transTo[i] ?? 1.01)
  const powArr = [0, 1, 2, 3].map((i) => table.transPow[i] ?? 1)
  const groundLab = lightMode ? linearToOklab(groundColor(pack, level)) : [0, 0, 0]

  const uniforms: UniformMap = {
    uSymCount: Math.min(MAX_STOPS, table.labs.length),
    uSymLab: labFlat,
    uSymFrom: fromArr,
    uSymTo: toArr,
    uSymPow: powArr,
    uSymLightMode: lightMode ? 1 : 0,
    uSymGroundLab: groundLab,
    uSymDarkCdf: metrics.darkCdf,
    uSymLightCdf: metrics.lightCdf,
  }

  const prepared: PreparedColorStage = {
    chunk: SUNSET_SYMBOL_STAGE_GLSL,
    uniforms,
    textures: {},
    release() {},
  }
  const report = {
    hexes: table.hexes,
    light: table.shares,
    reads: table.shares,
    fields: table.hexes.map((_, i) => `symbol${i + 1}`),
  }
  return { prepared, report }
}
