import {
  DEVICE_FRAMES,
  EXPORT_FORMATS,
  FORMAT_SIZES,
  getPack,
  hueOrder,
  isDeviceFormat,
  PACKS,
  type ColorPack,
  type FrameSize,
  type MoodId,
  type PackId,
} from '@/light'
import { groundRestored, hasLightMode, lightGroundIndex, lightMix } from '@/light/color/lightMode'
import { defaultMix, MAX_SHARE, MIN_COLORS_ON, MIX_STEP, mixForPack, mixKey, mixPercents, onSteps, setShare, type ColorMix } from '@/light/color/mix'
import { clampDrag, type LightDrag } from '@/tool/controls'
import { clampSize, RATIO_MAX, SIDE_MAX, SIDE_MIN } from '@/tool/customSize'
import { MOOD_OPTIONS } from '@/tool/dialConfig'
import { FILTER_OPTIONS, type FilterChoice } from '@/tool/filterControl'
import { MOOD_CHOICES, shownChoice } from '@/tool/moodChoices'
import {
  allowsMoodDrag,
  customMix,
  DEFAULT_STATE,
  frameSize,
  isLight,
  MOOD_LOOKS,
  parseQuery,
  SEED_MAX,
  SEED_MIN,
  SUNRISE_CROP_COUNT,
  toQuery,
  type FormatChoice,
  type ToolState,
} from '@/tool/state'

/** Default production origin for Share URLs. */
export const DEFAULT_APP_ORIGIN = 'https://mbs-bgtool.vercel.app'

/**
 * The moods by the names the panel shows (`MOOD_OPTIONS`), in lower case, translating designer names to internal IDs
 * (`Sunrise` -> `sunset`).
 */
export const MOOD_BY_NAME = { sunrise: 'sunset', contour: 'contour', rush: 'rush' } as const satisfies Record<string, MoodId>

export type MoodName = keyof typeof MOOD_BY_NAME
export type MoodDisplayName = 'Sunrise' | 'Contour' | 'Rush'
export type PackDisplayName = 'Primary' | 'Atmospheric' | 'Elemental' | 'Bold'
export type FilterDisplayName = 'None' | 'Grain' | 'Pixel'

export const MOOD_NAMES = Object.keys(MOOD_BY_NAME) as MoodName[]
export const MOOD_DISPLAY_NAMES: readonly MoodDisplayName[] = ['Sunrise', 'Contour', 'Rush']
export const PACK_DISPLAY_NAMES: readonly PackDisplayName[] = ['Primary', 'Atmospheric', 'Elemental', 'Bold']
export const FILTER_DISPLAY_NAMES: readonly FilterDisplayName[] = ['None', 'Grain', 'Pixel']

/** The mood's name as the panel shows it ("Sunrise", "Contour", "Rush"). */
export function moodLabel(mood: MoodId): MoodDisplayName {
  const found = MOOD_OPTIONS.find((option) => option.value === mood)?.label
  if (found === 'Sunrise' || found === 'Contour' || found === 'Rush') return found
  return 'Sunrise'
}

/** The filter's name as the panel shows it ("None", "Grain", "Pixel"). */
export function filterLabel(filter: FilterChoice): FilterDisplayName {
  const found = FILTER_OPTIONS.find((option) => option.value === filter)?.label
  if (found === 'None' || found === 'Grain' || found === 'Pixel') return found
  return 'None'
}

/** Settings delta that can be applied on top of a starting state or Share URL. */
export interface SettingsPatch {
  mood?: string
  /** A picture option under the mood (`MOOD_CHOICES`) by name. Sets the seed and line. */
  option?: string
  pack?: string
  /** Percent of the picture for each pack color, by color name. Colors left out are off. */
  mix?: Readonly<Record<string, number>>
  seed?: number
  /** The dragged line in frame units (`LightDrag`); null removes it. */
  line?: { from: readonly number[]; to: readonly number[] } | null
  format?: string
  /** A custom size in pixels, which goes with the format `custom`. */
  size?: FrameSize
  filter?: string
  strength?: number
  asymmetrical?: boolean
  lightMode?: boolean
}

/** What a single-link request asks for. */
export interface LinkRequest extends SettingsPatch {
  /** A Share URL from this app's origin, or only its query, to start from. */
  link?: string
}

/** Designer-facing resolved representation of a ToolState. */
export interface ResolvedSettings {
  readonly mood: MoodDisplayName
  readonly option: string | null
  readonly pack: PackDisplayName
  readonly mix: Record<string, number>
  readonly isDefaultMix: boolean
  readonly lightMode: boolean
  readonly seed: number
  readonly line: { readonly from: readonly [number, number]; readonly to: readonly [number, number] } | null
  readonly format: FormatChoice
  readonly formatLabel: string
  readonly dimensions: { readonly width: number; readonly height: number }
  readonly filter: FilterDisplayName
  readonly strength: number | null
  readonly asymmetrical: boolean | null
}

/** One setting difference between a starting state and a revised state. */
export interface SettingChange {
  readonly field: string
  readonly before: unknown
  readonly after: unknown
}

export interface LinkResult {
  /** The state the link opens with. */
  readonly state: ToolState
  /** The link's query, as Share writes it (`toQuery`). */
  readonly query: string
  /** Designer-facing resolved settings. */
  readonly settings: ResolvedSettings
  /** What the request asked for that the link holds differently, and why. */
  readonly notes: string[]
}

/** A request that violates the editor's rules. The message explains what works instead. */
export class LinkRequestError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'LinkRequestError'
  }
}

/** "A", "A and B", "A, B and C". */
export function listWords(words: readonly string[]): string {
  return words.length <= 1 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`
}

/** A share of the picture as a whole percent ("90%"). */
export const percent = (share: number) => `${Math.round(share * 100)}%`

/** A pack's color names in hue order, as the panel lists them. */
export function colorNames(pack: ColorPack): string[] {
  return hueOrder(pack).map((index) => pack.colors[index].name)
}

/** Normalized lookup key: any case, collapsing spaces, hyphens, and underscores. */
const nameKey = (name: string) => name.trim().toLowerCase().replace(/[\s_-]+/g, '-')

/** Any seed the tool draws, each as likely. */
export const anySeed = (random: () => number = Math.random): number => SEED_MIN + Math.floor(random() * (SEED_MAX - SEED_MIN + 1))

/** Allowed origins for local Share URL parsing. */
export function allowedOriginsFor(requestOrigin?: string): string[] {
  const origins = new Set<string>([DEFAULT_APP_ORIGIN])
  if (requestOrigin) {
    try {
      origins.add(new URL(requestOrigin).origin)
    } catch {
      // Ignore malformed origin hints.
    }
  }
  const extra = process.env.MCP_ALLOWED_ORIGINS
  if (extra) {
    for (const part of extra.split(',')) {
      const trimmed = part.trim()
      if (!trimmed) continue
      try {
        origins.add(new URL(trimmed).origin)
      } catch {
        // Ignore invalid entries.
      }
    }
  }
  return [...origins]
}

function isLocalhostOrigin(origin: string): boolean {
  try {
    const { hostname } = new URL(origin)
    return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]'
  } catch {
    return false
  }
}

/**
 * Parses a Share URL from this app's origin (or a bare query string) strictly locally with no network fetch.
 * Rejects URLs from third-party origins or non-editor paths with an actionable LinkRequestError.
 */
export function readShareUrl(input: string, allowedOrigins?: readonly string[]): ToolState {
  const text = input.trim()
  if (!text) throw new LinkRequestError('Share URL is empty. Pass a Share URL from the editor or omit it to start from defaults.')

  if (/^https?:\/\//i.test(text)) {
    let parsed: URL
    try {
      parsed = new URL(text)
    } catch {
      throw new LinkRequestError(`"${text}" is not a valid Share URL. Copy a link with the Share button in the editor.`)
    }
    const allowed = allowedOrigins && allowedOrigins.length > 0 ? [...allowedOrigins] : [DEFAULT_APP_ORIGIN]
    const allowLocal = allowed.some(isLocalhostOrigin) || process.env.NODE_ENV !== 'production'
    const originAllowed = allowed.includes(parsed.origin) || (allowLocal && isLocalhostOrigin(parsed.origin))
    if (!originAllowed) {
      throw new LinkRequestError(
        `Share URL origin "${parsed.origin}" is not allowed. Pass a Share URL from ${listWords(allowed)} or a relative query string starting with "?".`,
      )
    }
    if (parsed.pathname !== '/' && parsed.pathname !== '') {
      throw new LinkRequestError(`Share URL path "${parsed.pathname}" is not the editor page. Use a link to "${parsed.origin}/?...".`)
    }
    return parseQuery(parsed.searchParams)
  }

  // Relative path or query string: "/?mood=...", "?mood=...", or "mood=..."
  if (text.startsWith('/')) {
    const queryStart = text.indexOf('?')
    const pathPart = queryStart < 0 ? text : text.slice(0, queryStart)
    if (pathPart !== '/') {
      throw new LinkRequestError(`Share URL path "${pathPart}" is not the editor page. Use "/?..." or a full Share URL.`)
    }
    const query = queryStart < 0 ? '' : text.slice(queryStart + 1).split('#')[0]
    return parseQuery(new URLSearchParams(query))
  }

  const rawQuery = (text.startsWith('?') ? text.slice(1) : text).split('#')[0]
  if (!rawQuery.includes('=')) {
    throw new LinkRequestError(`Could not read Share URL "${text}". Pass a full Share URL like "${DEFAULT_APP_ORIGIN}/?mood=sunset&pack=bold&seed=1" or a query string.`)
  }
  return parseQuery(new URLSearchParams(rawQuery))
}

/** Backward-compatible alias for parsing a link or query locally (defaulting to permissive localhost + prod origin). */
export function readLink(link: string, allowedOrigins?: readonly string[]): ToolState {
  return readShareUrl(link, allowedOrigins)
}

function resolveMood(raw: string): MoodId {
  const key = nameKey(raw)
  if (key === 'sunrise' || key === 'sunset') return 'sunset'
  if (key === 'contour') return 'contour'
  if (key === 'rush') return 'rush'
  throw new LinkRequestError(`Unknown mood "${raw}". Valid moods are ${listWords(MOOD_DISPLAY_NAMES)}.`)
}

function resolvePack(raw: string): PackId {
  const key = nameKey(raw)
  const found = PACKS.find((pack) => pack.id === key || nameKey(pack.name) === key)
  if (!found) {
    throw new LinkRequestError(`Unknown color pack "${raw}". Valid packs are ${listWords(PACKS.map((pack) => pack.name))}.`)
  }
  return found.id
}

function resolveFilter(raw: string): FilterChoice {
  const key = nameKey(raw)
  const found = FILTER_OPTIONS.find((option) => option.value === key || nameKey(option.label) === key)
  if (!found) {
    throw new LinkRequestError(`Unknown filter "${raw}". Valid filters are ${listWords(FILTER_OPTIONS.map((option) => option.label))}.`)
  }
  return found.value
}

function resolveFormat(raw: string): FormatChoice {
  const trimmed = raw.trim()
  const key = nameKey(trimmed)
  if (key === 'custom' || key === 'custom-size') return 'custom'
  const byExact = EXPORT_FORMATS.find((format) => format === trimmed || format.replace(':', 'x') === trimmed.toLowerCase())
  if (byExact) return byExact
  const byDevice = Object.entries(DEVICE_FRAMES).find(([id, frame]) => id === key || nameKey(frame.name) === key)
  if (byDevice) return byDevice[0] as FormatChoice
  throw new LinkRequestError(
    `Unknown format "${raw}". Valid formats are 16:9, 9:16, 1:1, 4:5, "custom" (with size), or a device such as ${listWords(['iPhone 16', 'iPad Pro 11"', 'MacBook Pro 14"', 'Desktop', 'TV'])}. Call get_background_options for the full list.`,
  )
}

function withLine(state: ToolState, drag: LightDrag | undefined): ToolState {
  const next = { ...state }
  delete next.drag
  return drag ? { ...next, drag } : next
}

function withoutSize(state: ToolState): ToolState {
  const next = { ...state }
  delete next.size
  return next
}

/**
 * The mix for percents by color name, as the color sliders could set it: scaled to add up to 100, no color above
 * MAX_SHARE, and on MIX_STEP steps (onSteps). Colors it doesn't name are off. Each adjustment adds a note.
 */
function mixFromNames(pack: ColorPack, percents: Readonly<Record<string, number>>, notes: string[]): ColorMix {
  const shares = pack.colors.map(() => 0)
  const named = new Set<number>()
  for (const [name, value] of Object.entries(percents)) {
    const index = pack.colors.findIndex((color) => mixKey(color) === nameKey(name))
    if (index < 0) throw new LinkRequestError(`${pack.name} has no color named "${name}". Valid colors in ${pack.name} are ${listWords(colorNames(pack))}.`)
    if (named.has(index)) throw new LinkRequestError(`The mix names ${pack.colors[index].name} twice.`)
    if (!Number.isFinite(value) || value < 0) throw new LinkRequestError(`${pack.colors[index].name}'s percent has to be a number of 0 or more.`)
    named.add(index)
    shares[index] = value
  }
  if (shares.filter((share) => share > 0).length < MIN_COLORS_ON) {
    throw new LinkRequestError(`The mix needs at least ${MIN_COLORS_ON} colors above 0%: one color can have at most ${percent(MAX_SHARE)} of the picture.`)
  }
  const total = shares.reduce((sum, share) => sum + share, 0)
  if (Math.abs(total - 100) > 1e-6) notes.push(`The mix added up to ${Number(total.toFixed(2))}%, so it was scaled to 100%.`)
  let mix: ColorMix = { shares: shares.map((share) => share / total) }
  const most = mix.shares.indexOf(Math.max(...mix.shares))
  if (mix.shares[most] > MAX_SHARE + 1e-9) {
    notes.push(`${pack.colors[most].name} was lowered to ${percent(MAX_SHARE)}, the most one color can have.`)
    mix = setShare(pack, mix, most, MAX_SHARE)
  }
  const stepped = onSteps(pack, mix)
  if (stepped.shares.some((share, index) => Math.abs(share - mix.shares[index]) > 1e-6)) {
    notes.push(`The mix was rounded to ${percent(MIX_STEP)} steps, as the color sliders set it.`)
  }
  return stepped
}

/** Converts an internal ToolState into designer-facing ResolvedSettings. */
export function resolveSettings(state: ToolState): ResolvedSettings {
  const pack = getPack(state.pack)
  const percents = mixPercents(pack, state.mix)
  const mix: Record<string, number> = {}
  for (const index of hueOrder(pack)) {
    if (percents[index] > 0) mix[pack.colors[index].name] = percents[index]
  }
  const choice = shownChoice(state.mood, state.seed, state.drag)
  const size = frameSize(state)
  const formatLabel =
    state.format === 'custom' ? 'Custom size' : isDeviceFormat(state.format) ? DEVICE_FRAMES[state.format].name : state.format

  return {
    mood: moodLabel(state.mood),
    option: choice ? choice.name : null,
    pack: pack.name as PackDisplayName,
    mix,
    isDefaultMix: customMix(state) === null,
    lightMode: isLight(state),
    seed: state.seed,
    line: state.drag ? { from: [state.drag.from[0], state.drag.from[1]], to: [state.drag.to[0], state.drag.to[1]] } : null,
    format: state.format,
    formatLabel,
    dimensions: { width: size.width, height: size.height },
    filter: filterLabel(state.filter),
    strength: state.filter === 'none' ? null : state.strength,
    asymmetrical: state.filter === 'pixel' ? state.asymmetrical : null,
  }
}

/** Reports every designer-facing setting that changed between `before` and `after`. */
export function diffStates(before: ToolState, after: ToolState): SettingChange[] {
  const a = resolveSettings(before)
  const b = resolveSettings(after)
  const changes: SettingChange[] = []
  const fields: readonly (keyof ResolvedSettings)[] = [
    'mood',
    'option',
    'pack',
    'mix',
    'lightMode',
    'seed',
    'line',
    'format',
    'dimensions',
    'filter',
    'strength',
    'asymmetrical',
  ]
  for (const field of fields) {
    if (JSON.stringify(a[field]) !== JSON.stringify(b[field])) {
      changes.push({ field, before: a[field], after: b[field] })
    }
  }
  return changes
}

/**
 * Applies a settings patch on top of an existing ToolState, following the editor's rules and throwing LinkRequestError
 * with valid alternatives whenever an input breaks a rule or targets an unsupported pack/mood control.
 */
export function applyPatch(base: ToolState, patch: SettingsPatch): LinkResult {
  const notes: string[] = []
  let state: ToolState = { ...base }

  if (patch.mood !== undefined) {
    const mood = resolveMood(patch.mood)
    if (mood !== state.mood) {
      if (state.drag && patch.line === undefined && patch.option === undefined) {
        notes.push("The link's line was dropped, as picking a new mood in the panel does.")
      }
      state = { ...withLine(state, undefined), mood, look: MOOD_LOOKS[mood] }
    }
  }

  if (patch.pack !== undefined) {
    const packId = resolvePack(patch.pack)
    if (packId !== state.pack) {
      const to = getPack(packId)
      const hadLight = state.light
      const keepsLight = hadLight && hasLightMode(to)
      if (hadLight && !keepsLight && patch.lightMode === undefined) {
        notes.push(`Light mode was turned off because ${to.name} has no light mode.`)
      }
      state = { ...state, pack: packId, mix: mixForPack(getPack(state.pack), state.mix, to), light: keepsLight }
    }
  }

  const pack = getPack(state.pack)
  if (patch.lightMode !== undefined) {
    if (patch.lightMode && !hasLightMode(pack)) {
      throw new LinkRequestError(
        `${pack.name} does not support Light mode. Use Primary (White ground) or Atmospheric (Ice ground) for Light mode, or set lightMode to false.`,
      )
    }
    const light = patch.lightMode && hasLightMode(pack)
    state = { ...state, light, mix: state.light && !light ? groundRestored(pack, state.mix) : state.mix }
  }

  if (patch.mix !== undefined) {
    state = { ...state, mix: mixFromNames(pack, patch.mix, notes) }
  }

  if (state.light) {
    const ground = lightGroundIndex(pack)
    if (patch.mix !== undefined && state.mix.shares[ground] > 0) {
      notes.push(`In light mode ${pack.colors[ground].name} is the ground and counts as no color, so it is at 0% and the other colors keep their ratio.`)
    }
    state = { ...state, mix: lightMix(pack, state.mix) }
  }

  if (patch.option !== undefined) {
    if (patch.seed !== undefined || patch.line !== undefined) {
      throw new LinkRequestError('Give an option, or a seed and a line, not both: an option sets the seed and the line.')
    }
    const choices = MOOD_CHOICES[state.mood] ?? []
    const choice = choices.find((candidate) => nameKey(candidate.name) === nameKey(patch.option!))
    if (!choice) {
      const mood = moodLabel(state.mood)
      throw new LinkRequestError(
        choices.length > 0
          ? `${mood} has no option named "${patch.option}". Valid ${mood} options are ${listWords(choices.map((candidate) => candidate.name))}.`
          : `${mood} has no shape or position options. Use seed (${SEED_MIN} to ${SEED_MAX}) or line instead. Options exist for Sunrise (Arch, Cross, Outer and Inner) and Contour (Bend, Horizon and Wash).`,
      )
    }
    state = { ...withLine(state, choice.drag && clampDrag(choice.drag)), seed: choice.seed }
  } else {
    if (patch.seed !== undefined) {
      if (!Number.isInteger(patch.seed) || patch.seed < SEED_MIN || patch.seed > SEED_MAX) {
        throw new LinkRequestError(`Seed must be a whole number from ${SEED_MIN} to ${SEED_MAX}.`)
      }
      state = { ...state, seed: patch.seed }
    }
    if (patch.line === null) {
      state = withLine(state, undefined)
    } else if (patch.line !== undefined) {
      if (!allowsMoodDrag(state.mood)) {
        throw new LinkRequestError(
          'Sunrise is locked to its 4 fixed crops and does not support a placement line. Pick a Sunrise option (Arch, Cross, Outer or Inner) or switch to Contour or Rush.',
        )
      }
      const drag = clampDrag(patch.line)
      if (!drag) throw new LinkRequestError('The line is too short to have a direction. Put its from and to points further apart.')
      state = withLine(state, drag)
    }
  }

  if (patch.size !== undefined) {
    const resolvedFormat = patch.format !== undefined ? resolveFormat(patch.format) : undefined
    if (resolvedFormat !== undefined && resolvedFormat !== 'custom') {
      throw new LinkRequestError(`A custom size goes with format "custom", not "${resolvedFormat}". Omit format or set it to "custom".`)
    }
    if (!Number.isFinite(patch.size.width) || !Number.isFinite(patch.size.height) || patch.size.width <= 0 || patch.size.height <= 0) {
      throw new LinkRequestError(`Custom width and height must be positive numbers between ${SIDE_MIN} and ${SIDE_MAX} px.`)
    }
    const size = clampSize(patch.size)
    if (size.width !== Math.round(patch.size.width) || size.height !== Math.round(patch.size.height)) {
      notes.push(
        `${patch.size.width} × ${patch.size.height} px is outside the limits, so the size is ${size.width} × ${size.height} px. Each side is ${SIDE_MIN} to ${SIDE_MAX} px, and the long side at most ${RATIO_MAX} times the short side.`,
      )
    }
    state = { ...state, format: 'custom', size }
  } else if (patch.format !== undefined) {
    const format = resolveFormat(patch.format)
    if (format === 'custom') {
      if (state.format !== 'custom') {
        throw new LinkRequestError(`Format "custom" requires a size in pixels, such as {"width": 1200, "height": 628} (${SIDE_MIN}–${SIDE_MAX} px, max ${RATIO_MAX}:1 ratio).`)
      }
    } else {
      state = { ...withoutSize(state), format }
    }
  }

  if (patch.filter !== undefined) {
    state = { ...state, filter: resolveFilter(patch.filter) }
  }
  if (patch.strength !== undefined) {
    if (!Number.isFinite(patch.strength) || patch.strength < 0 || patch.strength > 1) {
      throw new LinkRequestError('Filter strength must be a number between 0 and 1.')
    }
    if (state.filter === 'none') {
      throw new LinkRequestError('Strength only applies when filter is "Grain" or "Pixel". Set filter to "Grain" or "Pixel", or omit strength.')
    }
    state = { ...state, strength: Math.round(patch.strength * 100) / 100 }
  }
  if (patch.asymmetrical !== undefined) {
    if (state.filter !== 'pixel') {
      throw new LinkRequestError('Asymmetrical only applies to the "Pixel" filter. Set filter to "Pixel", or omit asymmetrical.')
    }
    state = { ...state, asymmetrical: patch.asymmetrical }
  }

  const query = toQuery(state)
  const opened = parseQuery(new URLSearchParams(query))
  return { state: opened, query: toQuery(opened), settings: resolveSettings(opened), notes }
}

/**
 * Makes a link from defaults (with a random seed like Shuffle) or from an existing Share URL, applying the request's
 * changes. Reads the result back through `parseQuery` so the returned state matches what the editor opens with.
 */
export function makeLink(request: LinkRequest, random: () => number = Math.random, allowedOrigins?: readonly string[]): LinkResult {
  const base = request.link === undefined ? { ...DEFAULT_STATE, seed: anySeed(random) } : readShareUrl(request.link, allowedOrigins)
  return applyPatch(base, request)
}

/** Returns the default mix percents for a pack in hue order. */
export function defaultMixRecord(pack: ColorPack): Record<string, number> {
  const percents = mixPercents(pack, defaultMix(pack))
  const record: Record<string, number> = {}
  for (const index of hueOrder(pack)) {
    record[pack.colors[index].name] = percents[index]
  }
  return record
}

/** Formats export pixel dimensions for a format choice. */
export function formatDimensions(format: FormatChoice, size?: FrameSize): FrameSize {
  if (format === 'custom') return size ?? FORMAT_SIZES['16:9']
  return FORMAT_SIZES[format]
}

export type VaryDimension = 'placement' | 'seed' | 'option'

export const VARIANT_LABELS = ['A', 'B', 'C', 'D', 'E', 'F'] as const

const PLACEMENT_LINES: Readonly<Record<MoodId, readonly LightDrag[]>> = {
  sunset: [
    { from: [0.85, 0.92], to: [0.15, 0.1] },
    { from: [0.5, 0.95], to: [0.5, 0.08] },
    { from: [0.95, 0.52], to: [0.06, 0.48] },
    { from: [0.15, 0.92], to: [0.85, 0.1] },
    { from: [0.85, 0.1], to: [0.15, 0.92] },
    { from: [0.06, 0.52], to: [0.95, 0.48] },
  ],
  contour: [
    { from: [0.82, 0.55], to: [0.22, 0.35] },
    { from: [0.48, 0.86], to: [0.52, 0.18] },
    { from: [0.18, 0.55], to: [0.78, 0.35] },
    { from: [0.78, 0.24], to: [0.24, 0.78] },
    { from: [0.22, 0.78], to: [0.78, 0.24] },
    { from: [0.5, 0.16], to: [0.5, 0.84] },
  ],
  rush: [
    { from: [0.82, 0.82], to: [0.18, 0.2] },
    { from: [0.18, 0.82], to: [0.82, 0.2] },
    { from: [0.88, 0.5], to: [0.12, 0.5] },
    { from: [0.82, 0.18], to: [0.18, 0.82] },
    { from: [0.5, 0.88], to: [0.5, 0.12] },
    { from: [0.12, 0.5], to: [0.88, 0.5] },
  ],
}

function sameDrag(a: LightDrag | undefined, b: LightDrag | undefined): boolean {
  if (!a || !b) return !a && !b
  return a.from[0] === b.from[0] && a.from[1] === b.from[1] && a.to[0] === b.to[0] && a.to[1] === b.to[1]
}

function generatedPatches(base: ToolState, vary: VaryDimension, count: number): SettingsPatch[] {
  if (vary === 'option') {
    const choices = MOOD_CHOICES[base.mood] ?? []
    if (choices.length === 0) {
      throw new LinkRequestError(
        `${moodLabel(base.mood)} has no shape or position options to vary. Use vary: "placement" or vary: "seed" instead.`,
      )
    }
    return choices.slice(0, Math.min(count, choices.length)).map((choice) => ({ option: choice.name }))
  }

  if (vary === 'seed') {
    if (!allowsMoodDrag(base.mood)) {
      const seeds = Array.from({ length: SUNRISE_CROP_COUNT }, (_, i) => SEED_MIN + i).filter((seed) => seed !== base.seed)
      return seeds.slice(0, count).map((seed) => ({ seed }))
    }
    const step = Math.max(7, Math.floor((SEED_MAX - SEED_MIN) / Math.max(count + 1, 4)))
    const seeds: number[] = []
    for (let i = 1; seeds.length < count; i++) {
      const candidate = ((base.seed - SEED_MIN + i * step) % (SEED_MAX - SEED_MIN + 1)) + SEED_MIN
      if (candidate !== base.seed && !seeds.includes(candidate)) seeds.push(candidate)
    }
    return seeds.map((seed) => ({ seed }))
  }

  // vary === 'placement': move the light line while holding seed, palette, mood, filter, and dimensions fixed.
  if (!allowsMoodDrag(base.mood)) {
    throw new LinkRequestError(
      `${moodLabel(base.mood)} is locked to its 4 fixed crops and does not support placement line variations. Use vary: "option" instead, or switch to Contour or Rush.`,
    )
  }
  const candidates = PLACEMENT_LINES[base.mood].filter((line) => !sameDrag(line, base.drag))
  return candidates.slice(0, count).map((line) => ({ line }))
}

export interface VariantBatchRequest {
  readonly sourceUrl?: string
  readonly changes?: SettingsPatch
  readonly variants?: readonly SettingsPatch[]
  readonly vary?: VaryDimension
  readonly count?: number
}

export interface ResolvedVariant {
  readonly label: string
  readonly state: ToolState
  readonly query: string
  readonly settings: ResolvedSettings
  readonly changedSettings: SettingChange[]
  readonly notes: string[]
}

export interface ResolvedVariantBatch {
  readonly sourceState?: ToolState
  readonly baseState: ToolState
  readonly baseNotes: string[]
  readonly variants: ResolvedVariant[]
}

/**
 * Resolves a preview batch from an optional source Share URL, base changes, and either explicit variants or a `vary`
 * dimension. Every variant applies to the same starting state, and revisions report exact changed settings.
 */
export function resolveVariants(
  request: VariantBatchRequest,
  allowedOrigins?: readonly string[],
  random: () => number = Math.random,
): ResolvedVariantBatch {
  if (request.variants && request.variants.length > 0 && request.vary) {
    throw new LinkRequestError('Specify either explicit variants or vary ("placement", "seed", "option"), not both.')
  }

  const sourceState = request.sourceUrl !== undefined ? readShareUrl(request.sourceUrl, allowedOrigins) : undefined
  const startingState = sourceState ?? { ...DEFAULT_STATE, seed: anySeed(random) }
  const baseApplied = request.changes
    ? applyPatch(startingState, request.changes)
    : (() => {
        const normalized = parseQuery(new URLSearchParams(toQuery(startingState)))
        return { state: normalized, query: toQuery(normalized), settings: resolveSettings(normalized), notes: [] }
      })()
  const baseState = baseApplied.state
  const baseNotes = baseApplied.notes

  let deltas: readonly SettingsPatch[]
  if (request.variants && request.variants.length > 0) {
    if (request.variants.length > VARIANT_LABELS.length) {
      throw new LinkRequestError(`Request at most ${VARIANT_LABELS.length} variants at once.`)
    }
    deltas = request.variants
  } else if (request.vary) {
    const count = Math.min(VARIANT_LABELS.length, Math.max(1, request.count ?? 3))
    deltas = generatedPatches(baseState, request.vary, count)
  } else {
    deltas = [{}]
  }

  const variants: ResolvedVariant[] = deltas.map((delta, index) => {
    const applied = Object.keys(delta).length === 0 ? baseApplied : applyPatch(baseState, delta)
    const notes = [...new Set([...baseNotes, ...applied.notes])]
    return {
      label: VARIANT_LABELS[index] ?? String(index + 1),
      state: applied.state,
      query: applied.query,
      settings: applied.settings,
      changedSettings: sourceState ? diffStates(sourceState, applied.state) : [],
      notes,
    }
  })

  return { sourceState, baseState, baseNotes, variants }
}
