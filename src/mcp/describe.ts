import { DEVICE_FRAMES, EXPORT_ASPECTS, FORMAT_SIZES, getPack, hueOrder, isDeviceFormat, PACKS, type ColorPack, type DeviceFrame, type MoodId } from '@/light'
import { lightGroundIndex } from '@/light/color/lightMode'
import { defaultMix, MAX_SHARE, MIN_COLORS_ON, MIX_STEP, mixPercents } from '@/light/color/mix'
import { POINT_REACH, type LightPoint } from '@/tool/controls'
import { RATIO_MAX, SIDE_MAX, SIDE_MIN, sizeLabel } from '@/tool/customSize'
import { DEFAULT_FILTER, STRENGTH_LABELS } from '@/tool/filterControl'
import { CHOICE_TITLES, MOOD_CHOICES, shownChoice } from '@/tool/moodChoices'
import { customMix, frameSize, isLight, SEED_MAX, SEED_MIN, type ToolState } from '@/tool/state'
import { listWords, MOOD_BY_NAME, moodLabel, percent, type MoodName } from './links'

/** What each mood draws, in a few words. */
const MOOD_LINES: Readonly<Record<MoodId, string>> = {
  sunset: 'bands of color stacked along a line, like a sky at sunrise',
  contour: "light along the curved edge of a crop of the Meta logo's outline",
  rush: 'soft bands of light smeared along their length, like a long exposure',
}

const point = ([x, y]: LightPoint) => `(${x}, ${y})`

function formatLine(state: ToolState): string {
  const size = `${sizeLabel(frameSize(state))} px`
  if (state.format === 'custom') return `Custom size, ${size}`
  if (isDeviceFormat(state.format)) return `${DEVICE_FRAMES[state.format].name}, ${size}`
  return `${state.format}, ${size}`
}

function filterLine(state: ToolState): string {
  switch (state.filter) {
    case 'none':
      return 'none'
    case 'grain':
      return `Grain, ${STRENGTH_LABELS.grain} ${state.strength}`
    case 'pixel':
      return `Pixel, ${STRENGTH_LABELS.pixel} ${state.strength}, Asymmetrical ${state.asymmetrical ? 'on' : 'off'}`
    default: {
      const unknown: never = state.filter
      throw new Error(`Unknown filter: ${String(unknown)}`)
    }
  }
}

/** What a link shows, one setting per line, in the panel's words. */
export function describeState(state: ToolState): string[] {
  const pack = getPack(state.pack)
  const choice = shownChoice(state.mood, state.seed, state.drag)
  const title = CHOICE_TITLES[state.mood]
  const percents = mixPercents(pack, state.mix)
  const colors = hueOrder(pack)
    .filter((index) => percents[index] > 0)
    .map((index) => `${pack.colors[index].name} ${percents[index]}%`)
  const ground = lightGroundIndex(pack)
  return [
    `Mood: ${moodLabel(state.mood)}${choice && title ? `, ${title} ${choice.name}` : ''}`,
    `Pack: ${pack.name}`,
    `Colors: ${colors.join(', ')}${customMix(state) === null ? ' (the default mix)' : ''}`,
    ...(ground < 0 ? [] : [`Light mode: ${isLight(state) ? `on, the ground is ${pack.colors[ground].name}` : 'off'}`]),
    `Seed: ${state.seed}`,
    `Line: ${state.drag ? `from ${point(state.drag.from)} to ${point(state.drag.to)}` : "none, so the light is where the seed puts it"}`,
    `Format: ${formatLine(state)}`,
    `Filter: ${filterLine(state)}`,
  ]
}

/** Each mood's picture options by name: "Rise, Corner and Side in Sunrise; Bend, Horizon and Wash in Contour". */
export function optionNames(): string {
  return (Object.keys(MOOD_BY_NAME) as MoodName[])
    .flatMap((name) => {
      const mood = MOOD_BY_NAME[name]
      const choices = MOOD_CHOICES[mood] ?? []
      return choices.length > 0 ? [`${listWords(choices.map((choice) => choice.name))} in ${moodLabel(mood)}`] : []
    })
    .join('; ')
}

function moodOption(name: MoodName): string {
  const mood = MOOD_BY_NAME[name]
  const choices = MOOD_CHOICES[mood] ?? []
  const options = choices.map((choice) => `${choice.name} (seed ${choice.seed}${choice.drag ? `, line from ${point(choice.drag.from)} to ${point(choice.drag.to)}` : ''})`)
  const title = CHOICE_TITLES[mood]
  return `- ${name}: ${moodLabel(mood)}, ${MOOD_LINES[mood]}. ${options.length > 0 && title ? `${title} options: ${options.join(', ')}.` : 'No options; pick a seed.'}`
}

function packOption(pack: ColorPack): string {
  const shares = defaultMix(pack).shares
  const colors = hueOrder(pack).map((index) => `${pack.colors[index].name} ${pack.colors[index].hex} ${percent(shares[index])}`)
  const ground = lightGroundIndex(pack)
  return `- ${pack.id}: ${pack.name}. ${colors.join(', ')}. ${ground < 0 ? 'No light mode.' : `Has light mode, where the ground is ${pack.colors[ground].name}.`}`
}

function deviceOptions(group: DeviceFrame['group']): string {
  const devices = Object.entries<DeviceFrame>(DEVICE_FRAMES)
    .filter(([, frame]) => frame.group === group)
    .map(([id, frame]) => `${id} (${frame.name}, ${sizeLabel(FORMAT_SIZES[id as keyof typeof DEVICE_FRAMES])} px)`)
  return `- ${group}: ${devices.join(', ')}`
}

/** Every value make_background_link takes, with the limits the panel keeps. */
export function optionsText(): string {
  return [
    'Moods (mood):',
    ...(Object.keys(MOOD_BY_NAME) as MoodName[]).map(moodOption),
    '',
    'Packs (pack), with each color\'s hex and share in the default mix, in the order the panel lists the colors:',
    ...PACKS.map(packOption),
    '',
    `Mix (mix): percent of the picture for each color, by name, such as {"Meta Blue": 60, "Plum": 40}. Colors left out are off. At least ${MIN_COLORS_ON} colors are on, each at most ${percent(MAX_SHARE)}, in ${percent(MIX_STEP)} steps that add up to 100. Other numbers are scaled and rounded, and the reply says so. Leave out mix for the default mix.`,
    '',
    `Seed (seed): ${SEED_MIN} to ${SEED_MAX}. Each seed is a different design. The same seed gives the same design in every pack; only the colors change. Leave out seed and option to get a random seed, like Shuffle.`,
    '',
    `Line (line): {"from": [x, y], "to": [x, y]}, in fractions of the frame: x from the left edge, y from the top edge, each from ${-POINT_REACH} to ${1 + POINT_REACH}. It is the line dragged on the picture: the light is strongest at "from" and reaches the far end of the look at "to". In Sunrise the bands of color stack along it. null removes a line, so the light is where the seed puts it.`,
    '',
    'Formats (format):',
    `- Aspect ratios at 4K: ${EXPORT_ASPECTS.map((aspect) => `${aspect} (${sizeLabel(FORMAT_SIZES[aspect])} px)`).join(', ')}`,
    deviceOptions('Phone'),
    deviceOptions('Tablet'),
    deviceOptions('Desktop'),
    `- custom, with size {"width": w, "height": h} in pixels: each side ${SIDE_MIN} to ${SIDE_MAX}, the long side at most ${RATIO_MAX} times the short side.`,
    '',
    `Filters (filter): none, grain or pixel. strength is 0 to 1 (${DEFAULT_FILTER.strength} by default): Grain's ${STRENGTH_LABELS.grain}, or Pixel's ${STRENGTH_LABELS.pixel}, where lower values give bigger blocks. asymmetrical (Pixel only): true for blocks in three sizes (the default), false for one block size on an even grid.`,
    '',
    'Light mode (lightMode): Primary and Atmospheric only. The picture sits on a White (Primary) or Ice (Atmospheric) ground, and that color counts as no color in the mix.',
  ].join('\n')
}
