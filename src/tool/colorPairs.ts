import { getPack, type ColorPack, type PackId } from '@/light'
import { hasLightMode, lightGroundIndex, lightMix } from '@/light/color/lightMode'
import { defaultMix, isColorOn, MIN_COLORS_ON, mixFromShares, type ColorMix } from '@/light/color/mix'

/** A premade mix of a pack's colors: each color by its name in the pack, with its percent of the picture. */
export interface ColorPair {
  name: string
  colors: readonly (readonly [name: string, percent: number])[]
}

/**
 * Toga's premade color mixes under each pack's strips, over the color sliders (ported 2026-12-15 from
 * thisistoga/mbs_bgtool-TC). Picking one turns the pack's other colors off and sets these colors on 5% steps, which
 * the sliders and switches under "Adjust the color mix" then fine-tune.
 */
export const COLOR_PAIRS: Readonly<Record<PackId, readonly ColorPair[]>> = {
  primary: [
    { name: 'Blue & White', colors: [['Meta Blue', 60], ['White', 40]] },
    { name: 'Blue & Black', colors: [['Meta Blue', 60], ['Near-black', 40]] },
    { name: 'White & Black', colors: [['White', 50], ['Near-black', 50]] },
  ],
  bold: [
    { name: 'Blue & Cyan', colors: [['Meta Blue', 60], ['Cyan', 40]] },
    { name: 'Yellow & Orange', colors: [['Yellow', 50], ['Orange-red', 50]] },
    { name: 'Blue & Yellow', colors: [['Meta Blue', 60], ['Yellow', 40]] },
    { name: 'Blue, Cyan & Yellow', colors: [['Meta Blue', 50], ['Cyan', 25], ['Yellow', 25]] },
  ],
  elemental: [
    { name: 'Blue & Lime', colors: [['Meta Blue', 60], ['Lime', 40]] },
    { name: 'Forest & Lime', colors: [['Forest', 50], ['Lime', 50]] },
    { name: 'Blue & Plum', colors: [['Meta Blue', 60], ['Plum', 40]] },
    { name: 'Sand & Blue', colors: [['Tan', 50], ['Meta Blue', 50]] },
    { name: 'Sand, Blue & Lime', colors: [['Tan', 35], ['Meta Blue', 40], ['Lime', 25]] },
    { name: 'Sand, Blue & Plum', colors: [['Tan', 35], ['Meta Blue', 40], ['Plum', 25]] },
    { name: 'Sand, Lime, Blue & Plum', colors: [['Tan', 20], ['Lime', 20], ['Meta Blue', 35], ['Plum', 25]] },
  ],
  atmospheric: [
    { name: 'Blue & Ice', colors: [['Meta Blue', 60], ['Ice', 40]] },
    { name: 'Steel & Ice', colors: [['Steel', 50], ['Ice', 50]] },
    { name: 'Blue & Steel', colors: [['Meta Blue', 60], ['Steel', 40]] },
  ],
}

/** The name of the option that brings every active color of the pack back, at the pack's default mix. */
export const ALL_COLORS = 'All colors'

/** The packs whose Color mix options start with "All colors". Bold and Elemental list only their premade mixes. */
export const ALL_COLORS_PACKS: readonly PackId[] = ['primary', 'atmospheric']

/** The names of the pack's options in panel order: "All colors" where the pack has it, then its premade mixes. */
export function optionNames(packId: PackId): string[] {
  return [...(ALL_COLORS_PACKS.includes(packId) ? [ALL_COLORS] : []), ...COLOR_PAIRS[packId].map((pair) => pair.name)]
}

/**
 * The options' key in the panel, set on their tiles as `data-dial-path` (TilePicker). No DialKit control has it, so
 * their slot sits right after the pack strips' (ToolPanel), and no link parameter has it either: a link keeps a mix as
 * its `mix=`.
 */
export const PAIR_PATH = 'pair'

/** The mix a premade option sets: its colors at their percents and the pack's other colors off. */
export function pairMix(pack: ColorPack, pair: ColorPair): ColorMix {
  const shares = pack.colors.map((color) => pair.colors.find(([name]) => name === color.name)?.[1] ?? 0)
  const mix = mixFromShares(pack, shares)
  if (!mix || pair.colors.some(([name]) => !pack.colors.some((color) => color.name === name))) throw new Error(`${pair.name} is not a pair of ${pack.id}`)
  return mix
}

/**
 * Whether an option is disabled in Light mode: mixes that include the ground color (White in Primary, Ice in
 * Atmospheric) stay in place greyed out while Light mode is on, so the circles don't jump and never disagree with the
 * drawn picture. Primary's "All colors" is also disabled in Light mode because the two non-ground colors are already
 * "Blue & Black"; Atmospheric has four non-ground colors, so its "All colors" stays enabled.
 */
export function isOptionDisabled(packId: PackId, name: string, light: boolean): boolean {
  if (!light) return false
  const pack = getPack(packId)
  const ground = lightGroundIndex(pack)
  if (ground < 0) return false
  if (name === ALL_COLORS) return pack.colors.length - 1 <= MIN_COLORS_ON
  const groundName = pack.colors[ground].name
  const pair = COLOR_PAIRS[packId].find((candidate) => candidate.name === name)
  return pair ? pair.colors.some(([colorName]) => colorName === groundName) : false
}

/** The mix an option sets, by its name: a premade mix's, or the pack's default mix for "All colors". */
export function optionMix(packId: PackId, name: string, light = false): ColorMix {
  const pack = getPack(packId)
  const pair = COLOR_PAIRS[packId].find((candidate) => candidate.name === name)
  const base = pair ? pairMix(pack, pair) : defaultMix(pack)
  return light && hasLightMode(pack) ? lightMix(pack, base) : base
}

/**
 * The mix a pack starts on: its first option's mix. That is "All colors" (default mix) in Primary and Atmospheric,
 * "Blue & Cyan" in Bold, and "Blue & Lime" in Elemental.
 */
export function startMix(packId: PackId): ColorMix {
  return optionMix(packId, optionNames(packId)[0])
}

/**
 * The option the mix shows, by which colors are on: a premade mix while exactly its colors are on, whatever their
 * percents, so the ring stays through slider adjustments; "All colors" while every active color is on (all non-ground
 * colors in Atmospheric Light mode), in a pack that has that option; null otherwise.
 */
export function shownOption(packId: PackId, mix: ColorMix, light = false): string | null {
  const pack = getPack(packId)
  const on = pack.colors.filter((_, index) => isColorOn(mix, index)).map((color) => color.name)
  const inLight = light && hasLightMode(pack)
  if (inLight) {
    const ground = lightGroundIndex(pack)
    if (ALL_COLORS_PACKS.includes(packId) && !isOptionDisabled(packId, ALL_COLORS, true) && !isColorOn(mix, ground) && on.length === pack.colors.length - 1) {
      return ALL_COLORS
    }
  } else if (on.length === pack.colors.length) {
    return ALL_COLORS_PACKS.includes(packId) ? ALL_COLORS : null
  }
  const pair = COLOR_PAIRS[packId].find(
    (candidate) => !isOptionDisabled(packId, candidate.name, inLight) && on.length === candidate.colors.length && candidate.colors.every(([name]) => on.includes(name)),
  )
  return pair?.name ?? null
}
