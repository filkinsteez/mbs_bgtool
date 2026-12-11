import { describe, expect, it } from 'vitest'
import { getPack } from '@/light'
import { defaultMix, mixFromShares, mixPercents, setStep } from '@/light/color/mix'
import {
  allowsMoodDrag,
  customMix,
  DEFAULT_STATE,
  MOOD_IDS,
  MOOD_LOOKS,
  parseDrag,
  parsePoint,
  parseQuery,
  randomSeed,
  readSeed,
  SEED_MAX,
  SEED_MIN,
  sceneLook,
  seedForMood,
  SUNRISE_CROP_COUNT,
  toQuery,
  type ToolState,
} from './state'

const bold = getPack('bold')
const elemental = getPack('elemental')
const atmospheric = getPack('atmospheric')

describe('tool state in the URL', () => {
  it('uses the defaults for an empty query', () => {
    expect(parseQuery({})).toEqual(DEFAULT_STATE)
    expect(parseQuery(new URLSearchParams(''))).toEqual(DEFAULT_STATE)
  })

  it('round-trips a state through the query', () => {
    const state: ToolState = {
      mood: 'contour',
      look: 'contour.merged',
      pack: 'atmospheric',
      seed: 43,
      format: '4:5',
      mix: defaultMix(atmospheric),
      filter: 'none',
      strength: 0.5,
      asymmetrical: true,
      light: false,
    }
    const query = toQuery(state)
    expect(query).toBe('mood=contour&look=merged&pack=atmospheric&seed=43&format=4x5')
    expect(parseQuery(new URLSearchParams(query))).toEqual(state)
  })

  it('round-trips Primary with its mix, and keeps Bold as the pack a plain link opens with', () => {
    const query = 'mood=rush&look=split&pack=primary&mix=white:75,meta-blue:13,near-black:12&seed=4&format=9x16'
    const state = parseQuery(new URLSearchParams(query))
    expect(state.pack).toBe('primary')
    expect(mixPercents(getPack('primary'), state.mix)).toEqual([13, 75, 12])
    expect(toQuery(state)).toBe(query)
    expect(DEFAULT_STATE.pack).toBe('bold')
  })

  it("ignores an old link's intensity (the light's Strength) and no longer writes it", () => {
    const old = parseQuery(new URLSearchParams('mood=contour&look=beam&pack=bold&intensity=0.7&seed=15&format=16x9'))
    expect(old).toEqual(parseQuery(new URLSearchParams('mood=contour&look=beam&pack=bold&seed=15&format=16x9')))
    expect(old).not.toHaveProperty('intensity')
    expect(toQuery(old)).toBe('mood=contour&look=merged&pack=bold&seed=15&format=16x9')
  })

  it("ignores the removed sample headline's headline=1 in an old link and does not write it back", () => {
    const old = parseQuery(new URLSearchParams('mood=sunset&look=bands&seed=1&headline=1'))
    expect(old).toEqual(DEFAULT_STATE)
    expect(toQuery(old)).not.toContain('headline')
  })

  it('writes the filter last, only when one is on', () => {
    const state: ToolState = { ...DEFAULT_STATE, filter: 'grain', strength: 0.35 }
    const query = toQuery(state)
    expect(query).toBe('mood=sunset&look=merged&pack=bold&seed=1&format=16x9&filter=grain&strength=0.35')
    expect(parseQuery(new URLSearchParams(query))).toEqual(state)
    expect(toQuery(DEFAULT_STATE)).not.toContain('filter')
  })

  it("writes Pixel's Asymmetrical toggle after the strength only when it is off, so links with it on stay as they were", () => {
    const off: ToolState = { ...DEFAULT_STATE, filter: 'pixel', strength: 0.5, asymmetrical: false }
    expect(toQuery(off)).toBe('mood=sunset&look=merged&pack=bold&seed=1&format=16x9&filter=pixel&strength=0.5&asymmetrical=off')
    expect(parseQuery(new URLSearchParams(toQuery(off)))).toEqual(off)
    const on: ToolState = { ...off, asymmetrical: true }
    expect(toQuery(on)).toBe('mood=sunset&look=merged&pack=bold&seed=1&format=16x9&filter=pixel&strength=0.5')
    expect(parseQuery(new URLSearchParams(toQuery(on)))).toEqual(on)
    // An old link or history row with Pixel opens with the toggle on.
    expect(parseQuery(new URLSearchParams('mood=contour&look=merged&pack=bold&seed=4&format=16x9&filter=pixel&strength=0.3')).asymmetrical).toBe(true)
  })

  it("ignores old links' Softness, Horizon and Light position, and no longer writes them", () => {
    const old = parseQuery(new URLSearchParams('mood=sunset&look=ramp&seed=7&softness=0.3&horizon=0.7'))
    expect(old).toEqual({ ...DEFAULT_STATE, seed: 3 })
    expect(toQuery(old)).toBe('mood=sunset&look=merged&pack=bold&seed=3&format=16x9')
    const contour = parseQuery(new URLSearchParams('mood=contour&look=beam&light=0.9'))
    expect(contour).toMatchObject({ mood: 'contour', look: 'contour.merged' })
    expect(toQuery(contour)).not.toMatch(/softness|horizon|light/)
  })

  it('fixes looks from another mood and clamps values', () => {
    const state = parseQuery({ mood: 'sunset', look: 'rim', seed: '0', format: '2:1', pack: 'neon' })
    expect(state.look).toBe('sunset.merged')
    expect(state.seed).toBe(1)
    expect(state.format).toBe('16:9')
    expect(state.pack).toBe('bold')
  })
})

describe('the color mix in the URL', () => {
  const custom = mixFromShares(bold, [25, 75, 0, 0])!

  it("gives a link without mix= the pack's default mix, and the default mix writes no mix=", () => {
    const plain = parseQuery(new URLSearchParams('mood=sunset&look=merged&pack=bold&seed=1&format=16x9'))
    expect(plain).toEqual(DEFAULT_STATE)
    expect(plain.mix).toEqual(defaultMix(bold))
    expect(parseQuery({ pack: 'elemental' }).mix).toEqual(defaultMix(elemental))
    expect(toQuery(plain)).toBe('mood=sunset&look=merged&pack=bold&seed=1&format=16x9')
    expect(new URLSearchParams(toQuery({ ...plain, mix: setStep(bold, defaultMix(bold), 1, 0.25) })).get('mix')).toBe('meta-blue:45,cyan:25,yellow:15,orange-red:15')
  })

  it('round-trips a mix by color name after the pack, with its commas and colons as they are', () => {
    const query = 'mood=contour&look=merged&pack=bold&mix=meta-blue:25,cyan:75&from=0.3,0.7&to=0.7,0.3&seed=4&format=9x16&filter=grain&strength=0.4'
    const state = parseQuery(new URLSearchParams(query))
    expect(state.mix).toEqual(custom)
    expect(toQuery(state)).toBe(query)
    expect(parseQuery({ ...Object.fromEntries(new URLSearchParams(query)) })).toEqual(state)
    expect(customMix(state)).toBe('meta-blue:25,cyan:75')
    expect(customMix({ ...state, mix: defaultMix(bold) })).toBeNull()
  })

  it('reads the colors in any order and writes them in hue order, with the colors it leaves out off', () => {
    const state = parseQuery({ pack: 'elemental', mix: 'plum:20,meta-blue:40,tan:40' })
    expect(toQuery(state)).toContain('mix=tan:40,meta-blue:40,plum:20')
    expect(state.mix.shares.filter((share) => share === 0)).toHaveLength(2)
  })

  it("ignores an old link's colormix=, keeping its mix=", () => {
    for (const old of ['colormix=1', 'colormix=0', 'colormix=yes']) {
      const state = parseQuery(new URLSearchParams(`mood=sunset&look=bands&pack=bold&${old}&mix=meta-blue:25,cyan:75&seed=1&format=16x9`))
      expect(state, old).not.toHaveProperty('colormix')
      expect(state.mix, old).toEqual(custom)
      expect(toQuery(state), old).toBe('mood=sunset&look=merged&pack=bold&mix=meta-blue:25,cyan:75&seed=1&format=16x9')
    }
  })

  it("takes the pack's default mix for a mix= it cannot read or that doesn't fit the pack, and for the old positional mix=", () => {
    for (const value of ['', 'abc', 'cyan:100', 'meta-blue:95,cyan:5', 'cyan:0,yellow:0', 'cyan:50,cyan:50', 'lime:50,cyan:50', 'Cyan:50,Yellow:50', 'cyan:-5,yellow:50', 'cyan:20.5,yellow:79.5', '20,10,10,60', '0,34,33,33']) {
      expect(parseQuery({ pack: 'bold', mix: value }).mix, value).toEqual(defaultMix(bold))
    }
    expect(parseQuery({ pack: 'elemental', mix: 'meta-blue:25,cyan:75' }).mix).toEqual(defaultMix(elemental))
  })

  it('reads a history entry with a mix with the mix it had', () => {
    const row = 'mood=rush&look=split&pack=bold&mix=cyan:34,yellow:33,orange-red:33&seed=9&format=1x1'
    expect(parseQuery(new URLSearchParams(row)).mix.shares[0]).toBe(0)
    expect(toQuery(parseQuery(new URLSearchParams(row)))).toBe(row)
  })
})

describe('the look in the URL', () => {
  it("is the mood's merged look at every seed, and the picture draws it", () => {
    expect(MOOD_LOOKS).toEqual({ sunset: 'sunset.merged', contour: 'contour.merged', rush: 'rush.split' })
    for (const mood of MOOD_IDS) {
      for (const seed of [SEED_MIN, 2, 3, 4, 5, 6, 7, 57, SEED_MAX]) {
        const state = parseQuery({ mood, seed: String(seed) })
        expect(state.look, `${mood} seed ${seed}`).toBe(MOOD_LOOKS[mood])
        expect(sceneLook(state), `${mood} seed ${seed}`).toBe(MOOD_LOOKS[mood])
      }
    }
    expect(toQuery(parseQuery({ mood: 'sunset', seed: '7' }))).toBe('mood=sunset&look=merged&pack=bold&seed=3&format=16x9')
    expect(toQuery(parseQuery({ mood: 'contour', seed: '7' }))).toBe('mood=contour&look=merged&pack=bold&seed=7&format=16x9')
  })

  it("opens old links and history rows that name an old look on the mood's merged look", () => {
    for (const look of ['bands', 'ramp', 'blooms', 'sunset.bands', 'rim', 'merged', 'split', 'nonsense']) {
      expect(parseQuery({ mood: 'sunset', look, seed: '7' }).look, look).toBe('sunset.merged')
    }
    for (const look of ['halo', 'rim', 'beam', 'streaks', 'contour.beam', 'bands', 'merged']) {
      expect(parseQuery({ mood: 'contour', look, seed: '7' }).look, look).toBe('contour.merged')
    }
    const row = 'mood=contour&look=halo&pack=elemental&from=0.3,0.7&to=0.7,0.3&seed=12&format=9x16&filter=grain&strength=0.4'
    expect(toQuery(parseQuery(new URLSearchParams(row)))).toBe(row.replace('look=halo', 'look=merged'))
    expect(toQuery(parseQuery(new URLSearchParams('mood=sunset&look=sunset.bands&pack=bold&seed=3&format=16x9')))).toBe(
      'mood=sunset&look=merged&pack=bold&seed=3&format=16x9',
    )
  })
})

describe('seed', () => {
  it('runs from 1 to 100', () => {
    expect([SEED_MIN, SEED_MAX]).toEqual([1, 100])
  })

  it('opens an old link with a seed above 100 at ((seed - 1) mod 100) + 1 for Contour and Rush', () => {
    expect(parseQuery({ mood: 'contour', seed: '7976' }).seed).toBe(76)
    expect(toQuery(parseQuery({ mood: 'contour', seed: '7976' }))).toContain('seed=76&')
    const cases: [string, number][] = [
      ['100', 100],
      ['101', 1],
      ['200', 100],
      ['201', 1],
      ['4321', 21],
      ['9999', 99],
      ['150.6', 51],
    ]
    for (const [seed, expected] of cases) expect(parseQuery({ mood: 'contour', seed }).seed, seed).toBe(expected)
  })

  it('keeps 100 old seeds in a row apart', () => {
    const seeds = Array.from({ length: 100 }, (_, i) => readSeed(7901 + i, 1))
    expect(new Set(seeds).size).toBe(100)
    expect(Math.min(...seeds)).toBe(1)
    expect(Math.max(...seeds)).toBe(100)
  })

  it('keeps seeds from 1 to 100 as they are for Contour and Rush and falls back for anything else', () => {
    for (const mood of ['contour', 'rush'] as const) {
      for (let seed = 1; seed <= 100; seed++) expect(parseQuery({ mood, seed: String(seed) }).seed).toBe(seed)
      for (const seed of ['0', '-3', '0.4']) expect(parseQuery({ mood, seed }).seed, seed).toBe(1)
      for (const seed of ['', 'abc', 'NaN', 'Infinity']) expect(parseQuery({ mood, seed }).seed, seed).toBe(DEFAULT_STATE.seed)
    }
    expect(readSeed(undefined, 7)).toBe(7)
  })

  it('shuffles to a different seed from 1 to 100, and any other seed can come up', () => {
    const draws = [0, 1e-12, 0.25, 0.5, 0.75, 0.999999999999, ...Array.from({ length: 99 }, (_, i) => (i + 0.5) / 99)]
    for (let current = SEED_MIN; current <= SEED_MAX; current++) {
      const picks = draws.map((r) => randomSeed(current, () => r))
      for (const pick of picks) {
        expect(Number.isInteger(pick), `${current}: ${pick}`).toBe(true)
        expect(pick, `${current}`).toBeGreaterThanOrEqual(SEED_MIN)
        expect(pick, `${current}`).toBeLessThanOrEqual(SEED_MAX)
        expect(pick, `${current}`).not.toBe(current)
      }
      expect(new Set(picks).size, `${current}`).toBe(SEED_MAX - SEED_MIN)
    }
    for (let i = 0; i < 2000; i++) {
      const current = SEED_MIN + (i % 100)
      const pick = randomSeed(current)
      expect(pick >= SEED_MIN && pick <= SEED_MAX && pick !== current && Number.isInteger(pick), `${current}: ${pick}`).toBe(true)
    }
  })
})

describe('dragged line in the URL', () => {
  const dragged: ToolState = {
    mood: 'contour',
    look: 'contour.merged',
    pack: 'elemental',
    seed: 77,
    format: '9:16',
    mix: defaultMix(elemental),
    drag: { from: [0.312, 0.681], to: [0.75, 0.2] },
    filter: 'none',
    strength: 0.5,
    asymmetrical: true,
    light: false,
  }

  it('round-trips a line for draggable moods, written after the pack with its commas as they are', () => {
    const query = toQuery(dragged)
    expect(query).toBe('mood=contour&look=merged&pack=elemental&from=0.312,0.681&to=0.75,0.2&seed=77&format=9x16')
    expect(parseQuery(new URLSearchParams(query))).toEqual(dragged)
    expect(parseQuery({ ...Object.fromEntries(new URLSearchParams(query)) })).toEqual(dragged)
    expect(parseQuery(new URLSearchParams(toQuery({ ...dragged, filter: 'grain', strength: 0.4 })))).toEqual({ ...dragged, filter: 'grain', strength: 0.4 })
  })

  it('keeps line ends past the frame edges within the drag reach for Contour and Rush', () => {
    const state = { ...dragged, drag: { from: [-0.5, 1.5], to: [1.5, -0.5] } } as const
    expect(parseQuery(new URLSearchParams(toQuery(state)))).toEqual(state)
    expect(parseQuery({ mood: 'contour', from: '-3,9', to: '0.5,0.5' }).drag).toEqual({ from: [-0.5, 1.5], to: [0.5, 0.5] })
    expect(parseQuery({ mood: 'rush', from: '0.12345,0.98765', to: '0.5,0.5' }).drag).toEqual({ from: [0.123, 0.988], to: [0.5, 0.5] })
  })

  it('reads old links without a line as before and writes them without the removed controls', () => {
    const old = 'mood=contour&look=beam&pack=atmospheric&intensity=0.8&softness=0.25&light=0.1&seed=43&format=4x5'
    const state = parseQuery(new URLSearchParams(old))
    expect(state).not.toHaveProperty('drag')
    expect(toQuery(state)).toBe('mood=contour&look=merged&pack=atmospheric&seed=43&format=4x5')
    expect(parseQuery(new URLSearchParams(`${old}&point=0.3,0.6`))).toEqual(state)
  })

  it('ignores lines it cannot read, a missing end, and lines too short to have a direction', () => {
    for (const value of ['', 'abc', '0.5', '0.5,', ',0.5', '0.5,0.5,0.5', 'NaN,1', '0.5;0.5', 'Infinity,0']) {
      expect(parsePoint(value), value).toBeUndefined()
      expect(parseQuery({ mood: 'contour', from: value, to: '0.5,0.5' }).drag, value).toBeUndefined()
      expect(parseQuery({ mood: 'contour', from: '0.2,0.2', to: value }).drag, value).toBeUndefined()
    }
    expect(parsePoint(undefined)).toBeUndefined()
    expect(parseDrag('0.2,0.2', undefined)).toBeUndefined()
    expect(parseDrag('0.2,0.2', '0.2005,0.2')).toBeUndefined()
    expect(parseDrag('0.2,0.2', '0.21,0.2')).toEqual({ from: [0.2, 0.2], to: [0.21, 0.2] })
  })
})

describe('Sunrise locked crops', () => {
  it('disables drag only for Sunrise while Contour and Rush stay draggable', () => {
    expect(SUNRISE_CROP_COUNT).toBe(4)
    expect(allowsMoodDrag('sunset')).toBe(false)
    expect(allowsMoodDrag('contour')).toBe(true)
    expect(allowsMoodDrag('rush')).toBe(true)
  })

  it('wraps any seed onto 1..4 for Sunrise while keeping 1..100 for Contour and Rush', () => {
    for (const [input, expected] of [
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
      [5, 1],
      [7, 3],
      [17, 1],
      [76, 4],
      [7976, 4],
      [0, 1],
    ] as const) {
      expect(seedForMood('sunset', input), `sunset ${input}`).toBe(expected)
    }
    expect(seedForMood('contour', 17)).toBe(17)
    expect(seedForMood('rush', 76)).toBe(76)
  })

  it('ignores from/to and wraps seeds > 4 onto 1..4 in parseQuery and toQuery for Sunrise', () => {
    const parsed = parseQuery(new URLSearchParams('mood=sunset&pack=bold&seed=17&from=0.1,0.9&to=0.9,0.1'))
    expect(parsed.seed).toBe(1)
    expect(parsed.drag).toBeUndefined()
    expect(toQuery(parsed)).toBe('mood=sunset&look=merged&pack=bold&seed=1&format=16x9')

    const dirty: ToolState = {
      ...DEFAULT_STATE,
      mood: 'sunset',
      seed: 17,
      drag: { from: [0.1, 0.9], to: [0.9, 0.1] },
    }
    expect(toQuery(dirty)).toBe('mood=sunset&look=merged&pack=bold&seed=1&format=16x9')
  })
})

describe('the old switches sunrise=merged and contour=merged', () => {
  it('open on the merged look, as every link does now, and the link drops them', () => {
    const sunrise = parseQuery(new URLSearchParams('mood=sunset&look=bands&pack=bold&sunrise=merged&seed=3&format=16x9'))
    expect(sunrise).toEqual(parseQuery(new URLSearchParams('mood=sunset&pack=bold&seed=3&format=16x9')))
    expect(sunrise).not.toHaveProperty('sunrise')
    expect(sceneLook(sunrise)).toBe('sunset.merged')
    expect(toQuery(sunrise)).toBe('mood=sunset&look=merged&pack=bold&seed=3&format=16x9')
    const contour = parseQuery(new URLSearchParams('mood=contour&look=rim&pack=bold&contour=merged&seed=7&format=16x9'))
    expect(contour).not.toHaveProperty('contour')
    expect(sceneLook(contour)).toBe('contour.merged')
    expect(toQuery(contour)).toBe('mood=contour&look=merged&pack=bold&seed=7&format=16x9')
  })

  it("keep the link's mood, and any other value changes nothing", () => {
    expect(parseQuery(new URLSearchParams('mood=contour&sunrise=merged&seed=3')).look).toBe('contour.merged')
    expect(parseQuery(new URLSearchParams('mood=sunset&contour=merged&seed=3')).look).toBe('sunset.merged')
    const query = { mood: 'contour', pack: 'elemental', seed: '5', format: '9x16' }
    for (const value of ['1', 'Merged', 'bands', '']) {
      expect(parseQuery({ ...query, sunrise: value }), value).toEqual(parseQuery(query))
      expect(parseQuery({ ...query, contour: value }), value).toEqual(parseQuery(query))
    }
  })
})

describe('Rush, the third mood', () => {
  it('draws rush.split at every seed, and the link says mood=rush', () => {
    const rush = parseQuery(new URLSearchParams('mood=rush&pack=elemental&seed=5&format=9x16'))
    expect(rush.mood).toBe('rush')
    expect(rush.look).toBe('rush.split')
    expect(sceneLook(rush)).toBe('rush.split')
    expect(toQuery(rush)).toBe('mood=rush&look=split&pack=elemental&seed=5&format=9x16')
    expect(parseQuery(new URLSearchParams(toQuery(rush)))).toEqual(rush)
    for (const seed of [SEED_MIN, 2, 3, 4, 57, SEED_MAX]) expect(parseQuery({ mood: 'rush', seed: String(seed) }).look, `seed ${seed}`).toBe('rush.split')
  })

  it('opens old links with rush=split in Rush, whatever their mood, and leaves the switch out of the link', () => {
    const old = parseQuery(new URLSearchParams('mood=contour&look=rim&pack=elemental&rush=split&seed=5&format=9x16'))
    expect(old).toEqual(parseQuery(new URLSearchParams('mood=rush&pack=elemental&seed=5&format=9x16')))
    expect(old).not.toHaveProperty('rush')
    expect(toQuery(old)).toBe('mood=rush&look=split&pack=elemental&seed=5&format=9x16')
    expect(parseQuery({ rush: 'split' }).mood).toBe('rush')
  })

  it("ignores other rush values, and look=split in another mood opens that mood's own look", () => {
    const query = { mood: 'contour', pack: 'elemental', seed: '5', format: '9x16' }
    const plain = parseQuery(query)
    for (const value of ['1', 'Split', 'merged', '']) expect(parseQuery({ ...query, rush: value }), value).toEqual(plain)
    expect(parseQuery(new URLSearchParams('mood=contour&look=split&pack=elemental&seed=5&format=9x16'))).toEqual(plain)
    expect(parseQuery(new URLSearchParams('mood=rush&look=rim&pack=elemental&seed=5&format=9x16')).look).toBe('rush.split')
  })
})

describe('light mode in the URL', () => {
  const primary = getPack('primary')

  it('is off by default and in every link without mode=light', () => {
    expect(DEFAULT_STATE.light).toBe(false)
    expect(parseQuery({ pack: 'primary' }).light).toBe(false)
    expect(toQuery(parseQuery({ pack: 'primary' }))).not.toContain('mode=')
  })

  it('reads mode=light in Primary and Atmospheric, with White or Ice at 0% and the others in ratio, and writes it after the pack', () => {
    const state = parseQuery(new URLSearchParams('mood=contour&look=merged&pack=primary&mode=light&seed=3&format=9x16'))
    expect(state.light).toBe(true)
    expect(mixPercents(primary, state.mix)).toEqual([65, 0, 35])
    expect(toQuery(state)).toBe('mood=contour&look=merged&pack=primary&mode=light&mix=meta-blue:65,near-black:35&seed=3&format=9x16')
    expect(parseQuery(new URLSearchParams(toQuery(state)))).toEqual(state)
    const ice = parseQuery({ pack: 'atmospheric', mode: 'light' })
    expect(ice.light).toBe(true)
    expect(mixPercents(atmospheric, ice.mix)).toEqual([70, 0, 10, 10, 10])
  })

  it('takes White or Ice out of a light link’s mix that has it', () => {
    const state = parseQuery({ pack: 'primary', mode: 'light', mix: 'white:20,meta-blue:60,near-black:20' })
    expect(mixPercents(primary, state.mix)).toEqual([75, 0, 25])
    expect(customMix(state)).toBe('meta-blue:75,near-black:25')
  })

  it('is ignored and dropped from the link in Bold and Elemental', () => {
    for (const pack of ['bold', 'elemental']) {
      const state = parseQuery({ pack, mode: 'light' })
      expect(state.light, pack).toBe(false)
      expect(state.mix, pack).toEqual(defaultMix(getPack(pack as 'bold' | 'elemental')))
      expect(toQuery({ ...state, light: true }), pack).not.toContain('mode=')
    }
  })

  it('ignores other mode values', () => {
    for (const mode of ['dark', 'on', '1', 'Light']) expect(parseQuery({ pack: 'primary', mode }).light, mode).toBe(false)
  })
})
