import { FORMAT_SIZES, getPack, type ExportFormat, type PackId, type RecipeId, type Scene } from '@/light'
import { COLOR_DESIGN_PACK, withColorMix } from '@/light/color/stage'
import { buildScene, toolControls, type LightDrag } from './controls'
import { withFilter, type FilterState } from './filterControl'

/** What the picture is drawn from besides the line: the panel's picks and the mix the picture draws. */
export interface ScenePicks extends FilterState {
  look: RecipeId
  pack: PackId
  seed: number
  format: ExportFormat
  shares: readonly number[]
}

/** Width / height of the format's frame; recipes with `compose` lay out the scene for it. */
export const frameAspect = (format: ExportFormat) => FORMAT_SIZES[format].width / FORMAT_SIZES[format].height

/** The look's light for a line: the design pack's scene, without the color stage or a filter. */
export function lightScene(picks: ScenePicks, drag?: LightDrag): Scene {
  const aspect = frameAspect(picks.format)
  const design = getPack(COLOR_DESIGN_PACK)
  return buildScene(picks.look, design, picks.seed, toolControls(picks.look, design, picks.seed, aspect, drag), aspect)
}

/** The picture for a line: every pack draws one design, and the color stage gives it the pack's colors and the mix (always on, owner 2026-11-11). */
export function toolScene(picks: ScenePicks, drag?: LightDrag): Scene {
  const { filter, strength, asymmetrical } = picks
  return withFilter(withColorMix(lightScene(picks, drag), getPack(picks.pack), { shares: picks.shares }), { filter, strength, asymmetrical })
}
