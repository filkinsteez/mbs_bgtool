import { describe, expect, it } from 'vitest'
import { getPack } from '@/light'
import { lightMix } from '@/light/color/lightMode'
import { defaultMix, mixFromShares, mixPercents } from '@/light/color/mix'
import { fullPanelMix, groundShareOf, rememberGround } from './lightToggle'

const primary = getPack('primary')

describe('White or Ice when light mode turns off', () => {
  it('comes back at the share it had before light mode set it to 0%, the others keeping their new ratio', () => {
    const before = mixFromShares(primary, [0.45, 0.35, 0.2])!
    const remembered = groundShareOf('primary', before)
    expect(remembered).toEqual({ pack: 'primary', share: before.shares[1] })
    const moved = mixFromShares(primary, [0.8, 0, 0.2])!
    expect(rememberGround('primary', moved, remembered)).toEqual(remembered)
    expect(mixPercents(primary, fullPanelMix('primary', moved, remembered))).toEqual([50, 35, 15])
  })

  it('comes back at its default share for a link that opened in light mode', () => {
    const light = lightMix(primary, defaultMix(primary))
    expect(groundShareOf('primary', light)).toBeNull()
    expect(mixPercents(primary, fullPanelMix('primary', light, null))).toEqual([50, 25, 25])
  })

  it('leaves a mix that still has it on, and forgets a share remembered for another pack', () => {
    const full = defaultMix(primary)
    expect(fullPanelMix('primary', full, { pack: 'primary', share: 0.4 })).toBe(full)
    const atmospheric = getPack('atmospheric')
    const light = lightMix(atmospheric, defaultMix(atmospheric))
    expect(rememberGround('atmospheric', light, { pack: 'primary', share: 0.4 })).toBeNull()
    expect(mixPercents(atmospheric, fullPanelMix('atmospheric', light, { pack: 'primary', share: 0.4 }))).toEqual([60, 10, 10, 10, 10])
  })
})
