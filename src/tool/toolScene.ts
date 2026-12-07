import { getPack, type PackId, type RecipeId, type Scene } from '@/light'
import { COLOR_DESIGN_PACK, withColorMix } from '@/light/color/stage'
import { frameAspect, type FrameSize } from '@/light/engine/frame'
import { buildScene, toolControls, type LightDrag } from './controls'
import { withFilter, type FilterState } from './filterControl'

/** What the picture is drawn from besides the line: the panel's picks, the export's size and the mix the picture draws. */
export interface ScenePicks extends FilterState {
  look: RecipeId
  pack: PackId
  seed: number
  /** The export's size in pixels, which sets the frame's shape. */
  frame: FrameSize
  shares: readonly number[]
  /** Light mode's ground (owner, 2026-11-25): 0 for the dark look, 1 for White or Ice (`ColorMixSettings.ground`). */
  ground: number
}

/** Width / height of the frame as the export's renderer sees it; recipes with `compose` lay out the scene for it. */
export const picksAspect = (picks: Pick<ScenePicks, 'frame'>) => frameAspect(picks.frame.width, picks.frame.height)

/** The look's light for a line: the design pack's scene, without the color stage or a filter. */
export function lightScene(picks: ScenePicks, drag?: LightDrag): Scene {
  const aspect = picksAspect(picks)
  const design = getPack(COLOR_DESIGN_PACK)
  return buildScene(picks.look, design, picks.seed, toolControls(picks.look, design, picks.seed, aspect, drag), aspect)
}

/**
 * The picture for a line: every pack draws one design, and the color stage gives it the pack's colors, the mix and in
 * light mode its ground (always on, owner 2026-11-11). While drawing a motion frame before the end of `anchorDrag`,
 * the stage keeps its color placement or orientation from `anchorDrag` so colors never flip or jump as the light grows.
 */
export function toolScene(picks: ScenePicks, drag?: LightDrag, anchorDrag?: LightDrag): Scene {
  const { filter, strength, asymmetrical } = picks
  const anchor = anchorDrag && anchorDrag !== drag ? lightScene(picks, anchorDrag).params : undefined
  return withFilter(withColorMix(lightScene(picks, drag), getPack(picks.pack), { shares: picks.shares }, picks.ground, anchor), { filter, strength, asymmetrical })
}
