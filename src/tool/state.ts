import { EXPORT_FORMATS, FORMAT_SIZES, getPack, isPackId, type ExportFormat, type FrameSize, type MoodId, type PackId, type RecipeId } from '@/light'
import { hasLightMode, lightMix } from '@/light/color/lightMode'
import { defaultMix, formatMix, parseMix, type ColorMix } from '@/light/color/mix'
import { startMix } from './colorPairs'
import { clampDrag, clampPoint, type LightDrag, type LightPoint } from './controls'
import { clampSize, parseSize, sizeName } from './customSize'
import { DEFAULT_FILTER, filterQuery, parseFilterQuery, type FilterChoice } from './filterControl'

/** The Format list's choice: a ratio at 4K, a device, or a custom size (`custom`). */
export type FormatChoice = ExportFormat | 'custom'

/** What the panel and the URL set. Intensity, softness and the mood control are fixed per mood (`FIXED_CONTROLS`). */
export interface ToolState {
  mood: MoodId
  /** The mood's one look (`MOOD_LOOKS`), which the link names (`look=merged`). */
  look: RecipeId
  pack: PackId
  seed: number
  /** A ratio at 4K, a device or a custom size (`format=16x9`, `format=iphone-16` or `format=custom` in the URL). */
  format: FormatChoice
  /** The custom size in pixels, only with format `custom` (`size=1200x628` in the URL). */
  size?: FrameSize
  /**
   * Each pack color's share of the picture, which the color stage gives the design (`mix=meta-blue:25,cyan:75` in the
   * URL, by color name; none for the pack's default mix).
   */
  mix: ColorMix
  /** The line the user dragged on the image, in frame units (`from=x,y&to=x,y` in the URL). Missing until they drag. */
  drag?: LightDrag
  /** The surface filter (`filter=grain` in the URL), none by default, and its strength 0..1 (`strength=0.5`). */
  filter: FilterChoice
  strength: number
  /** Pixel's Asymmetrical toggle, on by default (`asymmetrical=off` in the URL only when off; on with other filters). */
  asymmetrical: boolean
  /**
   * Light mode, off by default (owner, 2026-11-25): the ground is White in Primary and Ice in Atmospheric, and that
   * color counts as no color, its share 0 (lightMix). `mode=light` in the URL only while on; Bold and Elemental have no
   * light mode, so it is off there and their links leave it out.
   */
  light: boolean
}

export const MOOD_IDS: readonly MoodId[] = ['sunset', 'contour', 'rush']
export const SEED_MIN = 1
export const SEED_MAX = 100
/** Sunrise is locked to its 4 fixed 10:1 Meta symbol crops (Arch, Cross, Outer, Inner; owner 2026-12-11). */
export const SUNRISE_CROP_COUNT = 4

/** Whether the mood allows canvas dragging and Shuffle. Sunrise is locked to its 4 fixed crops; Contour and Rush stay draggable. */
export function allowsMoodDrag(mood: MoodId): boolean {
  return mood !== 'sunset'
}

/**
 * Maps a seed into the valid range for `mood`: `1..4` for Sunrise (wrapping any higher seed cleanly onto Arch, Cross,
 * Outer, or Inner), and `SEED_MIN..SEED_MAX` for Contour and Rush.
 */
export function seedForMood(mood: MoodId, seed: number): number {
  const clamped = readSeed(seed, DEFAULT_STATE.seed)
  return mood === 'sunset' ? ((clamped - SEED_MIN) % SUNRISE_CROP_COUNT) + SEED_MIN : clamped
}

/**
 * The one look each mood draws, at every seed (owner, 2026-11-10 8:33 AM: the merged Sunrise and Contour looks are
 * the default). The old looks keep their ids and still render by id in the lab and the checks; a link or a history row
 * that names one opens on its mood's look.
 */
export const MOOD_LOOKS: Readonly<Record<MoodId, RecipeId>> = {
  sunset: 'sunset.merged',
  contour: 'contour.merged',
  rush: 'rush.split',
}

/** The format a link without one, or with one the tool doesn't know, opens on. */
const DEFAULT_FORMAT: ExportFormat = '16:9'

export const DEFAULT_STATE: ToolState = {
  mood: 'sunset',
  look: MOOD_LOOKS.sunset,
  pack: 'bold',
  seed: 1,
  format: DEFAULT_FORMAT,
  mix: defaultMix(getPack('bold')),
  ...DEFAULT_FILTER,
  light: false,
}

/** Whether the picture is in light mode: on, in a pack that has one. */
export function isLight(state: Pick<ToolState, 'pack' | 'light'>): boolean {
  return state.light && hasLightMode(getPack(state.pack))
}

/** The mix the picture draws: in light mode with White or Ice at 0% and the others in ratio (lightMix). */
export function drawnMix(state: Pick<ToolState, 'pack' | 'mix' | 'light'>): ColorMix {
  return isLight(state) ? lightMix(getPack(state.pack), state.mix) : state.mix
}

export function isMoodId(value: unknown): value is MoodId {
  return typeof value === 'string' && (MOOD_IDS as readonly string[]).includes(value)
}

/** The size the state draws and exports at, in pixels: its format's size, or the custom size. */
export function frameSize({ format, size }: Pick<ToolState, 'format' | 'size'>): FrameSize {
  if (format !== 'custom') return FORMAT_SIZES[format]
  return size ?? FORMAT_SIZES[DEFAULT_FORMAT]
}

/** The look the picture draws: the mood's one look. */
export function sceneLook(state: Pick<ToolState, 'mood'>): RecipeId {
  return MOOD_LOOKS[state.mood]
}

/**
 * The seed a panel or URL value gives, SEED_MIN to SEED_MAX. Seeds used to go up to 9999; one above SEED_MAX wraps
 * around (101 is 1, 7976 is 76), so old links still differ from each other. Below SEED_MIN is SEED_MIN; anything
 * that isn't a number is the fallback.
 */
export function readSeed(value: unknown, fallback: number): number {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number.parseFloat(value) : Number.NaN
  if (!Number.isFinite(n)) return fallback
  const seed = Math.round(n)
  if (seed > SEED_MAX) return ((seed - SEED_MIN) % (SEED_MAX - SEED_MIN + 1)) + SEED_MIN
  return Math.max(SEED_MIN, seed)
}

/** Shuffle's pick: any seed but `current`, each as likely. `random` gives a number from 0 up to but not including 1. */
export function randomSeed(current: number, random: () => number = Math.random): number {
  const pick = SEED_MIN + Math.floor(random() * (SEED_MAX - SEED_MIN))
  return pick >= current ? pick + 1 : pick
}

/** A point from the URL, "x,y" in frame units; anything else is no point. */
export function parsePoint(value: string | undefined): LightPoint | undefined {
  const parts = value?.split(',') ?? []
  if (parts.length !== 2 || parts.some((part) => part.trim() === '')) return undefined
  const [x, y] = parts.map(Number)
  return Number.isFinite(x) && Number.isFinite(y) ? clampPoint([x, y]) : undefined
}

/** A dragged line from the URL's `from` and `to`; missing, unreadable or too short is no line. */
export function parseDrag(from: string | undefined, to: string | undefined): LightDrag | undefined {
  const start = parsePoint(from)
  const end = parsePoint(to)
  return start && end ? clampDrag({ from: start, to: end }) : undefined
}

/**
 * The link's `mix=` value ("meta-blue:25,cyan:75") when the mix the picture draws isn't the pack's default; else null,
 * and the URL and the export's file name leave the mix out.
 */
export function customMix(state: Pick<ToolState, 'pack' | 'mix'> & Partial<Pick<ToolState, 'light'>>): string | null {
  return formatMix(getPack(state.pack), drawnMix({ light: false, ...state }))
}

/** A page's search params as Next.js passes them to the page. */
export type SearchParams = Readonly<Record<string, string | string[] | undefined>>

type QueryInput = URLSearchParams | SearchParams

function readParam(query: QueryInput, key: string): string | undefined {
  if (query instanceof URLSearchParams) return query.get(key) ?? undefined
  const value = query[key]
  return Array.isArray(value) ? value[0] : value
}

const shortLook = (look: RecipeId) => look.slice(look.indexOf('.') + 1)
/** A format as the link names it: `16x9` for 16:9, a device by its id (`iphone-16`), `custom` for a custom size. */
const formatToQuery = (format: FormatChoice) => format.replace(':', 'x')

/** The format a link's `format=` names: `16x9` or `16:9` for 16:9, a device by its id; undefined for anything else. */
export function formatFromQuery(value: string | undefined): ExportFormat | undefined {
  return EXPORT_FORMATS.find((format) => value === format || value === formatToQuery(format))
}

/**
 * The format and size a link (`format=` and `size=`) or the panel names: a ratio or a device, or `custom` with a size
 * it can read (`1200x628`), brought within the limits (`clampSize`). Anything else, `custom` without a size it can read
 * included, is 16:9.
 */
export function readFormat(format: unknown, size: unknown): Pick<ToolState, 'format' | 'size'> {
  const custom = format === 'custom' ? parseSize(size) : undefined
  if (custom) return { format: 'custom', size: clampSize(custom) }
  return { format: (typeof format === 'string' ? formatFromQuery(format) : undefined) ?? DEFAULT_FORMAT }
}

/**
 * Reads the tool state from a URL query; missing or invalid values take the defaults. The look is always the mood's
 * own (`MOOD_LOOKS`): an old link's look (`look=bands`, `look=rim` and the others) and its `sunrise=merged` or
 * `contour=merged` open on the mood's merged look, and an old link with `rush=split` opens in Rush, whatever its mood.
 * Old links' `intensity`, `softness`, `horizon` and `light` are ignored, as the panel no longer sets them, and so is
 * their `colormix=`: the color stage is always on (owner, 2026-11-11). A link without `mix=`, or with one that doesn't
 * fit the pack, has the pack's default mix. A custom size comes as `format=custom&size=1200x628` (`readFormat`).
 * `mode=light` turns light mode on in Primary and Atmospheric, with White or Ice at 0%; other packs ignore it.
 */
export function parseQuery(query: QueryInput): ToolState {
  const moodParam = readParam(query, 'mood')
  const mood = readParam(query, 'rush') === 'split' ? 'rush' : isMoodId(moodParam) ? moodParam : DEFAULT_STATE.mood
  const packParam = readParam(query, 'pack')
  const pack = packParam && isPackId(packParam) ? packParam : DEFAULT_STATE.pack
  const seed = seedForMood(mood, readSeed(readParam(query, 'seed'), DEFAULT_STATE.seed))
  const drag = allowsMoodDrag(mood) ? parseDrag(readParam(query, 'from'), readParam(query, 'to')) : undefined
  const light = readParam(query, 'mode') === 'light' && hasLightMode(getPack(pack))
  const mix = parseMix(getPack(pack), readParam(query, 'mix'))
  return {
    mood,
    look: MOOD_LOOKS[mood],
    pack,
    seed,
    ...readFormat(readParam(query, 'format'), readParam(query, 'size')),
    mix: light ? lightMix(getPack(pack), mix) : mix,
    ...(drag ? { drag } : {}),
    ...parseFilterQuery(query),
    light,
  }
}

/**
 * The state the page opens on. A link that names neither a pack nor a mix (a plain link) opens on its pack's first
 * Color mix option (`startMix`), so Bold starts on Blue & Cyan instead of all four colors. Any link that names a pack
 * or a mix keeps the picture it was made for: without `mix=` that is still the pack's default mix.
 */
export function openingState(query: QueryInput): ToolState {
  const state = parseQuery(query)
  if (readParam(query, 'pack') !== undefined || readParam(query, 'mix') !== undefined) return state
  const mix = startMix(state.pack)
  return { ...state, mix: state.light ? lightMix(getPack(state.pack), mix) : mix }
}

/**
 * The URL query (without "?") that reproduces the state. The mix's and the line's commas are left as they are, so the
 * link stays readable. `mode=light` follows the pack, only while light mode is on. A custom size follows the format
 * (`format=custom&size=1200x628`). The filter goes last, and only when one is on. Sunrise strips `from`/`to` and
 * maps `seed` onto its 4 locked crops (`1..4`).
 */
export function toQuery(state: ToolState): string {
  const head = new URLSearchParams([
    ['mood', state.mood],
    ['look', shortLook(state.look)],
    ['pack', state.pack],
  ]).toString()
  const mix = customMix(state)
  const drag = allowsMoodDrag(state.mood) && state.drag ? clampDrag(state.drag) : undefined
  const line = drag ? `from=${drag.from.join(',')}&to=${drag.to.join(',')}` : null
  const seed = seedForMood(state.mood, state.seed)
  const tail = new URLSearchParams([
    ['seed', String(seed)],
    ['format', formatToQuery(state.format)],
    ...(state.format === 'custom' ? [['size', sizeName(frameSize(state))]] : []),
  ]).toString()
  return [head, isLight(state) ? 'mode=light' : null, mix ? `mix=${mix}` : null, line, tail, filterQuery(state)].filter(Boolean).join('&')
}
