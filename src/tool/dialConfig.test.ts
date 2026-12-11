import { DialStore } from 'dialkit'
import { describe, expect, it } from 'vitest'
import { getPack } from '@/light'
import { defaultMix, mixPercents, setShare, type ColorMix } from '@/light/color/mix'
import { buildDialConfig, LIGHT_DIAL_KEY, MIX_DIAL_KEY, mixPanelValue, MOOD_OPTIONS, panelLabels, panelMix, readToolState, SEED_DIAL_KEY } from './dialConfig'
import { DEFAULT_STATE, parseQuery } from './state'

describe('seed slider in the panel', () => {
  it('sits right after the mood, runs 1 to 100 in steps of 1, keeps its value across Contour/Rush, and wraps onto 1..4 on Sunrise', () => {
    const id = 'seed-check'
    const start = parseQuery({ mood: 'contour', seed: '7976' })
    DialStore.registerPanel(id, 'Check', buildDialConfig(start, 'Export', 'none'))
    const controls = () => DialStore.getPanel(id)!.controls
    const after = (path: string) => controls()[controls().findIndex((control) => control.path === path) + 1]
    expect(after('mood')).toMatchObject({ type: 'slider', path: SEED_DIAL_KEY, label: 'Seed', min: 1, max: 100, step: 1 })
    expect(DialStore.getValue(id, SEED_DIAL_KEY)).toBe(76)
    expect(readToolState(DialStore.getValues(id), 'contour').seed).toBe(76)

    DialStore.updateValue(id, SEED_DIAL_KEY, 37)
    DialStore.updateValue(id, 'mood', 'rush')
    expect(readToolState(DialStore.getValues(id), 'rush').seed).toBe(37)
    expect(readToolState(DialStore.getValues(id), 'sunset').seed).toBe(1)

    expect(readToolState({}, 'sunset').seed).toBe(DEFAULT_STATE.seed)
    expect(readToolState({ [SEED_DIAL_KEY]: 'abc' }, 'sunset').seed).toBe(DEFAULT_STATE.seed)
    DialStore.unregisterPanel(id)
  })
})

describe('panel controls', () => {
  it('run in step order: the pack and its mix, the mood and Shuffle, the filter, the format, its custom size and Export, with no Look or light Strength', () => {
    const id = 'order-check'
    const paths = () => DialStore.getPanel(id)!.controls.map((control) => control.path)
    DialStore.registerPanel(id, 'Check', buildDialConfig(DEFAULT_STATE, 'Export', 'grain'))
    expect(paths()).toEqual(['colors', 'mix', 'mood', 'seed', 'filter', 'density', 'format', 'size', 'export'])
    DialStore.updatePanel(id, 'Check', buildDialConfig(DEFAULT_STATE, 'Export', 'none'))
    expect(paths()).toEqual(['colors', 'mix', 'mood', 'seed', 'filter', 'format', 'size', 'export'])
    DialStore.unregisterPanel(id)
  })

  it("keep a custom size the panel is given, and read it back with the format", () => {
    const id = 'size-check'
    DialStore.registerPanel(id, 'Check', buildDialConfig(parseQuery({ format: 'custom', size: '1200x628' }), 'Export', 'none'))
    expect(DialStore.getValues(id)).toMatchObject({ format: 'custom', size: '1200x628' })
    DialStore.updateValues(id, { size: '640x2560' })
    expect(readToolState(DialStore.getValues(id), 'sunset')).toMatchObject({ format: 'custom', size: { width: 640, height: 2560 } })
    DialStore.updateValues(id, { format: '1:1' })
    expect(readToolState(DialStore.getValues(id), 'sunset')).not.toHaveProperty('size')
    DialStore.unregisterPanel(id)
  })

  it('offer Sunrise, Contour and Rush as the moods, with their code ids kept', () => {
    expect(MOOD_OPTIONS).toEqual([
      { value: 'sunset', label: 'Sunrise' },
      { value: 'contour', label: 'Contour' },
      { value: 'rush', label: 'Rush' },
    ])
  })
})

describe('the color mix in the panel', () => {
  const bold = getPack('bold')
  const elemental = getPack('elemental')
  const near = (mix: ColorMix) => ({ shares: mix.shares.map((share) => expect.closeTo(share, 12)) })

  it("starts at the link's mix, and keeps the panel's mix with every share in full", () => {
    const id = 'mix-check'
    const linked = parseQuery({ pack: 'bold', mix: 'meta-blue:25,cyan:50,yellow:25' })
    DialStore.registerPanel(id, 'Check', buildDialConfig(linked, 'Export', 'none'))
    expect(DialStore.getValue(id, MIX_DIAL_KEY)).toBe(mixPanelValue(linked.mix))
    expect(readToolState(DialStore.getValues(id), 'sunset').mix).toEqual(near(linked.mix))
    expect(readToolState(DialStore.getValues(id), 'sunset')).not.toHaveProperty('colormix')

    const moved = setShare(bold, linked.mix, 1, 0.35)
    DialStore.updateValue(id, MIX_DIAL_KEY, mixPanelValue(moved))
    expect(readToolState(DialStore.getValues(id), 'sunset').mix).toEqual(near(moved))
    expect(moved.shares.map((share) => share * 100)).not.toEqual(mixPercents(bold, moved))
    DialStore.unregisterPanel(id)
  })

  it("falls back to the pack's default for a mix that is missing, unreadable or another pack's", () => {
    expect(readToolState({}, 'sunset').mix).toEqual(defaultMix(bold))
    expect(readToolState({ [MIX_DIAL_KEY]: 'abc' }, 'sunset').mix).toEqual(defaultMix(bold))
    expect(readToolState({ [MIX_DIAL_KEY]: 0.4 }, 'sunset').mix).toEqual(defaultMix(bold))
    expect(readToolState({ colors: 'elemental', [MIX_DIAL_KEY]: mixPanelValue(defaultMix(bold)) }, 'sunset').mix).toEqual(defaultMix(elemental))
  })
})

describe('the look in the tool state', () => {
  it("is the mood's one look at every seed", () => {
    for (const seed of [1, 2, 3, 6, 7, 100]) {
      expect(readToolState({ seed }, 'sunset').look, `seed ${seed}`).toBe('sunset.merged')
      expect(readToolState({ seed }, 'contour').look, `seed ${seed}`).toBe('contour.merged')
      expect(readToolState({ seed }, 'rush').look, `seed ${seed}`).toBe('rush.split')
    }
  })
})

describe('the Light mode toggle', () => {
  const primary = getPack('primary')

  it('sits right after the color mix for Primary and Atmospheric only, reads "Light mode" and starts off', () => {
    const id = 'light-check'
    const paths = () => DialStore.getPanel(id)!.controls.map((control) => control.path)
    const start = parseQuery({ pack: 'primary' })
    DialStore.registerPanel(id, 'Check', buildDialConfig(start, 'Export', 'none'))
    expect(paths().slice(0, 4)).toEqual(['colors', 'mix', LIGHT_DIAL_KEY, 'mood'])
    expect(DialStore.getPanel(id)!.controls[2]).toMatchObject({ type: 'toggle' })
    expect(DialStore.getValue(id, LIGHT_DIAL_KEY)).toBe(false)
    expect(panelLabels('none')[LIGHT_DIAL_KEY]).toBe('Light mode')
    DialStore.updatePanel(id, 'Check', buildDialConfig(start, 'Export', 'none', 'atmospheric'))
    expect(paths()).toContain(LIGHT_DIAL_KEY)
    for (const pack of ['bold', 'elemental'] as const) {
      DialStore.updatePanel(id, 'Check', buildDialConfig(start, 'Export', 'none', pack))
      expect(paths(), pack).not.toContain(LIGHT_DIAL_KEY)
    }
    DialStore.unregisterPanel(id)
  })

  it('starts on for a light link, and the picture leaves White or Ice out of the mix while it is on', () => {
    const start = parseQuery({ pack: 'primary', mode: 'light' })
    expect(buildDialConfig(start, 'Export', 'none')[LIGHT_DIAL_KEY]).toBe(true)
    const values = { colors: 'primary', [MIX_DIAL_KEY]: mixPanelValue(defaultMix(primary)), [LIGHT_DIAL_KEY]: true }
    const state = readToolState(values, 'sunset')
    expect(state.light).toBe(true)
    expect(mixPercents(primary, state.mix)).toEqual([65, 0, 35])
    expect(panelMix(values, 'primary')).toEqual(defaultMix(primary))
    expect(readToolState({ ...values, [LIGHT_DIAL_KEY]: false }, 'sunset').mix).toEqual(defaultMix(primary))
  })

  it('is off in Bold and Elemental whatever the panel holds', () => {
    const state = readToolState({ colors: 'bold', [LIGHT_DIAL_KEY]: true }, 'sunset')
    expect(state.light).toBe(false)
    expect(state.mix).toEqual(defaultMix(getPack('bold')))
  })
})
