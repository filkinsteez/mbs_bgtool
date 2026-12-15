import { describe, expect, it } from 'vitest'
import { getPack, PACK_IDS } from '@/light'
import { lightMix } from '@/light/color/lightMode'
import { defaultMix, formatMix, linkMix, MAX_SHARE, MIN_COLORS_ON, MIX_STEP, mixPercents, parseMix, setStep } from '@/light/color/mix'
import { ALL_COLORS, COLOR_PAIRS, isOptionDisabled, optionMix, optionNames, pairMix, shownOption, startMix } from './colorPairs'
import { openingState, parseQuery, toQuery } from './state'

describe('premade color mixes', () => {
  it('define Toga’s options for every pack using exact pack color names', () => {
    for (const id of PACK_IDS) {
      const names = getPack(id).colors.map((color) => color.name)
      expect(COLOR_PAIRS[id], id).toHaveLength(id === 'bold' ? 4 : id === 'elemental' ? 7 : 3)
      expect(new Set(COLOR_PAIRS[id].map((pair) => pair.name)).size, id).toBe(COLOR_PAIRS[id].length)
      for (const pair of COLOR_PAIRS[id]) {
        expect(pair.colors.length, pair.name).toBeGreaterThanOrEqual(MIN_COLORS_ON)
        for (const [name] of pair.colors) expect(names, pair.name).toContain(name)
      }
    }
    expect(COLOR_PAIRS.bold.map((pair) => pair.colors.map(([name]) => name))).toEqual([
      ['Meta Blue', 'Cyan'],
      ['Yellow', 'Orange-red'],
      ['Meta Blue', 'Yellow'],
      ['Meta Blue', 'Cyan', 'Yellow'],
    ])
    expect(COLOR_PAIRS.elemental.map((pair) => pair.name)).toEqual([
      'Blue & Lime',
      'Forest & Lime',
      'Blue & Plum',
      'Sand & Blue',
      'Sand, Blue & Lime',
      'Sand, Blue & Plum',
      'Sand, Lime, Blue & Plum',
    ])
  })

  it('set their colors on 5% steps, summing to 100%, with at least 2 colors on and none over 90%', () => {
    for (const id of PACK_IDS) {
      const pack = getPack(id)
      for (const pair of COLOR_PAIRS[id]) {
        const mix = pairMix(pack, pair)
        const percents = mixPercents(pack, mix)
        expect(percents.reduce((sum, percent) => sum + percent, 0), pair.name).toBe(100)
        expect(percents.filter((percent) => percent > 0), pair.name).toHaveLength(pair.colors.length)
        expect(Math.max(...mix.shares), pair.name).toBeLessThanOrEqual(MAX_SHARE + 1e-9)
        for (const percent of percents) expect(percent % Math.round(MIX_STEP * 100), pair.name).toBe(0)
        for (const [name, percent] of pair.colors) expect(percents[pack.colors.findIndex((color) => color.name === name)], pair.name).toBe(percent)
      }
    }
  })

  it('round-trip cleanly through mix= URL formatting and parsing', () => {
    for (const id of PACK_IDS) {
      const pack = getPack(id)
      for (const pair of COLOR_PAIRS[id]) {
        const mix = pairMix(pack, pair)
        const parsed = parseMix(pack, formatMix(pack, mix))
        expect(parsed.shares, pair.name).toEqual(linkMix(pack, mix).shares)
        expect(shownOption(id, parsed), pair.name).toBe(pair.name)
      }
    }
  })

  it('include "All colors" only for Primary and Atmospheric and start each pack on its first option', () => {
    for (const id of PACK_IDS) {
      const pairs = COLOR_PAIRS[id].map((pair) => pair.name)
      const withAll = id === 'primary' || id === 'atmospheric'
      expect(optionNames(id), id).toEqual(withAll ? [ALL_COLORS, ...pairs] : pairs)
      expect(optionMix(id, ALL_COLORS), id).toEqual(defaultMix(getPack(id)))
      expect(shownOption(id, defaultMix(getPack(id))), id).toBe(withAll ? ALL_COLORS : null)
      expect(shownOption(id, startMix(id)), id).toBe(optionNames(id)[0])
    }
    expect(shownOption('bold', startMix('bold'))).toBe('Blue & Cyan')
    expect(shownOption('elemental', startMix('elemental'))).toBe('Blue & Lime')
  })

  it('open a plain link on Bold Blue & Cyan while keeping explicit pack= and mix= links backwards-compatible', () => {
    const plain = openingState({})
    expect(plain.pack).toBe('bold')
    expect(shownOption(plain.pack, plain.mix)).toBe('Blue & Cyan')
    expect(openingState(new URLSearchParams(toQuery(plain))).mix).toEqual(plain.mix)
    expect(openingState({ pack: 'bold', seed: '3' })).toEqual(parseQuery({ pack: 'bold', seed: '3' }))
    expect(openingState({ mix: 'meta-blue:50,cyan:25,yellow:25' })).toEqual(parseQuery({ mix: 'meta-blue:50,cyan:25,yellow:25' }))
  })

  it('keep a mix ringed through slider changes while the same colors stay on, and clear the ring for custom sets', () => {
    const bold = getPack('bold')
    const [blueCyan] = COLOR_PAIRS.bold
    const picked = pairMix(bold, blueCyan)
    expect(shownOption('bold', picked)).toBe(blueCyan.name)
    expect(shownOption('bold', setStep(bold, picked, 0, 0.75))).toBe(blueCyan.name)
    expect(shownOption('bold', parseMix(bold, 'cyan:50,orange-red:50'))).toBeNull()
    expect(shownOption('bold', parseMix(bold, 'meta-blue:50,cyan:25,yellow:25'))).toBe('Blue, Cyan & Yellow')
    expect(shownOption('bold', parseMix(bold, 'meta-blue:50,cyan:25,orange-red:25'))).toBeNull()
  })
})

describe('premade color mixes in Light mode', () => {
  it('disable White-based options in Primary Light mode and ring Blue & Black for the active pair', () => {
    const primary = getPack('primary')
    expect(optionNames('primary').map((name) => [name, isOptionDisabled('primary', name, true)])).toEqual([
      ['All colors', true],
      ['Blue & White', true],
      ['Blue & Black', false],
      ['White & Black', true],
    ])
    const light = lightMix(primary, defaultMix(primary))
    expect(shownOption('primary', light, true)).toBe('Blue & Black')
  })

  it('disable Ice-based options in Atmospheric Light mode while keeping All colors and Blue & Steel active', () => {
    const atmospheric = getPack('atmospheric')
    expect(optionNames('atmospheric').map((name) => [name, isOptionDisabled('atmospheric', name, true)])).toEqual([
      ['All colors', false],
      ['Blue & Ice', true],
      ['Steel & Ice', true],
      ['Blue & Steel', false],
    ])
    const allLight = optionMix('atmospheric', ALL_COLORS, true)
    expect(mixPercents(atmospheric, allLight)).toEqual([70, 0, 10, 10, 10])
    expect(shownOption('atmospheric', allLight, true)).toBe(ALL_COLORS)
    const blueSteel = optionMix('atmospheric', 'Blue & Steel', true)
    expect(shownOption('atmospheric', blueSteel, true)).toBe('Blue & Steel')
    // Three non-ground colors (e.g. Meta Blue, Steel, Slate) match neither All colors nor Blue & Steel.
    expect(shownOption('atmospheric', parseMix(atmospheric, 'meta-blue:60,steel:20,slate:20'), true)).toBeNull()
  })

  it('never disable options in Dark mode or in packs without Light mode', () => {
    for (const id of PACK_IDS) {
      for (const name of optionNames(id)) {
        expect(isOptionDisabled(id, name, false), `${id} dark ${name}`).toBe(false)
        if (id === 'bold' || id === 'elemental') expect(isOptionDisabled(id, name, true), `${id} light ${name}`).toBe(false)
      }
    }
  })
})
