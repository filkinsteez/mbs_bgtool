import { getPack, type PackId } from '@/light'
import { groundRestored, lightGroundIndex } from '@/light/color/lightMode'
import type { ColorMix } from '@/light/color/mix'

/** White's share in Primary or Ice's in Atmospheric, as the panel's mix last had it on. */
export interface GroundShare {
  pack: PackId
  share: number
}

/** White's or Ice's share in a panel mix while it is on; null when it is off or the pack has no light mode. */
export function groundShareOf(pack: PackId, mix: ColorMix): GroundShare | null {
  const ground = lightGroundIndex(getPack(pack))
  return ground >= 0 && mix.shares[ground] > 0 ? { pack, share: mix.shares[ground] } : null
}

/**
 * What the panel remembers after a change: White's or Ice's share while the panel's mix has it on, else the share
 * remembered for the same pack, so light mode can be turned off to it.
 */
export function rememberGround(pack: PackId, mix: ColorMix, before: GroundShare | null): GroundShare | null {
  return groundShareOf(pack, mix) ?? (before?.pack === pack ? before : null)
}

/**
 * The panel's mix with White or Ice back: at the share remembered for the pack (the share it had before light mode set
 * it to 0%), or its default share; the other colors keep their ratio. The mix as it is when White or Ice is on.
 */
export function fullPanelMix(pack: PackId, mix: ColorMix, remembered: GroundShare | null): ColorMix {
  return groundRestored(getPack(pack), mix, remembered?.pack === pack ? remembered.share : undefined)
}
