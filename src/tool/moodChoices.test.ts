import { describe, expect, it } from 'vitest'
import { clampDrag } from './controls'
import { CHOICE_TITLES, MOOD_CHOICES, shownChoice } from './moodChoices'
import { DEFAULT_STATE, MOOD_LOOKS, parseQuery, SEED_MAX, SEED_MIN, toQuery } from './state'

const contour = MOOD_CHOICES.contour ?? []
const sunset = MOOD_CHOICES.sunset ?? []

describe('the options under the Mood tiles', () => {
  it('are three for Contour under Shape and three for Sunrise under Position, and none for Rush', () => {
    expect(contour).toHaveLength(3)
    expect(sunset).toHaveLength(3)
    expect(MOOD_CHOICES.rush).toBeUndefined()
    expect(CHOICE_TITLES).toEqual({ contour: 'Shape', sunset: 'Position' })
  })

  it('each have their own name and picture, a seed the panel can set and a line a link keeps as it is', () => {
    for (const choices of [contour, sunset]) {
      expect(new Set(choices.map((choice) => choice.name)).size).toBe(choices.length)
      expect(new Set(choices.map((choice) => `${choice.seed} ${JSON.stringify(choice.drag)}`)).size).toBe(choices.length)
      for (const { name, seed, drag } of choices) {
        expect(Number.isInteger(seed) && seed >= SEED_MIN && seed <= SEED_MAX, name).toBe(true)
        if (drag) expect(clampDrag(drag), name).toEqual(drag)
      }
    }
  })

  it("leave Contour's light at each seed's own place, so picking one clears a dragged line", () => {
    expect(contour.map((choice) => choice.drag)).toEqual([undefined, undefined, undefined])
  })

  it('ring the option whose seed and line the picture has, and none after Shuffle, a drag or a reset light', () => {
    const lineless = sunset.find((choice) => !choice.drag)!
    const lined = sunset.find((choice) => choice.drag)!
    const otherSeed = [...Array(SEED_MAX).keys()].map((i) => i + 1).find((seed) => sunset.every((choice) => choice.seed !== seed))!
    expect(shownChoice('sunset', lineless.seed, undefined)).toBe(lineless)
    expect(shownChoice('sunset', lined.seed, lined.drag)).toBe(lined)
    expect(shownChoice('sunset', lined.seed, { from: [...lined.drag!.from], to: [...lined.drag!.to] })).toBe(lined)
    expect(shownChoice('sunset', otherSeed, lined.drag)).toBeNull()
    expect(shownChoice('sunset', lineless.seed, { from: [0.4, 0.9], to: [0.6, 0.1] })).toBeNull()
    expect(shownChoice('sunset', lined.seed, { from: lined.drag!.from, to: [lined.drag!.to[0] + 0.01, lined.drag!.to[1]] })).toBeNull()
    expect(shownChoice('sunset', lined.seed, undefined)).toBeNull()
    expect(shownChoice('contour', contour[0].seed, undefined)).toBe(contour[0])
    expect(shownChoice('contour', contour[0].seed, { from: [0.5, 0.5], to: [0.9, 0.5] })).toBeNull()
    expect(shownChoice('rush', lineless.seed, undefined)).toBeNull()
  })

  it('open from a link with the same option ringed, as the seed and line in the link carry it', () => {
    for (const mood of ['contour', 'sunset'] as const) {
      for (const choice of MOOD_CHOICES[mood] ?? []) {
        const query = toQuery({ ...DEFAULT_STATE, mood, look: MOOD_LOOKS[mood], seed: choice.seed, ...(choice.drag ? { drag: choice.drag } : {}) })
        const opened = parseQuery(new URLSearchParams(query))
        expect(shownChoice(opened.mood, opened.seed, opened.drag), query).toBe(choice)
      }
    }
  })
})
