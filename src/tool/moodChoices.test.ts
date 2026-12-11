import { describe, expect, it } from 'vitest'
import { clampDrag } from './controls'
import { CHOICE_TITLES, MOOD_CHOICES, shownChoice } from './moodChoices'
import { DEFAULT_STATE, MOOD_LOOKS, parseQuery, SEED_MAX, SEED_MIN, toQuery } from './state'

const contour = MOOD_CHOICES.contour ?? []
const sunset = MOOD_CHOICES.sunset ?? []

describe('the options under the Mood tiles', () => {
  it('are three for Contour under Shape and four for Sunrise under Position, and none for Rush', () => {
    expect(contour).toHaveLength(3)
    expect(sunset).toHaveLength(4)
    expect(sunset.map((choice) => choice.name)).toEqual(['Arch', 'Cross', 'Outer', 'Inner'])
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

  it("leave Contour's and Sunrise's light at each seed's own crop, so picking one clears a dragged line", () => {
    expect(contour.map((choice) => choice.drag)).toEqual([undefined, undefined, undefined])
    expect(sunset.map((choice) => choice.drag)).toEqual([undefined, undefined, undefined, undefined])
  })

  it('always rings one of the 4 locked crops on Sunrise, and rings none on Contour after Shuffle or a drag', () => {
    const first = sunset[0]
    const otherContourSeed = [...Array(SEED_MAX).keys()].map((i) => i + 1).find((seed) => contour.every((choice) => choice.seed !== seed))!
    expect(shownChoice('sunset', first.seed, undefined)).toBe(first)
    expect(shownChoice('sunset', sunset[3].seed, undefined)).toBe(sunset[3])
    expect(shownChoice('sunset', 17, undefined)).toBe(first)
    expect(shownChoice('sunset', first.seed, { from: [0.4, 0.9], to: [0.6, 0.1] })).toBe(first)
    expect(shownChoice('contour', contour[0].seed, undefined)).toBe(contour[0])
    expect(shownChoice('contour', otherContourSeed, undefined)).toBeNull()
    expect(shownChoice('contour', contour[0].seed, { from: [0.5, 0.5], to: [0.9, 0.5] })).toBeNull()
    expect(shownChoice('rush', first.seed, undefined)).toBeNull()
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
