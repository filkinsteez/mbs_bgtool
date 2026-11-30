import { describe, expect, it } from 'vitest'
import { groundRestored, hasLightMode, lightGroundIndex, lightMix } from './lightMode'
import { defaultMix, MAX_SHARE, MIX_STEP, mixFromShares, mixPercents } from './mix'
import { getPack, PACKS } from './packs'

const primary = getPack('primary')
const atmospheric = getPack('atmospheric')
const onSteps = (shares: readonly number[]) => shares.every((share) => Math.abs(share / MIX_STEP - Math.round(share / MIX_STEP)) < 1e-9)

describe('the packs with a light mode', () => {
  it('are Primary, on White, and Atmospheric, on Ice', () => {
    expect(PACKS.filter(hasLightMode).map((pack) => pack.id)).toEqual(['primary', 'atmospheric'])
    expect(primary.colors[lightGroundIndex(primary)].name).toBe('White')
    expect(atmospheric.colors[lightGroundIndex(atmospheric)].name).toBe('Ice')
    expect(lightGroundIndex(getPack('bold'))).toBe(-1)
    expect(lightGroundIndex(getPack('elemental'))).toBe(-1)
  })
})

describe('the light mix', () => {
  it('sets White or Ice to 0% and keeps the other colors in ratio on 5% steps', () => {
    expect(mixPercents(primary, lightMix(primary, defaultMix(primary)))).toEqual([65, 0, 35])
    expect(mixPercents(atmospheric, lightMix(atmospheric, defaultMix(atmospheric)))).toEqual([70, 0, 10, 10, 10])
    const steel = mixFromShares(atmospheric, [0.5, 0.1, 0.3, 0.1, 0])!
    expect(mixPercents(atmospheric, lightMix(atmospheric, steel))).toEqual([55, 0, 35, 10, 0])
  })

  it('keeps a mix that already has White or Ice off, and the mixes of packs without light mode', () => {
    const light = lightMix(primary, defaultMix(primary))
    expect(lightMix(primary, light)).toBe(light)
    const bold = defaultMix(getPack('bold'))
    expect(lightMix(getPack('bold'), bold)).toBe(bold)
  })

  it('brings back a color at its default share when only one other color would be left on', () => {
    const blueAndWhite = mixFromShares(primary, [0.5, 0.5, 0])!
    const light = lightMix(primary, blueAndWhite)
    expect(light.shares[1]).toBe(0)
    expect(light.shares.filter((share) => share > 0)).toHaveLength(2)
    expect(mixFromShares(primary, light.shares)).not.toBeNull()
    expect(onSteps(light.shares)).toBe(true)
  })

  it('never puts a color over the most one color can have', () => {
    const mostlyBlue = mixFromShares(primary, [0.8, 0.15, 0.05])!
    const light = lightMix(primary, mostlyBlue)
    expect(Math.max(...light.shares)).toBeLessThanOrEqual(MAX_SHARE + 1e-9)
    expect(mixPercents(primary, light)).toEqual([90, 0, 10])
  })
})

describe('turning light mode off', () => {
  it('brings White or Ice back at the share it had, the others keeping their ratio, on 5% steps', () => {
    const light = lightMix(primary, defaultMix(primary))
    expect(mixPercents(primary, groundRestored(primary, light, 0.25))).toEqual([50, 25, 25])
    expect(mixPercents(atmospheric, groundRestored(atmospheric, lightMix(atmospheric, defaultMix(atmospheric)), 0.1))).toEqual([60, 10, 10, 10, 10])
    const moved = mixFromShares(primary, [0.8, 0, 0.2])!
    const back = groundRestored(primary, moved, 0.25)
    expect(mixPercents(primary, back)).toEqual([60, 25, 15])
    expect(onSteps(back.shares)).toBe(true)
  })

  it('brings it back at its default share when it had none, and keeps a mix that has it on', () => {
    expect(mixPercents(primary, groundRestored(primary, mixFromShares(primary, [0.8, 0, 0.2])!))).toEqual([60, 25, 15])
    const full = defaultMix(primary)
    expect(groundRestored(primary, full, 0.4)).toBe(full)
    const bold = defaultMix(getPack('bold'))
    expect(groundRestored(getPack('bold'), bold)).toBe(bold)
  })
})
