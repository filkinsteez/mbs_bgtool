import { defaultMix, mixColors } from '../../color/mix'
import { linearToOklab } from '../../color/oklab'
import type { ColorPack } from '../../color/packs'
import { sunriseOrder } from '../../color/saffron'
import type { StagePart } from '../../color/stageFields'
import type { Rgb } from '../../color/srgb'
import type { ComposeInput, Composition, ControlValues, ParamSpec, RecipeContext, RecipeDefinition, UniformMap } from '../../scene'
import { cropExtent, cropForSeed, cropMetrics, framePointToLogo, sunriseDragEnvelope } from './symbolCrops'
import { getSymbolField, SYMBOL_DOMAIN, sampleSymbolField, symbolDarkValue } from './symbolField'

/**
 * Sunrise as one look (`sunset.merged`): a broadly blurred 10:1 crop of the official Meta symbol
 * (`10:1 Meta Symbol : Asset Width`, never showing the whole logo; Figma section 489:16423, 2026-12-10).
 *
 * - Seeds 1..4 are the 4 fixed Position tiles (`Arch`, `Cross`, `Outer`, `Inner`).
 * - Seeds 5..100 cycle through 24 curated "no-fail" 10:1 Meta symbol crops (Shuffle).
 * - Contour-style dragging: the 10:1 symbol crop stays anchored in place; a short drag focuses and
 *   illuminates a localized stretch along the symbol's own sweeping curve, and pulling the arrow
 *   longer expands smoothly into the full wide sweep across the frame.
 * - The layout depends only on `(seed, aspect, drag)` — never on colors or pack. With the shared color
 *   stage on (`withColorMix`), `sunset.merged` outputs its blurred symbol fields + along-curve coordinate
 *   (`lightnessOnly`), and `prepareSunsetSymbolStage` maps it through Saffron-ordered pack-only Oklab stops.
 */

const NO_LIGHT = '#000000'
const MAX_DIRECT_COLORS = 5

export interface SunriseSymbolLayout {
  frameW: number
  frameH: number
  /** Crop name (`Arch`, `Cross`, `Outer`, `Inner`, or curated Shuffle crop). */
  cropName: string
  /** Crop center in logo units. */
  center: [number, number]
  /** Crop width and height in logo units (exact 10:1 scale: cropW = META_LOGO_WIDTH / 10). */
  cropSize: [number, number]
  /** Rotation in degrees. */
  rotate: number
  /** Mirror across x = 0 in logo coordinates before rotating. */
  flip: boolean
  /** Natural focal point on the visible symbol stroke (short-side units from frame center, y down). */
  sun: [number, number]
  /** Unit vector from the symbol stroke outward across the blurred gradient toward open canvas. */
  up: [number, number]
  /** Curve-preserving Contour-style drag envelope. */
  dragOn: boolean
  dragHot: [number, number]
  dragDir: [number, number]
  dragReach: [number, number, number]
  dragFull: number
  dragFocus: number
}

/** The 10:1 Meta symbol crop layout and Contour-style drag envelope for `(seed, aspect, drag)`. */
export function mergedLayout(seed: number, aspect: number, drag?: ControlValues['drag']): SunriseSymbolLayout {
  const frameW = Math.max(aspect, 1)
  const frameH = Math.max(1 / aspect, 1)
  const crop = cropForSeed(seed)
  const [cropW, cropH] = cropExtent(aspect)
  const metrics = cropMetrics(seed, aspect)
  const env = sunriseDragEnvelope(seed, aspect, drag)
  return {
    frameW,
    frameH,
    cropName: crop.name,
    center: [crop.center[0], crop.center[1]],
    cropSize: [cropW, cropH],
    rotate: crop.rotate,
    flip: crop.flip,
    sun: [metrics.focal[0], metrics.focal[1]],
    up: [metrics.outward[0], metrics.outward[1]],
    dragOn: env.on,
    dragHot: [env.hot[0], env.hot[1]],
    dragDir: [env.dir[0], env.dir[1]],
    dragReach: [env.reach[0], env.reach[1], env.reach[2]],
    dragFull: env.fullMix,
    dragFocus: env.focusPow,
  }
}

export interface MergedInput extends ComposeInput {
  /** One share per pack color in pack order; used for direct (non-staged) renders. */
  mix?: readonly number[]
}

/** Composes the 10:1 blurred Meta symbol Sunrise scene. Design params depend only on `(seed, aspect, drag)`. */
export function composeMerged({ pack, controls, seed, aspect, mix }: MergedInput): Composition {
  const L = mergedLayout(seed, aspect, controls.drag)
  const activeMix = { shares: mix ?? defaultMix(pack).shares }
  const on = mixColors(pack, activeMix)
  const activeIndices = on.map(({ color }) => pack.colors.indexOf(color))
  const ordered = sunriseOrder(pack, activeIndices, false)
  const orderedHexes = ordered.map((idx) => pack.colors[idx].hex)
  const slots = [...orderedHexes, NO_LIGHT, NO_LIGHT, NO_LIGHT, NO_LIGHT, NO_LIGHT, NO_LIGHT, NO_LIGHT, NO_LIGHT].slice(0, 8)
  const shareByIdx = new Map(on.map(({ color, share }) => [pack.colors.indexOf(color), share]))
  const rawShares = ordered.map((idx) => shareByIdx.get(idx) ?? 0)
  const total = rawShares.reduce((a, b) => a + b, 0) || 1
  const normShares = rawShares.map((s) => s / total)
  const stops: number[] = []
  let acc = 0
  for (let i = 0; i < 4; i++) {
    acc += normShares[i] ?? 0
    stops.push(i < normShares.length - 1 ? acc : 1)
  }

  return {
    colors: slots,
    params: {
      center: L.center,
      cropSize: L.cropSize,
      rotate: L.rotate,
      flip: L.flip,
      sun: L.sun,
      up: L.up,
      dragOn: L.dragOn,
      dragHot: L.dragHot,
      dragDir: L.dragDir,
      dragReach: L.dragReach,
      dragFull: L.dragFull,
      dragFocus: L.dragFocus,
      directCount: Math.min(MAX_DIRECT_COLORS, orderedHexes.length),
      directStops: stops,
    },
    lens: { bloom: 0, halation: 0, glare: 0, veil: 0 },
    output: { grain: 0, exposure: 0, toe: 0 },
  }
}

/**
 * Legacy-compatible parts hook for `stageFields.ts`: reports the crop's focal light and outward sweep vector
 * in frame coordinates (0..1, y down).
 */
export function mergedParts(params: Record<string, unknown>, aspect: number): StagePart[] {
  const frameW = Math.max(aspect, 1)
  const frameH = Math.max(1 / aspect, 1)
  const sun = (params.sun as number[] | undefined) ?? [0, 0]
  const up = (params.up as number[] | undefined) ?? [0, -1]
  const len = Math.hypot(up[0], up[1]) || 1
  return [
    { kind: 'horizon', light: [sun[0] / frameW + 0.5, sun[1] / frameH + 0.5], sky: [up[0] / len, up[1] / len] },
    { kind: 'spot', at: [sun[0] / frameW + 0.5, sun[1] / frameH + 0.5], radius: 0.45, want: 'lead' },
  ]
}

/** The params that make `sunset.merged` output its raw blurred symbol field for the color stage. */
export function lightnessOnlyParams<T extends Record<string, unknown>>(params: T): T & { lightnessOnly: true } {
  return { ...params, lightnessOnly: true }
}

/** Field sample grid matching the GPU blurred 10:1 Meta symbol, useful for diagnostics and unit tests. */
export interface MergedBands {
  /** The blurred symbol field value in [0, 1] at each cell of a `w x h` grid over the frame. */
  place: Float32Array
  /** Drag envelope presence in [0, 1] at each cell. */
  behind: Float32Array
}

/** Evaluates the blurred 10:1 Meta symbol field on a `w x h` grid over the frame (row 0 at top). */
export function mergedBands(params: Record<string, unknown>, aspect: number, w: number, h: number): MergedBands {
  const frameW = Math.max(aspect, 1)
  const frameH = Math.max(1 / aspect, 1)
  const center = (params.center as number[] | undefined) ?? [-0.43, -0.49]
  const rotate = Number(params.rotate ?? 0)
  const flip = Boolean(params.flip)
  const dragOn = Boolean(params.dragOn)
  const dragHot = (params.dragHot as number[] | undefined) ?? [0, 0]
  const dragDir = (params.dragDir as number[] | undefined) ?? [0, -1]
  const dragReach = (params.dragReach as number[] | undefined) ?? [3, 3, 3]
  const dragFull = Number(params.dragFull ?? 1)
  const dragFocus = Number(params.dragFocus ?? 1)
  const crop = { name: '', center: [center[0], center[1]] as const, rotate, flip }

  const place = new Float32Array(w * h)
  const behind = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = ((x + 0.5) / w - 0.5) * frameW
      const py = ((y + 0.5) / h - 0.5) * frameH
      const [lx, ly] = framePointToLogo(px, py, crop, aspect)
      const s = symbolDarkValue(sampleSymbolField(lx, ly))
      let presence = 1
      let lit = s
      if (dragOn) {
        const dx = px - dragHot[0]
        const dy = py - dragHot[1]
        const along = dx * dragDir[0] + dy * dragDir[1]
        const across = -dx * dragDir[1] + dy * dragDir[0]
        const rx = along >= 0 ? dragReach[0] : dragReach[1]
        const ry = dragReach[2]
        const q2 = (along * along) / Math.max(rx * rx, 1e-4) + (across * across) / Math.max(ry * ry, 1e-4)
        const env = Math.exp(-(q2 ** 0.72))
        presence = env + (1 - env) * dragFull
        const focused = s ** dragFocus
        lit = (focused + (s - focused) * dragFull) * presence
      }
      place[y * w + x] = Math.min(1, Math.max(0, lit))
      behind[y * w + x] = presence
    }
  }
  return { place, behind }
}

// ---------------------------------------------------------------------------------------------------------- recipe

const vec = (key: string, label: string, def: number[], min = -20, max = 20): ParamSpec => ({ kind: 'vector', key, label, min, max, step: 1e-4, default: def })
const num = (key: string, label: string, min: number, max: number, def: number): ParamSpec => ({ kind: 'number', key, label, min, max, step: 1e-4, default: def })

const PARAMS: readonly ParamSpec[] = [
  vec('center', 'Meta symbol crop center (logo units)', [-0.43, -0.49], -2, 2),
  vec('cropSize', 'Meta symbol crop extent (logo units)', [0.1505, 0.0846], 0.01, 2),
  num('rotate', 'Crop rotation (degrees)', -360, 360, 0),
  { kind: 'boolean', key: 'flip', label: 'Mirror crop horizontally', default: false },
  vec('sun', 'Focal point on visible symbol stroke (short sides)', [0, 0], -6, 6),
  vec('up', 'Outward sweep direction (unit vector)', [0, -1], -1, 1),
  { kind: 'boolean', key: 'dragOn', label: 'Contour-style drag envelope active', default: false },
  vec('dragHot', 'Dragged glow center (short sides)', [0, 0], -6, 6),
  vec('dragDir', 'Curve tangent drag direction', [0, -1], -1, 1),
  vec('dragReach', 'Drag glow reach ahead, behind, across (short sides)', [3, 3, 3], 0.01, 20),
  num('dragFull', 'Blend toward full undragged sweep', 0, 1, 1),
  num('dragFocus', 'Curve focus exponent on short drags', 0.5, 4, 1),
  { kind: 'boolean', key: 'lightnessOnly', label: 'Output raw blurred symbol field for the color stage', default: false },
  num('directCount', 'Active direct-render color count', 1, MAX_DIRECT_COLORS, 4),
  vec('directStops', 'Direct-render cumulative stop positions', [0.55, 0.7, 0.85, 1], 0, 1),
]

function uniforms(ctx: RecipeContext): UniformMap {
  const rad = (ctx.num('rotate') * Math.PI) / 180
  const labFlat = new Float32Array(MAX_DIRECT_COLORS * 3)
  const count = Math.max(1, Math.min(MAX_DIRECT_COLORS, Math.round(ctx.num('directCount'))))
  for (let i = 0; i < MAX_DIRECT_COLORS; i++) {
    const c = ctx.colors[Math.min(i, count - 1)] as Rgb
    labFlat.set(linearToOklab(c), 3 * i)
  }
  return {
    uCropCenter: ctx.vec('center'),
    uCropSize: ctx.vec('cropSize'),
    uCropRot: [Math.cos(rad), Math.sin(rad)],
    uCropFlip: ctx.bool('flip') ? -1 : 1,
    uOutward: ctx.vec('up'),
    uDragOn: ctx.bool('dragOn') ? 1 : 0,
    uDragHot: ctx.vec('dragHot'),
    uDragDir: ctx.vec('dragDir'),
    uDragReach: ctx.vec('dragReach'),
    uDragFull: ctx.num('dragFull'),
    uDragFocus: ctx.num('dragFocus'),
    uLightnessOnly: ctx.bool('lightnessOnly') ? 1 : 0,
    uDirectCount: count,
    uDirectLab: labFlat,
    uDirectStops: ctx.vec('directStops'),
  }
}

const FRAGMENT = /* glsl */ `
uniform sampler2D uSymbolField;
uniform vec2 uCropCenter;
uniform vec2 uCropSize;
uniform vec2 uCropRot;
uniform float uCropFlip;
uniform vec2 uOutward;
uniform float uDragOn;
uniform vec2 uDragHot;
uniform vec2 uDragDir;
uniform vec3 uDragReach;
uniform float uDragFull;
uniform float uDragFocus;
uniform int uLightnessOnly;
uniform int uDirectCount;
uniform vec3 uDirectLab[${MAX_DIRECT_COLORS}];
uniform vec4 uDirectStops;

float sunSmooth(float a, float b, float x) {
  float t = clamp((x - a) / max(b - a, 1e-6), 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

vec3 sunDirectGradient(float u) {
  if (uDirectCount <= 1) return saturate(oklabToLinear(uDirectLab[0]));
  vec3 lab = uDirectLab[0];
  float hw = 0.14;
  if (uDirectCount >= 2) lab = mix(lab, uDirectLab[1], sunSmooth(uDirectStops.x - hw, uDirectStops.x + hw, u));
  if (uDirectCount >= 3) lab = mix(lab, uDirectLab[2], sunSmooth(uDirectStops.y - hw, uDirectStops.y + hw, u));
  if (uDirectCount >= 4) lab = mix(lab, uDirectLab[3], sunSmooth(uDirectStops.z - hw, uDirectStops.z + hw, u));
  if (uDirectCount >= 5) lab = mix(lab, uDirectLab[4], sunSmooth(uDirectStops.w - hw, uDirectStops.w + hw, u));
  return saturate(oklabToLinear(lab));
}

vec3 radiance(vec2 uv, vec2 p) {
  // Exact 10:1 Meta symbol coordinates for this pixel.
  vec2 local = (uv - 0.5) * uCropSize;
  local.x *= uCropFlip;
  vec2 rot = vec2(local.x * uCropRot.x - local.y * uCropRot.y, local.x * uCropRot.y + local.y * uCropRot.x);
  vec2 logo = uCropCenter + rot;
  vec2 fieldUv = vec2(
    (logo.x - (${SYMBOL_DOMAIN.xMin.toFixed(4)})) / ${SYMBOL_DOMAIN.width.toFixed(4)},
    (logo.y - (${SYMBOL_DOMAIN.yMin.toFixed(4)})) / ${SYMBOL_DOMAIN.height.toFixed(4)}
  );

  // Cubic B-spline lookup of the Gaussian-blurred official Meta symbol:
  // symLight uses the single true velvety sigma = 0.026 blur matching Figma 469:7 (solid core, crisp open space).
  // symDark blends sigma = 0.026 and 0.044 for rich multi-color Dark mode sweeps without over-smearing.
  vec4 b = clamp(sampleSmooth4(uSymbolField, clamp(fieldUv, 0.0, 1.0)), 0.0, 1.0);
  float symLight = clamp(b.g, 0.0, 1.0);
  float symDark = clamp(0.45 * b.g + 0.55 * b.b, 0.0, 1.0);

  // Smooth normalized coordinate along the sweeping Meta symbol curve (perpendicular to outward sweep),
  // encoded into [0, 1] so subsampledMain's max(c, 0.0) keeps it intact for organic non-parallel boundaries.
  vec2 tang = vec2(-uOutward.y, uOutward.x);
  float diag = max(length(uFrameAspect), 1.0);
  float along = clamp(dot(p, tang) / (0.52 * diag), -1.0, 1.0);
  float along01 = 0.5 + 0.5 * along;

  // Curve-preserving Contour-style drag envelope: keeps the 10:1 Meta symbol's own curved edge on short drags
  // (focusing sym^focusPow and windowing gently along the curve tangent instead of stamping a round dot).
  float litDark = symDark;
  float litLight = symLight;
  if (uDragOn > 0.5) {
    vec2 d = p - uDragHot;
    float alongDrag = dot(d, uDragDir);
    float acrossDrag = dot(d, vec2(-uDragDir.y, uDragDir.x));
    float rx = alongDrag >= 0.0 ? uDragReach.x : uDragReach.y;
    float ry = uDragReach.z;
    float q2 = (alongDrag * alongDrag) / max(rx * rx, 1e-4) + (acrossDrag * acrossDrag) / max(ry * ry, 1e-4);
    float env = exp(-pow(q2, 0.72));
    float presence = mix(env, 1.0, uDragFull);
    float darkFocused = pow(max(symDark, 1e-5), uDragFocus);
    float lightFocused = pow(max(symLight, 1e-5), uDragFocus);
    litDark = clamp(mix(darkFocused, symDark, uDragFull) * presence, 0.0, 1.0);
    litLight = clamp(mix(lightFocused, symLight, uDragFull) * presence, 0.0, 1.0);
  }

#ifdef SUNSET_LIGHTNESS_ONLY
  return vec3(litDark, litLight, along01);
#else
  if (uLightnessOnly == 1) return vec3(litDark, litLight, along01);
  return sunDirectGradient(litDark);
#endif
}
`

const SLOTS = [
  { key: 'stop1', label: 'Stop 1' },
  { key: 'stop2', label: 'Stop 2' },
  { key: 'stop3', label: 'Stop 3' },
  { key: 'stop4', label: 'Stop 4' },
  { key: 'stop5', label: 'Stop 5' },
  { key: 'spare1', label: 'Unused 1' },
  { key: 'spare2', label: 'Unused 2' },
  { key: 'spare3', label: 'Unused 3' },
]

export const sunsetMerged: RecipeDefinition = {
  id: 'sunset.merged',
  mood: 'sunset',
  label: 'Sunrise',
  colorSlots: SLOTS,
  defaultColors: ['#0064E0', '#25C8EE', '#FFD61E', '#FF4F00', NO_LIGHT, NO_LIGHT, NO_LIGHT, NO_LIGHT],
  params: PARAMS,
  fragment: FRAGMENT,
  shaderDefines: (ctx) => (ctx.bool('lightnessOnly') ? ['SUNSET_LIGHTNESS_ONLY'] : []),
  uniforms,
  textures: () => ({ uSymbolField: getSymbolField().texture }),
  radianceScale: 1,
  fromPack: (pack: ColorPack) => composeMerged({ pack, controls: { intensity: 0.5, softness: 0.5, mood: 0.5 }, seed: 1, aspect: 16 / 9 }).colors,
  compose: (input) => composeMerged(input),
}
