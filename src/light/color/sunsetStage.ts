import type { UniformMap } from '../scene'
import { defaultMix, META_BLUE_HEX, mixColors, mixFromShares, type ColorMix } from './mix'
import { linearToOklab } from './oklab'
import { getPack, isPackId, type ColorPack, type PackId } from './packs'
import { sunriseOrder } from './saffron'
import { hexToLinear } from './srgb'
import { groundColor, lightGroundLevel } from './stageLight'
import { CDF_STEPS, cropMetrics } from '../recipes/sunset/symbolCrops'
import type { ColorStageInput, PreparedColorStage } from './stage'

const MAX_STOPS = 5

const ROLE_CHROMA = 0
const ROLE_META_BLUE = 1
const ROLE_DARK_NEUTRAL = 2
const ROLE_LIGHT_NEUTRAL = 3

function stopRole(hex: string, lab: readonly [number, number, number]): number {
  if (hex.toUpperCase() === META_BLUE_HEX) return ROLE_META_BLUE
  const C = Math.hypot(lab[1], lab[2])
  if (C <= 0.056) return lab[0] < 0.56 ? ROLE_DARK_NEUTRAL : ROLE_LIGHT_NEUTRAL
  return ROLE_CHROMA
}

/**
 * Resolves the Light-mode Oklab target for an active pack color:
 * - Meta Blue stays radiant exact `#0064E0`, and Steel keeps its exact `#7CA0B7`.
 * - Primary Near-black (`#1C2B33`) anchors at Chris's Deep Indigo-Navy (`#0C1B76`, L = 0.292, C = 0.153, h = 266.9°)
 *   matching Figma 469:7's commanding deep blue core, shifting toward slate-charcoal only if cranked past 50%.
 * - Atmospheric Near-black and Slate hold deep royal/slate-navy depth at default shares so Atmospheric Light reads
 *   as vivid atmospheric blues rather than dusty grey, opening toward their exact hexes as their sliders are cranked.
 */
function lightModeStopLab(pack: ColorPack, hex: string, share: number): [number, number, number] {
  const base = linearToOklab(hexToLinear(hex))
  if (hex.toUpperCase() === META_BLUE_HEX || base[0] >= 0.56) return base
  if (pack.id === 'primary') {
    const crank = Math.min(1, Math.max(0, (share - 0.5) / 0.4))
    const L = 0.292 - 0.018 * crank
    const C = 0.153 * (1 - 0.65 * crank)
    const rad = ((266.9 - 18 * crank) * Math.PI) / 180
    return [L, C * Math.cos(rad), C * Math.sin(rad)]
  }
  // Atmospheric Light: Near-black -> deep indigo-navy (#0C1B76 register); Slate sits at the deepest core right behind
  // Near-black (L = 0.258 <= 0.295) so the core deepens 100% monotonically with zero lighter corner reversal, opening
  // smoothly toward exact #53606A as the Slate slider is cranked up.
  const crank = Math.min(1, Math.max(0, (share - 0.35) / 0.45))
  if (base[0] < 0.35) {
    const L = 0.295 - 0.016 * crank
    const C = 0.153 * (1 - 0.8 * crank)
    const rad = ((266.9 - 32 * crank) * Math.PI) / 180
    return [L, C * Math.cos(rad), C * Math.sin(rad)]
  }
  const L = 0.258 + (base[0] - 0.258) * crank
  const C = 0.112 + (Math.hypot(base[1], base[2]) - 0.112) * crank
  const rad = ((264 - 23 * crank) * Math.PI) / 180
  return [L, C * Math.cos(rad), C * Math.sin(rad)]
}

/**
 * Resolves Dark-mode Oklab target for an active pack color:
 * - Every pack color uses its exact hex Oklab, with one gentle continuity refinement in Atmospheric Dark:
 *   when Slate (#53606A, L = 0.48) sits at index 0 outside Near-black (#1C2B33, L = 0.28) at low share (<= 20%),
 *   it anchors in a deep smoky slate-blue register (matching Near-black's outer shadow depth so the corner never pops
 *   brighter than the dark band beside it), opening smoothly to exact #53606A as its slider rises.
 */
function darkModeStopLab(pack: ColorPack, hex: string, index: number, orderedHexes: readonly string[], share: number): [number, number, number] {
  const base = linearToOklab(hexToLinear(hex))
  if (
    pack.id === 'atmospheric' &&
    index === 0 &&
    hex.toUpperCase() === '#53606A' &&
    orderedHexes[1]?.toUpperCase() === '#1C2B33'
  ) {
    const crank = Math.min(1, Math.max(0, (share - 0.12) / 0.28))
    const L = 0.245 + (base[0] - 0.245) * crank
    const C = 0.038 + (Math.hypot(base[1], base[2]) - 0.038) * crank
    const rad = ((246 - 5 * crank) * Math.PI) / 180
    return [L, C * Math.cos(rad), C * Math.sin(rad)]
  }
  return base
}

/** Deterministic seeded organic drift parameters per color boundary so neighbouring boundaries are never parallel. */
function boundaryOrganicParams(
  seed: number,
  shares: readonly number[],
): {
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
  // Alternating signs + distinct phases guarantee neighbouring boundaries tilt, fan, and curve away from each other,
  // while scaling each boundary's drift to its narrower neighbour so small 10-15% colors never get pinched away.
  for (let i = 0; i < 4; i++) {
    const sign = i % 2 === 0 ? 1 : -1
    const minS = Math.min(shares[i] ?? 0.15, shares[i + 1] ?? 0.15)
    const maxDrift = Math.min(0.115, 0.018 + 0.3 * minS)
    amp[i] = sign * maxDrift * (0.72 + 0.28 * next())
    phase[i] = (i * 1.75 + next() * 1.3) % (Math.PI * 2)
    softPhase[i] = (i * 2.2 + next() * 1.8) % (Math.PI * 2)
  }
  return { amp, phase, softPhase }
}

/**
 * Computes continuous, chroma-preserving, boundary-anchored Oklab color stops for Sunrise's blurred 10:1 Meta symbol:
 * - Uses ONLY the active pack's colors (zero stray hues).
 * - Orders active colors via `sunriseOrder` so every adjacent pair honors Saffron's allowed-pair rules.
 * - Uses asymmetric soft half-widths tailored to each neighbour's share so wide dominant bands feather luxuriously
 *   while 10-15% accent bands still reach their exact vibrant swatch hex at their heart.
 */
export function sunsetStopTable(
  pack: ColorPack,
  mix: ColorMix,
  lightMode: boolean,
): {
  hexes: string[]
  labs: [number, number, number][]
  roles: number[]
  /** Per-color tonal modulation depth in Oklab L (centered on each color's own band so exact swatches always land). */
  toneDepths: number[]
  shares: number[]
  /** Exact slider boundaries b_1..b_{K-1} in [0, 1]. */
  bounds: number[]
  /** Soft left/right half-widths extending into stop i and stop i+1 around boundary i. */
  halfWidthsL: number[]
  halfWidthsR: number[]
  /** Mean half-width per boundary (retained for callers/tests). */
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
  const rawLabs = hexes.map((hex) => linearToOklab(hexToLinear(hex)))
  const labs = hexes.map((hex, i) =>
    lightMode ? lightModeStopLab(pack, hex, shares[i]) : darkModeStopLab(pack, hex, i, hexes, shares[i]),
  )
  const roles = hexes.map((hex, i) => stopRole(hex, rawLabs[i]))

  const blueRichPack = pack.id === 'primary' || pack.id === 'atmospheric'
  const toneDepths = hexes.map((hex, i) => {
    const L = labs[i][0]
    if (L > 0.91) return 0.0 // Crisp White (#FFFFFF) and Ice (#D7E7EE) stay exact.
    if (hex.toUpperCase() === META_BLUE_HEX) {
      if (lightMode) return 0.14
      return blueRichPack ? 0.15 : 0.115
    }
    if (roles[i] === ROLE_DARK_NEUTRAL) return lightMode ? 0.032 : 0.045
    return 0.026
  })

  const K = shares.length
  const bounds: number[] = []
  let acc = 0
  for (let i = 0; i < K - 1; i++) {
    acc += shares[i]
    bounds.push(acc)
  }

  // Asymmetric soft transition widths per boundary: because symAsymBlend uses quintic C2 ease (reaching 95% purity
  // inside 65% of the half-width), generous 0.72 * share half-widths (capped at 0.32 for 2-3 color packs and 0.25
  // for 4-5 color packs, floor 0.068) produce velvety atmospheric blooms while STILL hitting exact swatch hexes!
  const cap = K <= 3 ? 0.32 : 0.25
  const floor = K <= 3 ? 0.08 : 0.068
  const halfWidthsL = bounds.map((_, i) => Math.min(cap, Math.max(floor, 0.72 * shares[i])))
  const halfWidthsR = bounds.map((_, i) => Math.min(cap, Math.max(floor, 0.72 * shares[i + 1])))
  const halfWidths = bounds.map((_, i) => 0.5 * (halfWidthsL[i] + halfWidthsR[i]))

  return { hexes, labs, roles, toneDepths, shares, bounds, halfWidthsL, halfWidthsR, halfWidths }
}

/**
 * GLSL color stage for the 10:1 blurred Meta symbol Sunrise recipe (`sunset.merged`):
 * - Evaluates Meta Blue along a gamut-safe multi-blue OkLCh ridge passing through Chris's 5-blue spectrum
 *   (Deep Indigo-Navy #0C1B76 -> Deep Royal #0F2EBC -> Vivid Cobalt #173FD5 -> Meta Blue #0064E0 -> Electric #3980F4).
 * - Replaces flat straight-line Cartesian Oklab mixing with:
 *   1) Chromatic blue-bridge transitions between Meta Blue and neutrals (Near-black/Slate/White/Ice/Steel),
 *   2) Chroma-preserving polar OkLCh transitions between chromatic pack neighbours (Bold/Elemental),
 *   3) Exact hue-preserving sRGB gamut mapping instead of channel clipping.
 * - Uses asymmetric C2-smooth boundary blends and organic along-curve drift so every active pack color hits its
 *   exact vibrant swatch hex without ever crushing small 10-15% colors.
 */
export const SUNSET_SYMBOL_STAGE_GLSL = /* glsl */ `
uniform int uSymCount;
uniform vec3 uSymLab[${MAX_STOPS}];
uniform float uSymRole[${MAX_STOPS}];
uniform float uSymTone[${MAX_STOPS}];
uniform float uSymShare[${MAX_STOPS}];
uniform vec4 uSymBounds;
uniform vec4 uSymHalfWL;
uniform vec4 uSymHalfWR;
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

// C2-smooth asymmetric boundary transition on [b - wL, b + wR] that crosses 0.50 exactly at u = b with zero kink.
float symAsymBlend(float u, float b, float wL, float wR) {
  float lo = b - wL;
  float span = max(wL + wR, 1e-4);
  float x = clamp((u - lo) / span, 0.0, 1.0);
  if (x <= 0.0) return 0.0;
  if (x >= 1.0) return 1.0;
  float xb = clamp(wL / span, 0.05, 0.95);
  float p = -0.69314718 / log(xb);
  return symEase(pow(x, p));
}

// Smooth zero-mean organic wave along the Meta symbol curve (along in [-1, 1]) so boundaries curve and drift naturally.
float symCurveWave(float along, float phase) {
  return 0.62 * sin(along * 1.45 + phase) + 0.38 * cos(along * 2.35 - phase * 0.7);
}

// Exact hue- and lightness-preserving sRGB gamut clamp so vivid blues, oranges, yellows and limes never clip
// individual RGB channels into washed-out pastel or shifted hues.
vec3 symOklabToLinear(vec3 lab) {
  vec3 c = oklabToLinear(lab);
  if (all(greaterThanEqual(c, vec3(-1e-4))) && all(lessThanEqual(c, vec3(1.0001)))) {
    return saturate(c);
  }
  float lo = 0.0;
  float hi = 1.0;
  for (int i = 0; i < 7; i++) {
    float mid = 0.5 * (lo + hi);
    vec3 t = oklabToLinear(vec3(lab.x, lab.yz * mid));
    if (all(greaterThanEqual(t, vec3(-1e-4))) && all(lessThanEqual(t, vec3(1.0001)))) lo = mid;
    else hi = mid;
  }
  return saturate(oklabToLinear(vec3(lab.x, lab.yz * lo)));
}

// Smooth multi-blue chromatic ridge in OkLCh passing directly through the 5-blue spectrum and exact Meta Blue:
// Deep Indigo-Navy (#0C1B76) -> Deep Royal (#0F2EBC) -> Vivid Cobalt (#173FD5) -> Meta Blue (#0064E0) -> Bright Blue (#3980F4).
// Hue decreases strictly monotonically with lightness (267 -> 246 deg) so no hue-derivative Mach band forms at #0064E0.
vec3 symBlueAtL(float L) {
  float x = clamp(L, 0.14, 0.99);
  vec3 pts[9] = vec3[9](
    vec3(0.140, 0.068, 267.2),
    vec3(0.220, 0.115, 266.9),
    vec3(0.292, 0.153, 266.5),
    vec3(0.403, 0.220, 265.0),
    vec3(0.458, 0.228, 263.2),
    vec3(0.533, 0.205, 258.8),
    vec3(0.617, 0.188, 257.2),
    vec3(0.750, 0.128, 253.0),
    vec3(0.990, 0.004, 246.0)
  );
  vec3 a = pts[0];
  vec3 b = pts[8];
  for (int i = 0; i < 8; i++) {
    if (x <= pts[i + 1].x) {
      a = pts[i];
      b = pts[i + 1];
      break;
    }
  }
  float t = clamp((x - a.x) / max(b.x - a.x, 1e-5), 0.0, 1.0);
  float C = mix(a.y, b.y, t);
  float h = radians(mix(a.z, b.z, t));
  return vec3(x, C * cos(h), C * sin(h));
}

// Local-band tonal shading: centered on each stop's own region [startK, endK] so every pack color lands cleanly on
// its exact swatch hex at its heart, while Meta Blue sweeps across the rich multi-blue spectrum.
vec3 symShadeColor(int k, float u, float along, float startK, float endK) {
  vec3 lab = uSymLab[k];
  float depth = uSymTone[k];
  float role = uSymRole[k];
  if (depth <= 0.0001) return lab;

  float span = max(endK - startK, 0.06);
  float local = clamp((u - startK) / span, 0.0, 1.0) * 2.0 - 1.0;
  float wave = 0.24 * sin(along * 1.45 + float(k) * 0.95);

  if (role > 0.5 && role < 1.5) {
    float dir = uSymLightMode > 0.5 ? -1.0 : 1.0;
    float s = clamp(dir * local + wave, -1.0, 1.0);
    // Hero Meta Blue (#0064E0, L=0.533) holds broadly through the center, lifting smoothly to Bright Electric Blue
    // (#3980F4) on the brightest crest and deepening cleanly through Vivid Cobalt (#173FD5) and Deep Royal (#0F2EBC).
    float targetL = s >= 0.0
      ? mix(0.533, 0.533 + depth * 0.56, pow(s, 1.45))
      : mix(0.533, 0.533 - depth * 0.74, pow(-s, 0.95));
    return symBlueAtL(targetL);
  }

  float flow = clamp(local * 0.85 + wave, -1.0, 1.0);
  lab.x = clamp(lab.x + depth * flow, 0.06, 0.985);
  float cScale = flow >= 0.0 ? (1.0 - 0.05 * flow) : (1.0 + 0.06 * (-flow));
  lab.yz *= cScale;
  return lab;
}

// Pair-aware transition between adjacent stops: preserves the vivid 5-blue spectrum across Meta Blue <-> neutral
// transitions and preserves chroma via shortest-arc OkLCh across chromatic pack neighbours.
vec3 symBlendPair(vec3 labA, float roleA, vec3 labB, float roleB, float t) {
  if (t <= 0.0) return labA;
  if (t >= 1.0) return labB;
  vec3 cart = mix(labA, labB, t);

  bool aBlue = roleA > 0.5 && roleA < 1.5;
  bool bBlue = roleB > 0.5 && roleB < 1.5;
  bool aDarkN = roleA > 1.5 && roleA < 2.5;
  bool bDarkN = roleB > 1.5 && roleB < 2.5;
  bool aLightN = roleA > 2.5;
  bool bLightN = roleB > 2.5;

  if ((aBlue && bDarkN) || (bBlue && aDarkN)) {
    vec3 ridge = symBlueAtL(cart.x);
    float bell = pow(sin(3.14159265 * t), 0.72);
    return mix(cart, ridge, 0.94 * bell);
  }

  if ((aBlue && bLightN) || (bBlue && aLightN)) {
    vec3 ridge = symBlueAtL(cart.x);
    float bell = sin(3.14159265 * t);
    float neutralC = aLightN ? length(labA.yz) : length(labB.yz);
    float boost = mix(0.72, 0.45, smoothstep(0.022, 0.052, neutralC));
    return mix(cart, ridge, boost * bell);
  }

  float cA = length(labA.yz);
  float cB = length(labB.yz);
  if (cA > 0.04 && cB > 0.04) {
    float hA = atan(labA.z, labA.y);
    float hB = atan(labB.z, labB.y);
    float d = mod(hB - hA + 9.42477796, 6.28318531) - 3.14159265;
    float absD = abs(d);
    float polarW = 0.88 - 0.52 * smoothstep(1.35, 2.38, absD);
    float h = hA + d * t;
    float c = mix(cA, cB, t);
    vec3 polar = vec3(cart.x, c * cos(h), c * sin(h));
    return mix(cart, polar, polarW);
  }

  return cart;
}

// Evaluates the Saffron-ordered pack-only Oklab gradient with organic, non-parallel curving boundaries.
vec3 symEvalOrganicGradient(float u, float along, float organicGain) {
  if (uSymCount <= 1) return symShadeColor(0, u, along, 0.0, 1.0);

  // Per-boundary organic offset along the curve, keeping strict monotonic spacing proportional to each stop's share.
  float b0 = uSymBounds.x + organicGain * uSymDriftAmp.x * symCurveWave(along, uSymDriftPhase.x);
  float b1 = uSymBounds.y + organicGain * uSymDriftAmp.y * symCurveWave(along, uSymDriftPhase.y);
  float b2 = uSymBounds.z + organicGain * uSymDriftAmp.z * symCurveWave(along, uSymDriftPhase.z);
  float b3 = uSymBounds.w + organicGain * uSymDriftAmp.w * symCurveWave(along, uSymDriftPhase.w);

  float minGap1 = max(0.035, 0.58 * uSymShare[1]);
  float minGap2 = max(0.035, 0.58 * uSymShare[2]);
  float minGap3 = max(0.035, 0.58 * uSymShare[3]);
  b0 = clamp(b0, max(0.03, 0.55 * uSymShare[0]), 0.97);
  b1 = clamp(max(b1, b0 + minGap1), 0.03, 0.97);
  b2 = clamp(max(b2, b1 + minGap2), 0.03, 0.97);
  b3 = clamp(max(b3, b2 + minGap3), 0.03, 0.97);

  // Softness varies organically along each boundary's length (0.80x .. 1.24x) so neighbouring edges never read parallel.
  float s0 = mix(1.0, 1.02 + 0.22 * sin(along * 1.5 + uSymSoftPhase.x), organicGain);
  float s1 = mix(1.0, 1.02 + 0.22 * sin(along * 1.7 + uSymSoftPhase.y), organicGain);
  float s2 = mix(1.0, 1.02 + 0.22 * sin(along * 1.6 + uSymSoftPhase.z), organicGain);
  float s3 = mix(1.0, 1.02 + 0.22 * sin(along * 1.8 + uSymSoftPhase.w), organicGain);

  float e0 = uSymCount >= 2 ? b0 : 1.0;
  float e1 = uSymCount >= 3 ? b1 : 1.0;
  float e2 = uSymCount >= 4 ? b2 : 1.0;
  float e3 = uSymCount >= 5 ? b3 : 1.0;

  vec3 lab = symShadeColor(0, u, along, 0.0, e0);
  if (uSymCount >= 2) {
    float t = symAsymBlend(u, b0, uSymHalfWL.x * s0, uSymHalfWR.x * s0);
    if (t > 0.0) {
      vec3 nextLab = symShadeColor(1, u, along, b0, e1);
      lab = symBlendPair(lab, uSymRole[0], nextLab, uSymRole[1], t);
    }
  }
  if (uSymCount >= 3) {
    float t = symAsymBlend(u, b1, uSymHalfWL.y * s1, uSymHalfWR.y * s1);
    if (t > 0.0) {
      vec3 nextLab = symShadeColor(2, u, along, b1, e2);
      lab = symBlendPair(lab, uSymRole[1], nextLab, uSymRole[2], t);
    }
  }
  if (uSymCount >= 4) {
    float t = symAsymBlend(u, b2, uSymHalfWL.z * s2, uSymHalfWR.z * s2);
    if (t > 0.0) {
      vec3 nextLab = symShadeColor(3, u, along, b2, e3);
      lab = symBlendPair(lab, uSymRole[2], nextLab, uSymRole[3], t);
    }
  }
  if (uSymCount >= 5) {
    float t = symAsymBlend(u, b3, uSymHalfWL.w * s3, uSymHalfWR.w * s3);
    if (t > 0.0) {
      vec3 nextLab = symShadeColor(4, u, along, b3, 1.0);
      lab = symBlendPair(lab, uSymRole[3], nextLab, uSymRole[4], t);
    }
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
    // Preserves Figma 469:7's airy crisp White/Mist negative space and velvety Gaussian feather, using a C1-smooth
    // quarter-sine shoulder reaching full 1.0 saturation cleanly by symLight ~ 0.72 (exact zero derivative at 1.0,
    // zero knee crease!) so #3980F4, #0064E0, #173FD5, #0F2EBC, and #0C1B76 all bloom seamlessly at full chroma.
    float alpha = clamp((symLight - 0.01) / 0.71, 0.0, 1.0);
    float feather = pow(sin(1.57079633 * alpha), 1.15);
    float inkU = clamp(pow(clamp((symLight - 0.24) / 0.74, 0.0, 1.0), 1.15), 0.0, 1.0);
    vec3 inkLab = symEvalOrganicGradient(inkU, along, 0.22);
    vec3 base = mix(uSymGroundLab, inkLab, feather);
    float inkBlue = smoothstep(0.06, 0.16, -inkLab.z);
    vec3 ridge = symBlueAtL(base.x);
    float bell = sin(3.14159265 * feather);
    lab = mix(base, ridge, 0.56 * bell * inkBlue);
  } else {
    // Dark mode (Primary Dark, Bold, Elemental, Atmospheric Dark):
    // Broadly blurred 10:1 Meta symbol sweep with organic non-parallel boundaries and rich chromatic depth.
    float u = symSampleCdf(uSymDarkCdf, symDark);
    lab = symEvalOrganicGradient(u, along, 1.0);
  }

  // Subtle high-frequency TPDF micro-dither across soft gradient transitions so wide sweeps never band while
  // pure white and pure dark stay clean.
  vec2 pxCoord = gl_FragCoord.xy + uTileOrigin;
  uvec3 h1 = hashKey(ivec3(int(pxCoord.x), int(pxCoord.y), uSeed + 4127));
  uvec3 h2 = pcg3d(h1 ^ uvec3(0x9E3779B9u, 0x85EBCA6Bu, 0xC2B2AE35u));
  float micro = (unitFromUint(h1).x + unitFromUint(h2).x - 1.0);
  float edgeMask = smoothstep(0.03, 0.14, lab.x) * (1.0 - smoothstep(0.93, 0.992, lab.x));
  lab.x = clamp(lab.x + micro * 0.008 * edgeMask, 0.0, 1.0);

  return symOklabToLinear(lab);
}
`

/** Prepares the direct pack-only Saffron-ordered color stage for `sunset.merged`. */
export function prepareSunsetSymbolStage(
  input: ColorStageInput,
  defaultPackId: PackId,
): {
  prepared: PreparedColorStage
  report: { hexes: string[]; light: number[]; reads: number[]; fields: string[] }
} {
  const pack = getPack(isPackId(input.settings.pack) ? input.settings.pack : defaultPackId)
  const mix = mixFromShares(pack, input.settings.shares) ?? defaultMix(pack)
  const level = lightGroundLevel(pack, input.settings)
  const lightMode = level > 0
  const table = sunsetStopTable(pack, mix, lightMode)
  const metrics = cropMetrics(input.ctx.seed, input.ctx.aspect)
  const organic = boundaryOrganicParams(input.ctx.seed, table.shares)

  const labFlat = new Float32Array(MAX_STOPS * 3)
  const roleFlat = new Float32Array(MAX_STOPS)
  const toneFlat = new Float32Array(MAX_STOPS)
  const shareFlat = new Float32Array(MAX_STOPS)
  for (let k = 0; k < MAX_STOPS; k++) {
    const idx = Math.min(k, table.labs.length - 1)
    const lab = table.labs[idx] ?? [0, 0, 0]
    labFlat.set(lab, 3 * k)
    roleFlat[k] = table.roles[idx] ?? ROLE_CHROMA
    toneFlat[k] = table.toneDepths[idx] ?? 0
    shareFlat[k] = k < table.shares.length ? table.shares[k] : 0
  }
  const boundsArr = [0, 1, 2, 3].map((i) => table.bounds[i] ?? 1)
  const halfWLArr = [0, 1, 2, 3].map((i) => table.halfWidthsL[i] ?? 0.1)
  const halfWRArr = [0, 1, 2, 3].map((i) => table.halfWidthsR[i] ?? 0.1)
  const groundLab = lightMode ? linearToOklab(groundColor(pack, level)) : [0, 0, 0]

  const uniforms: UniformMap = {
    uSymCount: Math.min(MAX_STOPS, table.labs.length),
    uSymLab: labFlat,
    uSymRole: roleFlat,
    uSymTone: toneFlat,
    uSymShare: shareFlat,
    uSymBounds: boundsArr,
    uSymHalfWL: halfWLArr,
    uSymHalfWR: halfWRArr,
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
