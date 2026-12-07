import { MAX_SCATTER_BLURS, type RecipeContext, type RecipeProgram, type ScatterBlur, type UniformMap } from '../scene'
import { LightEngineError, type Gpu, type Target } from './gl'
import { AREA_RESAMPLE_SHADER, blurLevel, edgeLevels, halve, halvings, LENS_GRID_TEXELS, lensGather, MIX_SHADER, samplingLevels, type Halvings } from './passes'
import { NO_PROFILE, type Profiler } from './profile'
import { buildRecipeShader } from './recipeShader'

/**
 * Scatter sources render at a working size that keeps the smallest blur at
 * least MIN_BLUR_PIXELS wide, within these short sides. The size does not
 * depend on the output size, so previews and exports scatter the same light.
 */
const MIN_BLUR_PIXELS = 4
const MIN_SHORT_SIDE = 256
const MAX_SHORT_SIDE = 1024
/** The working short sides: MIN_SHORT_SIDE times 2^(k/4), up to MAX_SHORT_SIDE. */
const SIDE_RUNGS = Array.from({ length: 9 }, (_, k) => Math.round(MIN_SHORT_SIDE * 2 ** (k / 4)))
/** Past a rung, up to this times its width the source also renders at the rung below, blended in (workingSides). */
const SIDE_BLEND_SPAN = 1.06

/**
 * The shared sources' working short side for a smallest blur that needs `ideal` pixels on the short side: the rung
 * at or above it, or the render's own short side if that is smaller. Between rungs the size stays put; a size that
 * followed the blur pixel by pixel moved the thin light's samples on its pixels at each step and the picture
 * jumped. Just past a rung, the rung below renders too and blends in, `lowerShare` of it at the rung itself down
 * to none at SIDE_BLEND_SPAN times it, so passing a rung doesn't jump either.
 */
export function workingSides(ideal: number, renderShort: number): { side: number; lower: number | null; lowerShare: number } {
  const top = Math.min(MAX_SHORT_SIDE, renderShort)
  const sides = [...SIDE_RUNGS.filter((rung) => rung < top), top]
  const found = sides.findIndex((side) => side >= ideal)
  const at = found < 0 ? sides.length - 1 : found
  const lower = at > 0 ? sides[at - 1] : null
  if (lower === null || ideal >= lower * SIDE_BLEND_SPAN) return { side: sides[at], lower: null, lowerShare: 0 }
  const x = Math.max(0, Math.log(ideal / lower) / Math.log(SIDE_BLEND_SPAN))
  return { side: sides[at], lower, lowerShare: 1 - x * x * (3 - 2 * x) }
}
/** Short sides a recipe may ask for with ScatterBlur.size. */
const MIN_SIZED_SIDE = 8
const MAX_SIZED_SIDE = 2048

/**
 * A lens source renders this many pixels per grid texel along each axis, one sample each, and is averaged down
 * to the grid: 16 samples per texel for sharp outlines, spread over enough pixels to keep the GPU busy.
 */
const LENS_SOURCE_SCALE = 4

/** One source render: which light, at which short side, with how many samples per texel axis. */
interface SourceSpec {
  key: string
  kind: ScatterBlur['source']
  short: number
  width: number
  height: number
  subsamples: number
  /** For a lens entry: the grid the source is averaged down to before the gather. */
  grid?: { short: number; width: number; height: number }
  /** At the shared working side (workingSides), which may blend in the rung below. */
  shared?: boolean
}

export type EngineUniforms = (width: number, height: number, origin: number[], pixel: number, subsamples: number) => UniformMap

export interface ScatterOutput {
  /**
   * `uScatter<i>` per blur, for the radiance and composite shaders, and `uScatterB<i>`: the same blur with the
   * edges of the level before, while the blur has only just passed an edge level switch (else the same texture).
   */
  textures: Record<string, Target>
  /**
   * `uScatterMap<i>` and `uScatterMapB<i>` per blur: frame uv to the texture's uv (xy scale, zw offset), and
   * `uScatterMix<i>`, the share of `uScatterB<i>` in what the shaders read.
   */
  uniforms: UniformMap
  release(): void
}

const IDENTITY_MAP = [1, 1, 0, 0] as const

/** Renders the recipe's scatter sources and blurs them; the caller releases the result after its last draw. */
export function runScatter(
  gpu: Gpu,
  program: RecipeProgram,
  ctx: RecipeContext,
  renderWidth: number,
  renderHeight: number,
  engine: EngineUniforms,
  profiler: Profiler = NO_PROFILE,
): ScatterOutput {
  const blurs = program.scatter ?? []
  if (blurs.length === 0) return { textures: {}, uniforms: {}, release: () => {} }
  if (blurs.length > MAX_SCATTER_BLURS) throw new LightEngineError(`${program.id} asks for ${blurs.length} scatter blurs; at most ${MAX_SCATTER_BLURS}.`)
  const radii = blurs.map((blur) => {
    const radius = blur.radius(ctx)
    if (!Number.isFinite(radius) || radius < 0) throw new LightEngineError(`${program.id} scatter radius ${radius} is not a finite number >= 0.`)
    return radius
  })
  const lens = blurs.map((blur, i) => blur.shape === 'lens' && radii[i] > 0)
  const sized = blurs.map((blur, i) => {
    if (lens[i]) return Math.min(MAX_SIZED_SIDE, Math.max(MIN_SIZED_SIDE, Math.ceil(LENS_GRID_TEXELS / radii[i])))
    if (!blur.size) return null
    const asked = blur.size(ctx)
    if (!Number.isFinite(asked) || asked <= 0) throw new LightEngineError(`${program.id} scatter size ${asked} is not a finite number > 0.`)
    return Math.min(MAX_SIZED_SIDE, Math.max(MIN_SIZED_SIDE, Math.round(asked)))
  })
  const shared = radii.filter((radius, i) => sized[i] === null && radius > 0)
  const smallest = shared.length > 0 ? Math.min(...shared) : 1
  const renderShort = Math.min(renderWidth, renderHeight)
  const working = workingSides(MIN_BLUR_PIXELS / smallest, renderShort)
  const sharedShort = working.side
  const spec = (kind: ScatterBlur['source'], short: number, subsamples: number): SourceSpec => ({
    key: `${kind} ${short} ${subsamples}`,
    kind,
    short,
    width: Math.max(1, Math.round((renderWidth * short) / renderShort)),
    height: Math.max(1, Math.round((renderHeight * short) / renderShort)),
    subsamples,
  })
  const specs = blurs.map((blur, i): SourceSpec => {
    const size = sized[i]
    if (size === null) return { ...spec(blur.source, sharedShort, renderShort > sharedShort ? 2 : 1), shared: true }
    if (!lens[i]) return spec(blur.source, size, 1)
    const grid = spec(blur.source, size, 1)
    const s = LENS_SOURCE_SCALE
    return { key: `${blur.source} lens ${size}`, kind: blur.source, short: s * size, width: s * grid.width, height: s * grid.height, subsamples: 1, grid }
  })

  const defines = program.shaderDefines?.(ctx)
  const render = ({ kind, short, width, height, subsamples }: SourceSpec): Target => {
    const target = gpu.acquire(width, height)
    gpu.draw(gpu.program(buildRecipeShader(program, kind === 'radiance' ? 'source' : 'aux', undefined, true, subsamples, defines)), target, {
      uniforms: engine(width, height, [0, 0], 1 / (short * subsamples), subsamples),
    })
    profiler.mark('scatter sources', target)
    return target
  }
  const sources = new Map<string, Target>()
  for (const source of specs) {
    if (sources.has(source.key)) continue
    const target = render(source)
    if (!source.shared || working.lower === null || working.lowerShare <= 0) {
      sources.set(source.key, target)
      continue
    }
    const lower = render(spec(source.kind, working.lower, renderShort > working.lower ? 2 : 1))
    const mixed = gpu.acquire(source.width, source.height)
    gpu.draw(gpu.program(MIX_SHADER), mixed, {
      textures: { uA: target, uB: lower },
      uniforms: { uDstSize: [source.width, source.height], uMix: working.lowerShare },
    })
    gpu.release(target)
    gpu.release(lower)
    sources.set(source.key, mixed)
  }

  // Wide blurs run on halvings of the source and keep that size. Past the frame edges each repeats the texels of its
  // edge level: the halvings up to that level are plain, the rest are of a copy extended there. The shaders read
  // the blurred copies through uvMap.
  // Just past a switch of edge level or of halving level, a blur also runs as before the switch and the two blend
  // (their windows never overlap: the switches are at 24 x 2^j and about 4.07 x 2^k source pixels).
  const plans = radii.map((radius, i) => {
    const { short, width, height } = specs[i]
    const blur = radius * short
    const at = samplingLevels(blur, width, height)
    const edges = edgeLevels(blur, width, height)
    const edge = Math.min(at.level, edges.level)
    const previous = Math.min(at.level, edges.previous)
    const blend =
      previous < edge
        ? { edge: previous, level: at.level, sigma: at.sigma, mix: 1 - edges.t }
        : at.previous
          ? { edge: Math.min(at.previous.level, edges.level), level: at.previous.level, sigma: at.previous.sigma, mix: at.previous.share }
          : null
    return { blur, level: at.level, sigma: at.sigma, edge, blend }
  })
  const owned: Target[] = []
  const textures: Record<string, Target> = {}
  const uniforms: UniformMap = {}
  for (const [key, source] of sources) {
    const plain = [source]
    const plainLevel = (j: number): Target => {
      while (plain.length <= j) plain.push(halve(gpu, plain[plain.length - 1]))
      return plain[j]
    }
    const deepest = new Map<number, number>()
    blurs.forEach((_, i) => {
      const plan = plans[i]
      if (specs[i].key !== key || lens[i] || plan.blur <= 0.05 || plan.level === 0) return
      for (const edge of plan.blend ? [plan.edge, plan.blend.edge] : [plan.edge]) deepest.set(edge, Math.max(deepest.get(edge) ?? 0, plan.level))
    })
    const chains = new Map<number, Halvings>()
    const onHalvings = (edge: number, level: number, sigma: number): { target: Target; uvMap: readonly number[] } => {
      let chain = chains.get(edge)
      if (!chain) {
        chain = halvings(gpu, plainLevel(edge), (deepest.get(edge) ?? level) - edge)
        chains.set(edge, chain)
      }
      return { target: blurLevel(gpu, chain.level(level - edge), sigma, true), uvMap: chain.uvMap }
    }
    blurs.forEach((_, i) => {
      if (specs[i].key !== key) return
      const plan = plans[i]
      let target = source
      let uvMap: readonly number[] = IDENTITY_MAP
      let blend: { target: Target; uvMap: readonly number[]; mix: number } | null = null
      const grid = specs[i].grid
      if (lens[i] && grid) {
        const averaged = gpu.acquire(grid.width, grid.height)
        gpu.draw(gpu.program(AREA_RESAMPLE_SHADER), averaged, {
          textures: { uSrc: source },
          uniforms: { uDstSize: [grid.width, grid.height], uTaps: LENS_SOURCE_SCALE },
        })
        target = lensGather(gpu, averaged, radii[i] * grid.short)
        gpu.release(averaged)
      } else if (plan.blur > 0.05) {
        const blurOn = (edge: number, level: number, sigma: number): { target: Target; uvMap: readonly number[] } =>
          level === 0 ? { target: blurLevel(gpu, source, sigma, false), uvMap: IDENTITY_MAP } : onHalvings(edge, level, sigma)
        const blurred = blurOn(plan.edge, plan.level, plan.sigma)
        target = blurred.target
        uvMap = blurred.uvMap
        if (plan.blend) {
          blend = { ...blurOn(plan.blend.edge, plan.blend.level, plan.blend.sigma), mix: plan.blend.mix }
          owned.push(blend.target)
        }
      }
      if (target !== source) owned.push(target)
      textures[`uScatter${i}`] = target
      textures[`uScatterB${i}`] = blend?.target ?? target
      uniforms[`uScatterMap${i}`] = [...uvMap]
      uniforms[`uScatterMapB${i}`] = [...(blend?.uvMap ?? uvMap)]
      uniforms[`uScatterMix${i}`] = blend?.mix ?? 0
      profiler.mark('scatter blurs', target)
    })
    for (const chain of chains.values()) chain.release()
    for (const level of plain.slice(1)) gpu.release(level)
  }
  return {
    textures,
    uniforms,
    release: () => {
      for (const target of owned) gpu.release(target)
      for (const target of sources.values()) gpu.release(target)
    },
  }
}
