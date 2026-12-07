import { describe, expect, it } from 'vitest'
import { FORMAT_SIZES, getPack } from '@/light'
import { lightMix } from '@/light/color/lightMode'
import { defaultMix } from '@/light/color/mix'
import { COLOR_DESIGN_PACK, withColorMix } from '@/light/color/stage'
import { buildScene, toolControls, type LightDrag } from './controls'
import { withFilter } from './filterControl'
import { MOOD_LOOKS } from './state'
import { lightScene, picksAspect, toolScene, type ScenePicks } from './toolScene'

describe('the tool scene', () => {
  const drag: LightDrag = { from: [0.3, 0.8], to: [0.7, 0.1] }

  it('draws what the tool drew before it moved here: the design pack, the color stage, then the filter', () => {
    for (const look of Object.values(MOOD_LOOKS))
      for (const line of [undefined, drag]) {
        const frame = FORMAT_SIZES['9:16']
        const picks: ScenePicks = { look, pack: 'elemental', seed: 7, frame, shares: defaultMix(getPack('elemental')).shares, filter: 'grain', strength: 0.4, asymmetrical: true, ground: 0 }
        const aspect = frame.width / frame.height
        const design = getPack(COLOR_DESIGN_PACK)
        const built = buildScene(look, design, 7, toolControls(look, design, 7, aspect, line), aspect)
        const before = withFilter(withColorMix(built, getPack('elemental'), { shares: picks.shares }), { filter: 'grain', strength: 0.4, asymmetrical: true })
        expect(toolScene(picks, line)).toEqual(before)
        expect(lightScene(picks, line)).toEqual(built)
      }
  })

  it("draws light mode's ground, so the preview, the timeline and Export video all show light mode", () => {
    const primary = getPack('primary')
    const shares = lightMix(primary, defaultMix(primary)).shares
    const picks: ScenePicks = { look: MOOD_LOOKS.contour, pack: 'primary', seed: 4, frame: FORMAT_SIZES['16:9'], shares, filter: 'none', strength: 0.5, asymmetrical: true, ground: 1 }
    const aspect = 16 / 9
    const design = getPack(COLOR_DESIGN_PACK)
    for (const line of [undefined, drag]) {
      const built = buildScene(MOOD_LOOKS.contour, design, 4, toolControls(MOOD_LOOKS.contour, design, 4, aspect, line), aspect)
      expect(toolScene(picks, line)).toEqual(withFilter(withColorMix(built, primary, { shares }, 1), { filter: 'none', strength: 0.5, asymmetrical: true }))
      expect(toolScene(picks, line).colorMix?.ground).toBe(1)
    }
    expect(toolScene({ ...picks, ground: 0 }).colorMix?.ground).toBeUndefined()
  })

  it("takes the frame's shape from the export's size, as the export's renderer does", () => {
    expect(picksAspect({ frame: FORMAT_SIZES['16:9'] })).toBeCloseTo(16 / 9, 12)
    expect(picksAspect({ frame: FORMAT_SIZES['iphone-16'] })).toBeCloseTo(393 / 852, 12)
    expect(picksAspect({ frame: { width: 1200, height: 628 } })).toBeCloseTo(1200 / 628, 12)
  })

  it('attaches end-of-path anchor params only while a motion line is shorter than the path', () => {
    const primary = getPack('primary')
    const picks: ScenePicks = { look: MOOD_LOOKS.contour, pack: 'primary', seed: 1, frame: FORMAT_SIZES['16:9'], shares: defaultMix(primary).shares, filter: 'none', strength: 0.5, asymmetrical: true, ground: 0 }
    const partial: LightDrag = { from: drag.from, to: [0.5, 0.45] }
    expect(toolScene(picks, partial, drag).colorMix?.anchor).toEqual(lightScene(picks, drag).params)
    expect(toolScene(picks, drag, drag).colorMix?.anchor).toBeUndefined()
    expect(toolScene(picks, drag).colorMix?.anchor).toBeUndefined()
  })
})
