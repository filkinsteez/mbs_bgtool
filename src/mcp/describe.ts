import {
  DEVICE_FRAMES,
  EXPORT_ASPECTS,
  FORMAT_SIZES,
  getPack,
  hueOrder,
  isDeviceFormat,
  PACKS,
  type ColorPack,
  type DeviceFrame,
  type MoodId,
} from '@/light'
import { hasLightMode, lightGroundIndex } from '@/light/color/lightMode'
import { defaultMix, MAX_SHARE, MIN_COLORS_ON, MIX_STEP, mixPercents } from '@/light/color/mix'
import { POINT_REACH, type LightPoint } from '@/tool/controls'
import { RATIO_MAX, SIDE_MAX, SIDE_MIN, sizeLabel } from '@/tool/customSize'
import { DEFAULT_FILTER, FILTER_OPTIONS, STRENGTH_LABELS } from '@/tool/filterControl'
import { CHOICE_TITLES, MOOD_CHOICES, shownChoice } from '@/tool/moodChoices'
import { allowsMoodDrag, customMix, frameSize, isLight, SEED_MAX, SEED_MIN, SUNRISE_CROP_COUNT, type ToolState } from '@/tool/state'
import { NAMED_REGION_LIST } from './artDirection'
import { defaultMixRecord, listWords, MOOD_BY_NAME, moodLabel, percent, type MoodName, type SettingChange } from './links'

/** What each mood draws, in plain words. */
const MOOD_LINES: Readonly<Record<MoodId, string>> = {
  sunset: 'broadly blurred 10:1 crops of the Meta symbol in four fixed positions',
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
      return 'None'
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
    `Line: ${state.drag ? `from ${point(state.drag.from)} to ${point(state.drag.to)}` : 'none, so the light is where the seed puts it'}`,
    `Format: ${formatLine(state)}`,
    `Filter: ${filterLine(state)}`,
  ]
}

/** Formats revision diffs into readable bullet lines. */
export function describeChanges(changes: readonly SettingChange[]): string[] {
  return changes.map((change) => `- ${change.field}: ${JSON.stringify(change.before)} -> ${JSON.stringify(change.after)}`)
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

/** Structured payload returned by `get_background_options`, read directly from the editor's definitions. */
export function buildBackgroundOptions() {
  const packs = PACKS.map((pack) => {
    const percents = mixPercents(pack, defaultMix(pack))
    const groundIndex = lightGroundIndex(pack)
    return {
      id: pack.id,
      name: pack.name,
      tagline: pack.tagline,
      colors: hueOrder(pack).map((index) => ({
        name: pack.colors[index].name,
        hex: pack.colors[index].hex,
        defaultPercent: percents[index],
      })),
      defaultMix: defaultMixRecord(pack),
      supportsLightMode: hasLightMode(pack),
      lightModeGround: groundIndex >= 0 ? pack.colors[groundIndex].name : null,
    }
  })

  const moods = (Object.keys(MOOD_BY_NAME) as MoodName[]).map((name) => {
    const mood = MOOD_BY_NAME[name]
    const title = CHOICE_TITLES[mood]
    const optionKind: 'Position' | 'Shape' | null = title === 'Position' || title === 'Shape' ? title : null
    const choices = (MOOD_CHOICES[mood] ?? []).map((choice) => ({
      name: choice.name,
      seed: choice.seed,
      line: choice.drag ? { from: [choice.drag.from[0], choice.drag.from[1]], to: [choice.drag.to[0], choice.drag.to[1]] } : null,
    }))
    return {
      name: moodLabel(mood),
      description: MOOD_LINES[mood],
      optionKind,
      options: choices,
      supportsDragLine: allowsMoodDrag(mood),
      lineBounds: { min: -POINT_REACH, max: 1 + POINT_REACH },
    }
  })

  const filters = FILTER_OPTIONS.map((option) => ({
    id: option.value,
    name: option.label,
    strengthLabel: option.value === 'none' ? null : STRENGTH_LABELS[option.value],
    defaultStrength: option.value === 'none' ? null : DEFAULT_FILTER.strength,
    supportsAsymmetrical: option.value === 'pixel',
  }))

  const aspectRatios = EXPORT_ASPECTS.map((aspect) => ({
    id: aspect,
    label: aspect,
    width: FORMAT_SIZES[aspect].width,
    height: FORMAT_SIZES[aspect].height,
  }))

  const devices = Object.entries<DeviceFrame>(DEVICE_FRAMES).map(([id, frame]) => ({
    id,
    name: frame.name,
    group: frame.group,
    width: FORMAT_SIZES[id as keyof typeof DEVICE_FRAMES].width,
    height: FORMAT_SIZES[id as keyof typeof DEVICE_FRAMES].height,
  }))

  return {
    packs,
    moods,
    filters,
    formats: {
      aspectRatios,
      devices,
      custom: {
        id: 'custom' as const,
        minSide: SIDE_MIN,
        maxSide: SIDE_MAX,
        maxAspectRatio: RATIO_MAX,
      },
    },
    mixRules: {
      stepPercent: Math.round(MIX_STEP * 100),
      minColorsOn: MIN_COLORS_ON,
      maxSingleColorPercent: Math.round(MAX_SHARE * 100),
    },
    seedRange: { min: SEED_MIN, max: SEED_MAX },
    artDirection: {
      namedRegions: [...NAMED_REGION_LIST],
      textColors: ['white', 'black', '#RRGGBB'],
    },
  }
}

function moodOption(name: MoodName): string {
  const mood = MOOD_BY_NAME[name]
  const choices = MOOD_CHOICES[mood] ?? []
  const options = choices.map((choice) => `${choice.name} (seed ${choice.seed}${choice.drag ? `, line from ${point(choice.drag.from)} to ${point(choice.drag.to)}` : ''})`)
  const title = CHOICE_TITLES[mood]
  return `- ${moodLabel(mood)}: ${MOOD_LINES[mood]}. ${options.length > 0 && title ? `${title} options: ${options.join(', ')}.` : 'No preset options; pick a seed or drag line.'}`
}

function packOption(pack: ColorPack): string {
  const shares = defaultMix(pack).shares
  const colors = hueOrder(pack).map((index) => `${pack.colors[index].name} ${pack.colors[index].hex} ${percent(shares[index])}`)
  const ground = lightGroundIndex(pack)
  return `- ${pack.name}: ${colors.join(', ')}. ${ground < 0 ? 'No light mode.' : `Supports Light mode (ground: ${pack.colors[ground].name}).`}`
}

function deviceOptions(group: DeviceFrame['group']): string {
  const devices = Object.entries<DeviceFrame>(DEVICE_FRAMES)
    .filter(([, frame]) => frame.group === group)
    .map(([id, frame]) => `${id} (${frame.name}, ${sizeLabel(FORMAT_SIZES[id as keyof typeof DEVICE_FRAMES])} px)`)
  return `- ${group}: ${devices.join(', ')}`
}

/** Plain-text options reference paired with the structured output of `get_background_options`. */
export function optionsText(): string {
  return [
    'Moods:',
    ...(Object.keys(MOOD_BY_NAME) as MoodName[]).map(moodOption),
    '',
    "Approved Color Packs (each color's hex and default share in panel hue order):",
    ...PACKS.map(packOption),
    '',
    `Mix rules: percent per color by name, e.g. {"Meta Blue": 60, "Plum": 40}. Omitted colors are off. At least ${MIN_COLORS_ON} colors on, at most ${percent(MAX_SHARE)} per color, in ${percent(MIX_STEP)} steps totaling 100%.`,
    '',
    `Seeds: ${SEED_MIN} to ${SEED_MAX} for Contour and Rush; Sunrise locks to its ${SUNRISE_CROP_COUNT} fixed positions (seeds ${SEED_MIN} to ${SUNRISE_CROP_COUNT}). Same seed keeps the same composition across packs.`,
    '',
    `Placement line (Contour and Rush only): {"from": [x, y], "to": [x, y]} in frame units from top-left (${-POINT_REACH} to ${1 + POINT_REACH}). Light is strongest at "from" and ends at "to". Pass null to clear.`,
    '',
    'Output sizes:',
    `- Aspect ratios at 4K: ${EXPORT_ASPECTS.map((aspect) => `${aspect} (${sizeLabel(FORMAT_SIZES[aspect])} px)`).join(', ')}`,
    deviceOptions('Phone'),
    deviceOptions('Tablet'),
    deviceOptions('Desktop'),
    `- Custom size: format "custom" with size {"width", "height"} in pixels (${SIDE_MIN} to ${SIDE_MAX} per side, max ${RATIO_MAX}:1 aspect ratio).`,
    '',
    `Filters: None, Grain (${STRENGTH_LABELS.grain} 0..1, default ${DEFAULT_FILTER.strength}), Pixel (${STRENGTH_LABELS.pixel} 0..1, default ${DEFAULT_FILTER.strength}; Asymmetrical true for 3-size blocks, false for 1:1 grid).`,
    '',
    `Art direction regions: ${NAMED_REGION_LIST.join(', ')}, or custom normalized { x, y, width, height } in 0..1. Text color: "white", "black", or #RRGGBB. Optional headline copy previews on thumbnails only.`,
  ].join('\n')
}
