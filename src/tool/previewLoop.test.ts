import { describe, expect, it } from 'vitest'
import { getPack, type Scene } from '@/light'
import { lightMix } from '@/light/color/lightMode'
import { defaultMix } from '@/light/color/mix'
import { withColorMix } from '@/light/color/stage'
import { neighbourScenes } from './previewLoop'

const scene: Scene = { recipe: 'sunset.merged', seed: 1, colors: [], params: {}, lens: {}, output: {} }

describe('the mixes the preview solves ahead of time', () => {
  it('keep light mode’s ground and never bring White back while its row is disabled', () => {
    const primary = getPack('primary')
    const light = withColorMix(scene, primary, lightMix(primary, defaultMix(primary)), 1)
    const ahead = neighbourScenes(light)
    expect(ahead.length).toBeGreaterThan(5)
    for (const next of ahead) {
      expect(next.colorMix?.ground).toBe(1)
      expect(next.colorMix?.shares[1]).toBe(0)
    }
  })

  it('include White’s steps with light mode off', () => {
    const primary = getPack('primary')
    const ahead = neighbourScenes(withColorMix(scene, primary, defaultMix(primary)))
    expect(ahead.some((next) => next.colorMix!.shares[1] !== defaultMix(primary).shares[1])).toBe(true)
    expect(ahead.every((next) => next.colorMix && !('ground' in next.colorMix))).toBe(true)
  })
})
