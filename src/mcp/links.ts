import { getPack, hueOrder, type ColorPack, type FrameSize, type MoodId, type PackId } from '@/light'
import { groundRestored, hasLightMode, lightGroundIndex, lightMix } from '@/light/color/lightMode'
import { MAX_SHARE, MIN_COLORS_ON, MIX_STEP, mixForPack, mixKey, onSteps, setShare, type ColorMix } from '@/light/color/mix'
import { clampDrag, type LightDrag } from '@/tool/controls'
import { clampSize, RATIO_MAX, SIDE_MAX, SIDE_MIN } from '@/tool/customSize'
import { MOOD_OPTIONS } from '@/tool/dialConfig'
import type { FilterChoice } from '@/tool/filterControl'
import { MOOD_CHOICES } from '@/tool/moodChoices'
import { DEFAULT_STATE, MOOD_LOOKS, parseQuery, SEED_MAX, SEED_MIN, toQuery, type FormatChoice, type ToolState } from '@/tool/state'

/**
 * The moods by the names the panel shows (`MOOD_OPTIONS`), in lower case, as the MCP tools take them. Links keep the
 * code ids: Sunrise is `sunset`.
 */
export const MOOD_BY_NAME = { sunrise: 'sunset', contour: 'contour', rush: 'rush' } as const satisfies Record<string, MoodId>

export type MoodName = keyof typeof MOOD_BY_NAME

export const MOOD_NAMES = Object.keys(MOOD_BY_NAME) as MoodName[]

/** The mood's name as the panel shows it ("Sunrise"). */
export function moodLabel(mood: MoodId): string {
  return MOOD_OPTIONS.find((option) => option.value === mood)?.label ?? mood
}

/** What a caller asks for. Fields left out keep the settings of `link`, or a plain link's defaults without one. */
export interface LinkRequest {
  /** A link to the tool, or only its query, to start from. */
  link?: string
  mood?: MoodName
  /** A picture option under the mood (`MOOD_CHOICES`) by name. It sets the seed and the line. */
  option?: string
  pack?: PackId
  /** Percent of the picture for each pack color, by color name. Colors left out are off. */
  mix?: Readonly<Record<string, number>>
  seed?: number
  /** The dragged line in frame units (`LightDrag`); null removes it. */
  line?: { from: readonly number[]; to: readonly number[] } | null
  format?: FormatChoice
  /** A custom size in pixels, which goes with the format `custom`. */
  size?: FrameSize
  filter?: FilterChoice
  strength?: number
  asymmetrical?: boolean
  lightMode?: boolean
}

export interface LinkResult {
  /** The state the link opens with. */
  state: ToolState
  /** The link's query, as Share writes it (`toQuery`). */
  query: string
  /** What the request asked for that the link holds differently or leaves out, and why. */
  notes: string[]
}

/** A request that can't make a link. The message says what to change. */
export class LinkRequestError extends Error {}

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

/** A name as the mix and the options take it: any case, with spaces, hyphens or underscores ("Meta Blue", "meta-blue"). */
const nameKey = (name: string) => name.trim().toLowerCase().replace(/[\s_-]+/g, '-')

/** Any seed the tool draws, each as likely. */
const anySeed = (random: () => number) => SEED_MIN + Math.floor(random() * (SEED_MAX - SEED_MIN + 1))

/** The state a link to the tool opens with. Takes a whole link or only its query, with or without "?". */
export function readLink(link: string): ToolState {
  const text = link.trim()
  const start = text.indexOf('?')
  const query = (start < 0 ? text : text.slice(start + 1)).split('#')[0]
  return parseQuery(new URLSearchParams(query))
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
 * MAX_SHARE, and on MIX_STEP steps (onSteps). Colors it doesn't name are off. Each change it makes adds a note.
 */
function mixFromNames(pack: ColorPack, percents: Readonly<Record<string, number>>, notes: string[]): ColorMix {
  const shares = pack.colors.map(() => 0)
  const named = new Set<number>()
  for (const [name, value] of Object.entries(percents)) {
    const index = pack.colors.findIndex((color) => mixKey(color) === nameKey(name))
    if (index < 0) throw new LinkRequestError(`${pack.name} has no color named "${name}". Its colors are ${listWords(colorNames(pack))}.`)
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

/**
 * The link for a request: the settings of `link` (or a plain link's defaults and a random seed, like Shuffle) with the
 * request's changes, made the way the panel makes them. A new mood drops the line, a new pack keeps Meta Blue's share
 * (mixForPack), and light mode sets White or Ice to 0% (lightMix). The state is read back from the query, so it is
 * what the link opens with. Throws a LinkRequestError for a request that can't make a link.
 */
export function makeLink(request: LinkRequest, random: () => number = Math.random): LinkResult {
  const notes: string[] = []
  let state = request.link === undefined ? { ...DEFAULT_STATE, seed: anySeed(random) } : readLink(request.link)

  if (request.mood !== undefined && MOOD_BY_NAME[request.mood] !== state.mood) {
    const mood = MOOD_BY_NAME[request.mood]
    if (state.drag && request.line === undefined && request.option === undefined) notes.push("The link's line was dropped, as picking a new mood in the panel does.")
    state = { ...withLine(state, undefined), mood, look: MOOD_LOOKS[mood] }
  }

  if (request.pack !== undefined && request.pack !== state.pack) {
    const to = getPack(request.pack)
    state = { ...state, pack: request.pack, mix: mixForPack(getPack(state.pack), state.mix, to), light: state.light && hasLightMode(to) }
  }
  const pack = getPack(state.pack)
  if (request.lightMode !== undefined) {
    const light = request.lightMode && hasLightMode(pack)
    if (request.lightMode && !light) notes.push(`${pack.name} has no light mode. Only Primary and Atmospheric have one.`)
    state = { ...state, light, mix: state.light && !light ? groundRestored(pack, state.mix) : state.mix }
  }
  if (request.mix !== undefined) state = { ...state, mix: mixFromNames(pack, request.mix, notes) }
  if (state.light) {
    const ground = lightGroundIndex(pack)
    if (request.mix !== undefined && state.mix.shares[ground] > 0) {
      notes.push(`In light mode ${pack.colors[ground].name} is the ground and counts as no color, so it is at 0% and the other colors keep their ratio.`)
    }
    state = { ...state, mix: lightMix(pack, state.mix) }
  }

  if (request.option !== undefined) {
    if (request.seed !== undefined || request.line !== undefined) {
      throw new LinkRequestError('Give an option, or a seed and a line, not both: an option sets the seed and the line.')
    }
    const option = request.option
    const choices = MOOD_CHOICES[state.mood] ?? []
    const choice = choices.find((candidate) => nameKey(candidate.name) === nameKey(option))
    if (!choice) {
      const mood = moodLabel(state.mood)
      throw new LinkRequestError(
        choices.length > 0
          ? `${mood} has no option named "${option}". Its options are ${listWords(choices.map((candidate) => candidate.name))}.`
          : `${mood} has no options. Give a seed instead.`,
      )
    }
    state = { ...withLine(state, choice.drag && clampDrag(choice.drag)), seed: choice.seed }
  } else {
    if (request.seed !== undefined) state = { ...state, seed: request.seed }
    if (request.line === null) state = withLine(state, undefined)
    else if (request.line !== undefined) {
      const drag = clampDrag(request.line)
      if (!drag) throw new LinkRequestError('The line is too short to have a direction. Put its ends further apart.')
      state = withLine(state, drag)
    }
  }

  if (request.size !== undefined) {
    if (request.format !== undefined && request.format !== 'custom') {
      throw new LinkRequestError(`A size goes with the format "custom", not "${request.format}".`)
    }
    const size = clampSize(request.size)
    if (size.width !== request.size.width || size.height !== request.size.height) {
      notes.push(
        `${request.size.width} × ${request.size.height} px is outside the limits, so the size is ${size.width} × ${size.height} px. Each side is ${SIDE_MIN} to ${SIDE_MAX} px, and the long side at most ${RATIO_MAX} times the short side.`,
      )
    }
    state = { ...state, format: 'custom', size }
  } else if (request.format === 'custom') {
    if (state.format !== 'custom') throw new LinkRequestError('The format "custom" needs a size in pixels, such as {"width": 1200, "height": 628}.')
  } else if (request.format !== undefined) {
    state = { ...withoutSize(state), format: request.format }
  }

  if (request.filter !== undefined) state = { ...state, filter: request.filter }
  if (request.strength !== undefined) {
    if (state.filter === 'none') notes.push('Strength goes with a filter (grain or pixel), so the link leaves it out.')
    state = { ...state, strength: request.strength }
  }
  if (request.asymmetrical !== undefined) {
    if (state.filter !== 'pixel') notes.push('Asymmetrical goes with the Pixel filter, so the link leaves it out.')
    state = { ...state, asymmetrical: request.asymmetrical }
  }

  const opened = parseQuery(new URLSearchParams(toQuery(state)))
  return { state: opened, query: toQuery(opened), notes }
}
