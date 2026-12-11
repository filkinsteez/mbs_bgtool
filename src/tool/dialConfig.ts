import type { DialConfig } from 'dialkit'
import { DEVICE_FRAMES, EXPORT_ASPECTS, EXPORT_FORMATS, getPack, isDeviceFormat, isPackId, PACKS, type ColorPack, type DeviceFrame, type MoodId, type PackId } from '@/light'
import { hasLightMode, lightMix } from '@/light/color/lightMode'
import { defaultMix, mixFromShares, type ColorMix } from '@/light/color/mix'
import { sizeName } from './customSize'
import { filterDials, readFilter, STRENGTH_DIAL_KEYS, STRENGTH_LABELS, type FilterChoice } from './filterControl'
import { DEFAULT_STATE, frameSize, MOOD_LOOKS, readFormat, readSeed, SEED_MAX, SEED_MIN, seedForMood, type FormatChoice, type ToolState } from './state'

export const PANEL_ID = 'tool'
export const PANEL_NAME = 'Background'
/** Panel key of the seed; the panel shows only Shuffle for it. */
export const SEED_DIAL_KEY = 'seed'
/** Panel key of the pack. */
export const PACK_DIAL_KEY = 'colors'
/** Panel key of the color mix. It is never drawn as DialKit's own control: the tool's slot takes its place. */
export const MIX_DIAL_KEY = 'mix'
/**
 * Panel key of the Light mode toggle under the color sliders, shown only for Primary and Atmospheric (owner,
 * 2026-11-25). It is `mode=light` in the URL while on.
 */
export const LIGHT_DIAL_KEY = 'lightMode'
const LIGHT_LABEL = 'Light mode'
/**
 * Panel key of the custom size (`1200x628`), which counts only while the format is `custom`. It is never drawn as
 * DialKit's own control: the Width and Height fields take its place.
 */
export const SIZE_DIAL_KEY = 'size'

/**
 * Labels the panel shows in place of DialKit's, which come from the keys: the filter's slider reads "Strength" with
 * Grain and "Density" with Pixel (`STRENGTH_LABELS`). Its key stays `density` and its URL name `strength=`. The light
 * toggle reads "Light mode".
 */
export function panelLabels(filter: FilterChoice): Readonly<Record<string, string>> {
  return { [LIGHT_DIAL_KEY]: LIGHT_LABEL, ...(filter === 'none' ? {} : { [STRENGTH_DIAL_KEYS[filter]]: STRENGTH_LABELS[filter] }) }
}

/** The moods the panel offers, by the names the user sees; the code ids stay (`sunset` is Sunrise). */
export const MOOD_OPTIONS = [
  { value: 'sunset', label: 'Sunrise' },
  { value: 'contour', label: 'Contour' },
  { value: 'rush', label: 'Rush' },
] satisfies { value: MoodId; label: string }[]

export const PACK_OPTIONS = PACKS.map((pack) => ({ value: pack.id, label: pack.name }))

/** The name of the Format list's last option, which shows the Width and Height fields. */
const CUSTOM_NAME = 'Custom size'

/**
 * A format's name in the panel: its ratio (`16:9`), the device's name in Figma (`iPhone 16`), or "Custom size", whose
 * size the Width and Height fields under it show.
 */
export function formatName(format: FormatChoice): string {
  if (format === 'custom') return CUSTOM_NAME
  return isDeviceFormat(format) ? DEVICE_FRAMES[format].name : format
}

/** A format's option in the Format list: its name, and for a device Figma's frame size ("iPhone 16 · 393 × 852"). */
function formatLabel(format: FormatChoice): string {
  if (!isDeviceFormat(format)) return formatName(format)
  const { points } = DEVICE_FRAMES[format]
  return `${formatName(format)} · ${points[0]} × ${points[1]}`
}

export const FORMAT_OPTIONS: { value: FormatChoice; label: string }[] = [...EXPORT_FORMATS, 'custom' as const].map((format) => ({
  value: format,
  label: formatLabel(format),
}))

const isAspect = (format: FormatChoice) => (EXPORT_ASPECTS as readonly string[]).includes(format)

/**
 * The Format list in order: the ratios under "Aspect ratio", the devices under Figma's Phone, Tablet and Desktop, then
 * "Custom size" under "Custom" (stakeholders, 2026-11-23: "Maybe we add a custom size for those odd layouts?").
 */
export const FORMAT_GROUPS: readonly { title: DeviceFrame['group'] | 'Aspect ratio' | 'Custom'; options: typeof FORMAT_OPTIONS }[] = [
  { title: 'Aspect ratio', options: FORMAT_OPTIONS.filter((option) => isAspect(option.value)) },
  ...(['Phone', 'Tablet', 'Desktop'] as const).map((title) => ({
    title,
    options: FORMAT_OPTIONS.filter((option) => isDeviceFormat(option.value) && DEVICE_FRAMES[option.value].group === title),
  })),
  { title: 'Custom', options: FORMAT_OPTIONS.filter((option) => option.value === 'custom') },
]

/**
 * The mix as the panel keeps it: every share in full, not the URL's whole percents, so moving one color many times
 * never rounds the others' ratios.
 */
export const mixPanelValue = (mix: ColorMix): string => mix.shares.join(',')

function readMix(pack: ColorPack, value: unknown): ColorMix {
  const mix = typeof value === 'string' ? mixFromShares(pack, value.split(',').map(Number)) : null
  return mix ?? defaultMix(pack)
}

/**
 * The mix the panel keeps for a pack, as it is: in light mode it may still have White or Ice on, which the picture
 * leaves out (readToolState gives the mix the picture draws).
 */
export function panelMix(values: Readonly<Record<string, unknown>>, pack: PackId): ColorMix {
  return readMix(getPack(pack), values[MIX_DIAL_KEY])
}

/**
 * The panel config, in panel order: the pack, its mix and, for Primary and Atmospheric (`pack`, the pack chosen in the
 * panel), the Light mode toggle, then the mood and the seed (Shuffle), the filter, the format and its custom size, and
 * Export. Defaults come from the state the page loaded with (the URL), so DialKit's first values already match the
 * link; the size starts as the size of the frame shown. The Density slider under Filter follows the filter chosen in
 * the panel, none while no filter is; DialKit keeps the other values and resets controls whose old value no longer
 * fits.
 */
export function buildDialConfig(initial: ToolState, exportLabel: string, filter: FilterChoice, pack: PackId = initial.pack): DialConfig {
  return {
    [PACK_DIAL_KEY]: { type: 'select', options: PACK_OPTIONS, default: initial.pack },
    [MIX_DIAL_KEY]: { type: 'text', default: mixPanelValue(initial.mix) },
    ...(hasLightMode(getPack(pack)) ? { [LIGHT_DIAL_KEY]: initial.light } : {}),
    mood: { type: 'select', options: MOOD_OPTIONS, default: initial.mood },
    [SEED_DIAL_KEY]: [initial.seed, SEED_MIN, SEED_MAX, 1],
    ...filterDials(initial, filter),
    format: { type: 'select', options: FORMAT_OPTIONS, default: initial.format },
    [SIZE_DIAL_KEY]: { type: 'text', default: sizeName(frameSize(initial)) },
    export: { type: 'action', label: exportLabel },
  }
}

/**
 * Tool state from the panel's live values; anything missing or out of place falls back to a valid value. The look is
 * the mood's one look (`MOOD_LOOKS`). The mix is the panel's, which the color percentages set; in light mode with
 * White or Ice at 0% (lightMix). Light mode is on only for a pack that has it. The size is the panel's while the
 * format is `custom`, and left out otherwise.
 */
export function readToolState(values: Readonly<Record<string, unknown>>, mood: MoodId): ToolState {
  const packValue = values[PACK_DIAL_KEY]
  const pack = typeof packValue === 'string' && isPackId(packValue) ? packValue : DEFAULT_STATE.pack
  const seed = seedForMood(mood, readSeed(values[SEED_DIAL_KEY], DEFAULT_STATE.seed))
  const light = values[LIGHT_DIAL_KEY] === true && hasLightMode(getPack(pack))
  const mix = panelMix(values, pack)
  return {
    mood,
    look: MOOD_LOOKS[mood],
    pack,
    seed,
    ...readFormat(values.format, values[SIZE_DIAL_KEY]),
    mix: light ? lightMix(getPack(pack), mix) : mix,
    ...readFilter(values),
    light,
  }
}
