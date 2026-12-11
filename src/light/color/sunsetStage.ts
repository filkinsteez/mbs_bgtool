import type { UniformMap } from '../scene'
import { defaultMix, META_BLUE_HEX, mixColors, mixFromShares, type ColorMix } from './mix'
import { linearToOklab } from './oklab'
import { getPack, isPackId, type ColorPack, type PackId } from './packs'
import { rampFor, rampOklab } from './ramps'
import { sunriseOrder } from './saffron'
import { hexToLinear } from './srgb'
import { groundColor, lightGroundLevel } from './stageLight'
import { CDF_STEPS, cropMetrics } from '../recipes/sunset/symbolCrops'
import type { ColorStageInput, PreparedColorStage } from './stage'

const MAX_STOPS = 5

/**
 * Resolves the Light-mode Oklab target for an active pack color:
 * - Meta Blue stays radiant exact `#0064E0`.
 * - Primary Near-black (`#1C2B33`) follows Primary's deep royal cobalt-navy register (L ~ 0.305, h ~ 260°,
 *   matching Figma 469:7's commanding deep blue core where white text reads crisply, with zero stray lavender
 *   and zero dull matte charcoal!), deepening further toward slate-charcoal only if cranked past 55%.
 * - Atmospheric dark accents (Slate, Near-black) soften cleanly along their ramps so Atmospheric Light stays airy.
 */
function lightModeStopLab(pack: ColorPack, hex: string, share: number): [number, number, number] {
  const base = linearToOklab(hexToLinear(hex))
  if (hex.toUpperCase() === META_BLUE_HEX || base[0] >= 0.52) return base
  if (pack.id === 'primary') {
    const crank = Math.min(1, Math.max(0, (share - 0.5) / 0.4))
    // Deep commanding royal cobalt-navy matching Meta Blue's deep ramp (h ~ 264°, L ~ 0.285 -> exact 469:7
    // core depth so white text pops cleanly with zero stray lavender), shifting toward slate-navy if cranked high.
    const L = 0.285 - 0.025 * crank
    const C = 0.168 * (1 - 0.62 * crank)
    const rad = (264 * Math.PI) / 180
    return [L, C * Math.cos(rad), C * Math.sin(rad)]
  }
  const ramp = rampFor(hex, pack.id)
  if (!ramp) return base
  const crank = Math.min(1, Math.max(0, (share - 0.4) / 0.45))
  // Atmospheric Light: keep Slate and Near-black cool steel-blue/deep-navy so dense cores feel luminous and cohesive.
  const targetL = base[0] < 0.35 ? 0.34 - 0.07 * crank : 0.48 - 0.07 * crank
  const shaded = rampOklab(ramp, targetL)
  return [shaded[0], shaded[1] - 0.010 * (1 - crank), shaded[2] - 0.055 * (1 - crank)]
}

/** Deterministic seeded organic drift parameters per color boundary so neighbouring boundaries are never parallel. */
function boundaryOrganicParams(seed: number): {
  amp: [number, number, number, number]
  phase: [number, number, number, number]
  softPhase: [number, number, number, number]
} {
  let state = (Math.imul((Math.round(seed) | 0) ^ 0x517cc1b7, 0x9e3779b1) ^ 0x85ebca6b) >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let r = Math.imul(state ^ (state >>> 15), 1 | state)
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
  const amp: [number, number, number, number] = [0, 0, 0, 0]
  const phase: [number, number, number, number] = [0, 0, 0, 0]
  const softPhase: [number, number, number, number] = [0, 0, 0, 0]
  // Alternating signs + distinct phases guarantee neighbouring boundaries tilt, fan, and curve away from each other.
  for (let i = 0; i < 4; i++) {
    const sign = i % 2 === 0 ? 1 : -1
    amp[i] = sign * (0.115 + 0.065 * next())
    phase[i] = (i * 1.75 + next() * 1.3) % (Math.PI * 2)
    softPhase[i] = (i * 2.2 + next() * 1.8) % (Math.PI * 2)
  }
  return { amp, phase, softPhase }
}

/**
 * Computes continuous, wide, boundary-anchored Oklab color stops for Sunrise's blurred 10:1 Meta symbol gradient:
 * - Uses ONLY the active pack's colors (zero stray in-between hues).
 * - Orders active colors via `sunriseOrder` so every adjacent pair honors Saffron's allowed-pair rules.
 * - Ensures generous minimum transition widths so small 10–15% colors bloom softly (zero thin neon worms or
 *   sharp rainbow stripes) while crossing 50/50 at each slider boundary.
 */
export function sunsetStopTable(pack: ColorPack, mix: ColorMix, lightMode: boolean): {
  hexes: string[]
  labs: [number, number, number][]
  /** Per-color tonal breathing depth in Oklab L (highest on Meta Blue and Near-black so no flat walls ever form). */
  toneDepths: number[]
  shares: number[]
  /** Exact slider boundaries b_1..b_{K-1} in [0, 1]. */
  bounds: number[]
  /** Generous soft half-widths around each boundary (before organic along-curve variation). */
  halfWidths: number[]
} {
  const on = mixColors(pack, mix)
  const activeIndices = on.map(({ color }) => pack.colors.indexOf(color))
  const ordered = sunriseOrder(pack, activeIndices, lightMode)
  const shareByIndex = new Map(on.map(({ color, share }) => [pack.colors.indexOf(color), share]))
  const rawShares = ordered.map((idx) => shareByIndex.get(idx) ?? 0)
  const total = rawShares.reduce((a, b) => a + b, 0) || 1
  const shares = rawShares.map((s) => s / total)
  const hexes = ordered.map((idx) => pack.colors[idx].hex)
  const labs = hexes.map((hex, i) => (lightMode ? lightModeStopLab(pack, hex, shares[i]) : linearToOklab(hexToLinear(hex))))

  // Per-color internal luminous tonal modulation (in Oklab L) so large color regions—especially Meta Blue and
  // Near-black—carry rich continuous light and shadow rather than a flat uniform paint slab.
  const toneDepths = hexes.map((hex, i) => {
    const L = labs[i][0]
    if (L > 0.94) return 0.0 // Pure White stays crisp white.
    if (hex.toUpperCase() === META_BLUE_HEX) return lightMode ? 0.075 : 0.175
    if (L < 0.35) return lightMode ? 0.055 : 0.125
    if (L > 0.82) return 0.045
    return 0.08
  })

  const K = shares.length
  const bounds: number[] = []
  let acc = 0
  for (let i = 0; i < K - 1; i++) {
    acc += shares[i]
    bounds.push(acc)
  }

  // Generous velvety transition half-widths around every boundary:
  // - Wide enough that small colors bloom softly as atmospheric glows instead of narrow stripes.
  // - Keeps Yellow/Teal/Orange vibrant while feathering dominant colors (like Meta Blue and Primary Near-black) broadly.
  const halfWidths = bounds.map((_, i) => {
    const minNeighbor = Math.min(shares[i], shares[i + 1])
    const maxNeighbor = Math.max(shares[i], shares[i + 1])
    const floor = K >= 5 ? 0.135 : K === 4 ? 0.13 : 0.22
    return Math.min(0.34, Math.max(floor, 0.32 * maxNeighbor + 0.38 * minNeighbor))
  })

  return { hexes, labs, toneDepths, shares, bounds, halfWidths }
}

/**
 * GLSL color stage for the 10:1 blurred Meta symbol Sunrise recipe (`sunset.merged`):
 * - Combines the broadly blurred 10:1 Meta symbol field with independent, organic along-the-curve boundary drift
 *   and varying edge softness so neighbouring color boundaries are NEVER parallel and never read as flat rainbow rings.
 * - Adds continuous luminous tonal modulation along each color's own hue (especially Meta Blue and Near-black) so
 *   dominant colors carry glowing light and rich depth instead of flat uniform walls.
 * - Enforces Saffron-ordered pack-only Oklab transitions with zero stray hues and subtle anti-banding micro-dither.
 */
export const SUNSET_SYMBOL_STAGE_GLSL = /* glsl */ `
uniform int uSymCount;
uniform vec3 uSymLab[${MAX_STOPS}];
uniform float uSymTone[${MAX_STOPS}];
uniform vec4 uSymBounds;
uniform vec4 uSymHalfW;
uniform vec4 uSymDriftAmp;
uniform vec4 uSymDriftPhase;
uniform vec4 uSymSoftPhase;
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

// Smooth zero-mean organic wave along the Meta symbol curve (along in [-1, 1]) so boundaries curve and drift naturally.
float symCurveWave(float along, float phase) {
  return 0.62 * sin(along * 1.45 + phase) + 0.38 * cos(along * 2.35 - phase * 0.7);
}

// Applies subtle luminous depth along a color's own Oklab hue so large regions (especially Meta Blue and Near-black)
// carry organic glow and shadow instead of reading as a flat uniform paint wall.
vec3 symShadeColor(int k, float field, float along) {
  vec3 lab = uSymLab[k];
  float depth = uSymTone[k];
  if (depth <= 0.0001) return lab;
  // Smooth 2D light flow: rich deep shadow in the outer corner rising organically through exact pack color to a
  // softly glowing lit arc along the curve, so Meta Blue and Near-black always carry real atmospheric light.
  float flow = clamp((field - 0.48) * 1.45 + 0.42 * sin(along * 1.45 + float(k) * 0.95), -1.0, 1.0);
  float dL = depth * flow;
  lab.x = clamp(lab.x + dL, 0.08, 0.985);
  // Deepening keeps rich saturation; gentle lifting softens chroma slightly without washing out to white.
  float cScale = flow >= 0.0 ? (1.0 - 0.12 * flow * (depth / 0.175)) : (1.0 + 0.10 * (-flow));
  lab.yz *= cScale;
  // In Dark mode, low-chroma dark grounds (Primary Near-black) warm subtly toward deep midnight slate-blue as they
  // lift toward the glow so they read as atmospheric depth rather than flat matte charcoal.
  if (uSymLightMode < 0.5 && lab.x < 0.42 && length(lab.yz) < 0.045) {
    float lift = smoothstep(-0.2, 0.8, flow);
    lab.yz += vec2(-0.008, -0.032) * lift;
  }
  return lab;
}

// Evaluates the Saffron-ordered pack-only Oklab gradient with organic, non-parallel curving boundaries.
vec3 symEvalOrganicGradient(float u, float field, float along, float organicGain) {
  if (uSymCount <= 1) return symShadeColor(0, field, along);

  // Per-boundary organic offset along the curve, kept strictly monotonically ordered so only Saffron-allowed
  // adjacent pairs ever blend.
  float b0 = uSymBounds.x + organicGain * uSymDriftAmp.x * symCurveWave(along, uSymDriftPhase.x);
  float b1 = uSymBounds.y + organicGain * uSymDriftAmp.y * symCurveWave(along, uSymDriftPhase.y);
  float b2 = uSymBounds.z + organicGain * uSymDriftAmp.z * symCurveWave(along, uSymDriftPhase.z);
  float b3 = uSymBounds.w + organicGain * uSymDriftAmp.w * symCurveWave(along, uSymDriftPhase.w);

  // Clamp inside [0.03, 0.97] and enforce strict ordering b0 < b1 < b2 < b3.
  b0 = clamp(b0, 0.03, 0.97);
  b1 = clamp(max(b1, b0 + 0.04), 0.03, 0.97);
  b2 = clamp(max(b2, b1 + 0.04), 0.03, 0.97);
  b3 = clamp(max(b3, b2 + 0.04), 0.03, 0.97);

  // Softness varies organically along each boundary's length (0.76x .. 1.38x) so no two edges feel evenly spaced.
  float w0 = uSymHalfW.x * mix(1.0, 1.07 + 0.31 * sin(along * 1.5 + uSymSoftPhase.x), organicGain);
  float w1 = uSymHalfW.y * mix(1.0, 1.07 + 0.31 * sin(along * 1.7 + uSymSoftPhase.y), organicGain);
  float w2 = uSymHalfW.z * mix(1.0, 1.07 + 0.31 * sin(along * 1.6 + uSymSoftPhase.z), organicGain);
  float w3 = uSymHalfW.w * mix(1.0, 1.07 + 0.31 * sin(along * 1.8 + uSymSoftPhase.w), organicGain);

  vec3 lab = symShadeColor(0, field, along);
  if (uSymCount >= 2) {
    float t = symEase((u - (b0 - w0)) / max(2.0 * w0, 1e-4));
    lab = mix(lab, symShadeColor(1, field, along), t);
  }
  if (uSymCount >= 3) {
    float t = symEase((u - (b1 - w1)) / max(2.0 * w1, 1e-4));
    lab = mix(lab, symShadeColor(2, field, along), t);
  }
  if (uSymCount >= 4) {
    float t = symEase((u - (b2 - w2)) / max(2.0 * w2, 1e-4));
    lab = mix(lab, symShadeColor(3, field, along), t);
  }
  if (uSymCount >= 5) {
    float t = symEase((u - (b3 - w3)) / max(2.0 * w3, 1e-4));
    lab = mix(lab, symShadeColor(4, field, along), t);
  }
  return lab;
}

vec3 colorStage(vec2 uv, vec3 radiance) {
  if (uSymCount <= 0) return radiance;
  float symDark = clamp(radiance.r, 0.0, 1.0);
  float symLight = clamp(radiance.g, 0.0, 1.0);
  float along = clamp(radiance.b * 2.0 - 1.0, -1.0, 1.0);

  vec3 lab;
  if (uSymLightMode > 0.5) {
    // Light mode (Primary on White, Atmospheric on Mist):
    // True velvety Gaussian-blur optics directly from the sigma = 0.036 blurred 10:1 Meta symbol:
    // pure crisp White/Mist negative space where symLight -> 0, buttery Gaussian feather through radiant
    // Meta Blue (#0064E0), and deep commanding royal cobalt-navy core where symLight -> 1 (matching 469:7).
    float alpha = clamp((symLight - 0.01) / 0.92, 0.0, 1.0);
    // Pure linear-power Gaussian roll-off (no S-curve steepening) preserves Figma 469:7's exact velvety feather.
    float feather = pow(alpha, 0.94);
    float inkU = clamp(pow(symLight, 1.35), 0.0, 1.0);
    vec3 inkLab = symEvalOrganicGradient(inkU, symLight, along, 0.22);
    lab = mix(uSymGroundLab, inkLab, feather);
  } else {
    // Dark mode (Primary Dark, Bold, Elemental, Atmospheric Dark):
    // Broadly blurred 10:1 Meta symbol sweep with organic non-parallel boundaries and rich luminous tonal depth.
    float u = symSampleCdf(uSymDarkCdf, symDark);
    lab = symEvalOrganicGradient(u, symDark, along, 1.0);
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
  const organic = boundaryOrganicParams(input.ctx.seed)

  const labFlat = new Float32Array(MAX_STOPS * 3)
  const toneFlat = new Float32Array(MAX_STOPS)
  for (let k = 0; k < MAX_STOPS; k++) {
    const idx = Math.min(k, table.labs.length - 1)
    const lab = table.labs[idx] ?? [0, 0, 0]
    labFlat.set(lab, 3 * k)
    toneFlat[k] = table.toneDepths[idx] ?? 0
  }
  const boundsArr = [0, 1, 2, 3].map((i) => table.bounds[i] ?? 1)
  const halfWArr = [0, 1, 2, 3].map((i) => table.halfWidths[i] ?? 0.15)
  const groundLab = lightMode ? linearToOklab(groundColor(pack, level)) : [0, 0, 0]

  const uniforms: UniformMap = {
    uSymCount: Math.min(MAX_STOPS, table.labs.length),
    uSymLab: labFlat,
    uSymTone: toneFlat,
    uSymBounds: boundsArr,
    uSymHalfW: halfWArr,
    uSymDriftAmp: organic.amp,
    uSymDriftPhase: organic.phase,
    uSymSoftPhase: organic.softPhase,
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
