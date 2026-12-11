import { describe, expect, it } from 'vitest'
import { defaultMix, mixFromShares, parseMix } from './mix'
import { getPack, PACKS } from './packs'
import { isSaffronAllowed, saffronOrder, sunriseOrder } from './saffron'
import { sunsetStopTable } from './sunsetStage'

function namesOf(packId: 'primary' | 'bold' | 'elemental' | 'atmospheric', indices: readonly number[]): string[] {
  const pack = getPack(packId)
  return indices.map((i) => pack.colors[i].name)
}

function indicesOf(packId: 'primary' | 'bold' | 'elemental' | 'atmospheric', names: readonly string[]): number[] {
  const pack = getPack(packId)
  return names.map((name) => pack.colors.findIndex((c) => c.name === name))
}

describe('Saffron allowed/disallowed transition rules', () => {
  it('keeps every default pack hue order 100% Saffron-compliant', () => {
    for (const pack of PACKS) {
      const all = pack.colors.map((_, i) => i)
      const ordered = saffronOrder(pack, all)
      expect(ordered).toHaveLength(pack.colors.length)
      for (let i = 1; i < ordered.length; i++) {
        expect(
          isSaffronAllowed(pack.id, pack.colors[ordered[i - 1]].name, pack.colors[ordered[i]].name),
          `${pack.id}: ${pack.colors[ordered[i - 1]].name} -> ${pack.colors[ordered[i]].name}`,
        ).toBe(true)
      }
    }
  })

  it('reorders Bold without Cyan to Meta Blue -> Orange-red -> Yellow (avoiding Meta Blue -> Yellow)', () => {
    const bold = getPack('bold')
    const ordered = saffronOrder(bold, indicesOf('bold', ['Meta Blue', 'Yellow', 'Orange-red']))
    expect(namesOf('bold', ordered)).toEqual(['Meta Blue', 'Orange-red', 'Yellow'])
    const sunrise = sunriseOrder(bold, indicesOf('bold', ['Meta Blue', 'Yellow', 'Orange-red']), false)
    expect(namesOf('bold', sunrise)).toEqual(['Meta Blue', 'Orange-red', 'Yellow'])
  })

  it('reorders Bold without Yellow to Cyan -> Meta Blue -> Orange-red (avoiding Cyan -> Orange-red)', () => {
    const bold = getPack('bold')
    const ordered = saffronOrder(bold, indicesOf('bold', ['Meta Blue', 'Cyan', 'Orange-red']))
    expect(namesOf('bold', ordered)).toEqual(['Cyan', 'Meta Blue', 'Orange-red'])
  })

  it('reorders Elemental without Lime to Tan -> Forest -> Plum -> Meta Blue (avoiding Forest -> Meta Blue)', () => {
    const elemental = getPack('elemental')
    const ordered = saffronOrder(elemental, indicesOf('elemental', ['Tan', 'Forest', 'Meta Blue', 'Plum']))
    expect(namesOf('elemental', ordered)).toEqual(['Tan', 'Forest', 'Plum', 'Meta Blue'])
    for (let i = 1; i < ordered.length; i++) {
      expect(isSaffronAllowed('elemental', elemental.colors[ordered[i - 1]].name, elemental.colors[ordered[i]].name)).toBe(true)
    }
  })

  it('reorders Atmospheric without Ice & Steel to Meta Blue -> Near-black -> Slate (avoiding Meta Blue -> Slate)', () => {
    const atmospheric = getPack('atmospheric')
    const ordered = saffronOrder(atmospheric, indicesOf('atmospheric', ['Meta Blue', 'Slate', 'Near-black']))
    expect(namesOf('atmospheric', ordered)).toEqual(['Meta Blue', 'Near-black', 'Slate'])
  })

  it('accepts Saffron color aliases in parseMix while preserving canonical slugs', () => {
    const bold = getPack('bold')
    expect(parseMix(bold, 'meta-blue:55,teal:15,yellow:15,orange:15').shares).toEqual(defaultMix(bold).shares)
    const elemental = getPack('elemental')
    expect(parseMix(elemental, 'sand:10,forest:10,lime:10,meta-blue:60,plum:10').shares).toEqual(defaultMix(elemental).shares)
    const atmospheric = getPack('atmospheric')
    expect(parseMix(atmospheric, 'meta-blue:60,mist:10,steel:10,slate:10,meta-gray:10').shares).toEqual(defaultMix(atmospheric).shares)
  })

  it('builds pack-only stops in sunsetStopTable matching active shares and Saffron rules', () => {
    const bold = getPack('bold')
    const noCyan = mixFromShares(bold, [0.55, 0, 0.2, 0.25])!
    const table = sunsetStopTable(bold, noCyan, false)
    expect(table.hexes).toEqual(['#0064E0', '#FF4F00', '#FFD61E'])
    expect(table.shares.map((s) => Number(s.toFixed(2)))).toEqual([0.55, 0.25, 0.2])
    expect(table.halfWidthsL.length).toBe(2)
    expect(table.halfWidthsR.length).toBe(2)
  })

  it('orders Atmospheric Sunrise monotonically without any Saffron-disallowed pairs across every active subset', () => {
    const atmospheric = getPack('atmospheric')
    const all = atmospheric.colors.map((_, i) => i)
    // Default Dark: Near-black connects directly into Meta Blue -> Steel -> Ice (zero pale Steel reversal before Meta Blue).
    expect(namesOf('atmospheric', sunriseOrder(atmospheric, all, false))).toEqual([
      'Slate',
      'Near-black',
      'Meta Blue',
      'Steel',
      'Ice',
    ])
    // Default Light (Ice is ground): Steel -> Meta Blue -> Near-black -> Slate (strictly monotonic light -> deep navy).
    const lightActive = indicesOf('atmospheric', ['Meta Blue', 'Steel', 'Slate', 'Near-black'])
    expect(namesOf('atmospheric', sunriseOrder(atmospheric, lightActive, true))).toEqual([
      'Steel',
      'Meta Blue',
      'Near-black',
      'Slate',
    ])
    // Exhaustive check across all 26 subsets of >= 2 colors in both Dark and Light mode.
    const n = atmospheric.colors.length
    for (let mask = 1; mask < 1 << n; mask++) {
      const subset: number[] = []
      for (let i = 0; i < n; i++) if (mask & (1 << i)) subset.push(i)
      if (subset.length < 2) continue
      const names = namesOf('atmospheric', subset)
      const impossiblePair = subset.length === 2 && names.includes('Meta Blue') && names.includes('Slate')
      if (impossiblePair) continue
      for (const lightMode of [false, true]) {
        const seq = sunriseOrder(atmospheric, subset, lightMode)
        expect(seq).toHaveLength(subset.length)
        for (let i = 1; i < seq.length; i++) {
          expect(
            isSaffronAllowed('atmospheric', atmospheric.colors[seq[i - 1]].name, atmospheric.colors[seq[i]].name),
            `light=${lightMode} subset=${names.join(',')} -> ${namesOf('atmospheric', seq).join(' -> ')}`,
          ).toBe(true)
        }
      }
    }
  })
})
