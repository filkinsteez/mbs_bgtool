import { defaultMix, isColorOn, MAX_SHARE, MIN_COLORS_ON, onSteps, setColorOn, setShare, type ColorMix } from './mix'
import { hueOrder, type ColorPack, type PackId } from './packs'

/**
 * The packs with a light mode and the color that is their light ground: White in Primary, Ice in Atmospheric (owner,
 * 2026-11-25: "version A behind a 'Light mode' toggle in the Colors card (Primary and Atmospheric only), White/Ice
 * hidden and counted as no color"). Bold and Elemental have none.
 */
export const LIGHT_GROUNDS: Readonly<Partial<Record<PackId, string>>> = { primary: '#FFFFFF', atmospheric: '#F2F4F7' }

/** The place of the pack's light ground color in its color list, or -1 for a pack without light mode. */
export function lightGroundIndex(pack: ColorPack): number {
  const hex = LIGHT_GROUNDS[pack.id]
  return hex === undefined ? -1 : pack.colors.findIndex((color) => color.hex.toUpperCase() === hex)
}

export function hasLightMode(pack: ColorPack): boolean {
  return lightGroundIndex(pack) >= 0
}

/**
 * The mix light mode draws: the light ground color (White or Ice) at 0%, as it is the ground and no color of its own,
 * and the other colors in their ratios on whole steps (onSteps). When fewer than two other colors are on, the others
 * that are off come back at their default share first, in hue order, as at least two colors are always on; no color
 * goes over MAX_SHARE. A mix whose ground color is already off is kept as it is.
 */
export function lightMix(pack: ColorPack, mix: ColorMix): ColorMix {
  const ground = lightGroundIndex(pack)
  if (ground < 0 || !isColorOn(mix, ground)) return mix
  let base = mix
  const othersOn = () => base.shares.filter((_, i) => i !== ground && isColorOn(base, i)).length
  for (const index of hueOrder(pack)) {
    if (othersOn() >= MIN_COLORS_ON) break
    if (index !== ground && !isColorOn(base, index)) base = setColorOn(pack, base, index, true)
  }
  const rest = base.shares.map((share, i) => (i === ground ? 0 : share))
  const total = rest.reduce((sum, share) => sum + share, 0)
  let light: ColorMix = { shares: rest.map((share) => share / total) }
  const most = light.shares.indexOf(Math.max(...light.shares))
  if (light.shares[most] > MAX_SHARE) light = setShare(pack, light, most, MAX_SHARE)
  return onSteps(pack, light)
}

/**
 * The mix when light mode is turned off: the light ground color back at `share` (the share it had before light mode
 * was turned on), or at its default share when there was none, and the other colors in their ratios, on whole steps.
 * A mix whose ground color is on, and a pack without light mode, keep their mix.
 */
export function groundRestored(pack: ColorPack, mix: ColorMix, share?: number): ColorMix {
  const ground = lightGroundIndex(pack)
  if (ground < 0 || isColorOn(mix, ground)) return mix
  const restore = share !== undefined && share > 0 ? share : defaultMix(pack).shares[ground]
  return onSteps(pack, setColorOn(pack, mix, ground, true, restore), ground)
}
