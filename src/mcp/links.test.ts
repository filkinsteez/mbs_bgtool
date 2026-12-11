import { describe, expect, it } from 'vitest'
import { getPack } from '@/light'
import { mixForPack, mixPercents } from '@/light/color/mix'
import { MOOD_OPTIONS } from '@/tool/dialConfig'
import { parseQuery, toQuery } from '@/tool/state'
import {
  DEFAULT_APP_ORIGIN,
  diffStates,
  LinkRequestError,
  makeLink,
  MOOD_BY_NAME,
  readShareUrl,
  resolveVariants,
} from './links'

const bold = getPack('bold')
const primary = getPack('primary')
const elemental = getPack('elemental')
const ORIGINS = [DEFAULT_APP_ORIGIN, 'http://localhost:3000']

describe('MCP links, origin checks, variants, and diffs', () => {
  it('name the moods as the panel does, translating Sunrise to sunset internally', () => {
    expect(Object.entries(MOOD_BY_NAME).map(([name, mood]) => [mood, name])).toEqual(
      MOOD_OPTIONS.map(({ value, label }) => [value, label.toLowerCase()]),
    )
    const { query, settings } = makeLink({ mood: 'Sunrise', pack: 'Bold', seed: 7 })
    expect(query).toContain('mood=sunset')
    expect(settings.mood).toBe('Sunrise')
  })

  it('parse Share URLs locally from allowed origins and reject third-party origins or wrong paths', () => {
    const prod = readShareUrl(`${DEFAULT_APP_ORIGIN}/?mood=contour&pack=atmospheric&seed=8&format=9x16`, ORIGINS)
    expect(prod.mood).toBe('contour')
    expect(prod.pack).toBe('atmospheric')
    expect(prod.format).toBe('9:16')

    const rel = readShareUrl('?mood=rush&pack=primary&seed=12', ORIGINS)
    expect(rel.mood).toBe('rush')

    expect(() => readShareUrl('https://evil.example.com/?mood=contour&pack=bold&seed=8', ORIGINS)).toThrow(/origin "https:\/\/evil\.example\.com" is not allowed/)
    expect(() => readShareUrl(`${DEFAULT_APP_ORIGIN}/api/mcp?mood=contour`, ORIGINS)).toThrow(/not the editor page/)
    expect(() => readShareUrl('not a share url', ORIGINS)).toThrow(LinkRequestError)
  })

  it('open on defaults with a random seed when no link is given, wrapping Sunrise onto 1..4', () => {
    const { query, notes } = makeLink({}, () => 0.5)
    expect(query).toBe('mood=sunset&look=merged&pack=bold&seed=3&format=16x9')
    expect(notes).toEqual([])
    expect(makeLink({}, () => 0).state.seed).toBe(1)
    expect(makeLink({}, () => 0.999999).state.seed).toBe(4)
    expect(makeLink({ mood: 'Contour' }, () => 0.5).state.seed).toBe(51)
    expect(makeLink({ mood: 'Contour' }, () => 0.999999).state.seed).toBe(100)
  })

  it('round-trip a full Share link with designer names and exact query format', () => {
    const { state, query, notes } = makeLink({
      mood: 'Contour',
      option: 'Horizon',
      pack: 'Elemental',
      mix: { Plum: 50, 'Meta Blue': 20, Tan: 10, Lime: 10, Forest: 10 },
      filter: 'Grain',
      strength: 0.4,
    })
    expect(query).toBe('mood=contour&look=merged&pack=elemental&mix=tan:10,forest:10,lime:10,meta-blue:20,plum:50&seed=8&format=16x9&filter=grain&strength=0.4')
    expect(toQuery(state)).toBe(query)
    expect(parseQuery(new URLSearchParams(query))).toEqual(state)
    expect(notes).toEqual([])
  })

  it('keep an existing Share link intact when no changes are requested', () => {
    for (const link of [
      `${DEFAULT_APP_ORIGIN}/?mood=rush&look=split&pack=primary&mix=white:75,meta-blue:15,near-black:10&seed=4&format=9x16`,
      '?mood=contour&look=merged&pack=bold&from=0,1&to=1,0&seed=4&format=custom&size=1200x628&filter=pixel&strength=0.3&asymmetrical=off',
      '?mood=sunset&look=merged&pack=bold&seed=4&format=custom&size=1200x628&filter=pixel&strength=0.3&asymmetrical=off',
      'mood=contour&look=merged&pack=atmospheric&mode=light&mix=meta-blue:70,steel:10,slate:10,near-black:10&seed=12&format=iphone-16',
    ]) {
      const { query, notes } = makeLink({ link }, Math.random, ORIGINS)
      expect(query).toBe(toQuery(readShareUrl(link, ORIGINS)))
      expect(query).toBe(link.slice(link.indexOf('?') + 1))
      expect(notes).toEqual([])
    }
    const legacySunrise = makeLink({ link: '?mood=sunset&pack=bold&seed=17&from=0.1,0.9&to=0.9,0.1' }, Math.random, ORIGINS)
    expect(legacySunrise.state.seed).toBe(1)
    expect(legacySunrise.state.drag).toBeUndefined()
    expect(legacySunrise.query).toBe('mood=sunset&look=merged&pack=bold&seed=1&format=16x9')
  })

  it('apply explicit variants to one shared starting state and preserve untouched fields', () => {
    const sourceUrl = `${DEFAULT_APP_ORIGIN}/?mood=contour&look=merged&pack=elemental&mix=tan:10,lime:10,forest:10,meta-blue:40,plum:30&seed=19&format=16x9&filter=grain&strength=0.6`
    const batch = resolveVariants(
      {
        sourceUrl,
        variants: [
          { line: { from: [0.85, 0.9], to: [0.15, 0.1] } },
          { line: { from: [0.5, 0.92], to: [0.5, 0.08] } },
          { line: { from: [0.92, 0.5], to: [0.08, 0.5] } },
        ],
      },
      ORIGINS,
    )
    expect(batch.variants.map((v) => v.label)).toEqual(['A', 'B', 'C'])
    for (const variant of batch.variants) {
      expect(variant.settings.seed).toBe(19)
      expect(variant.settings.pack).toBe('Elemental')
      expect(variant.settings.filter).toBe('Grain')
      expect(variant.settings.strength).toBe(0.6)
      expect(variant.settings.mix).toEqual({ Tan: 10, Lime: 10, Forest: 10, 'Meta Blue': 40, Plum: 30 })
      expect(variant.changedSettings.map((c) => c.field)).toEqual(['line'])
    }
    expect(() => makeLink({ mood: 'Sunrise', line: { from: [0.1, 0.9], to: [0.9, 0.1] } })).toThrow(/Sunrise is locked to its 4 fixed crops/)
    expect(() => resolveVariants({ changes: { mood: 'Sunrise' }, vary: 'placement' }, ORIGINS)).toThrow(/Sunrise is locked to its 4 fixed crops/)
    const sunriseOptions = resolveVariants({ changes: { mood: 'Sunrise' }, vary: 'option', count: 4 }, ORIGINS)
    expect(sunriseOptions.variants.map((v) => v.settings.seed)).toEqual([1, 2, 3, 4])
  })

  it('generate three placement variations while holding palette, mood, seed, filter, and dimensions fixed', () => {
    const sourceUrl = `${DEFAULT_APP_ORIGIN}/?mood=contour&look=merged&pack=atmospheric&seed=14&format=16x9&filter=grain&strength=0.55`
    const batch = resolveVariants({ sourceUrl, vary: 'placement', count: 3 }, ORIGINS)
    expect(batch.variants).toHaveLength(3)
    const lines = new Set(batch.variants.map((v) => JSON.stringify(v.settings.line)))
    expect(lines.size).toBe(3)
    for (const variant of batch.variants) {
      expect(variant.settings.seed).toBe(14)
      expect(variant.settings.pack).toBe('Atmospheric')
      expect(variant.settings.mood).toBe('Contour')
      expect(variant.settings.filter).toBe('Grain')
      expect(variant.settings.strength).toBe(0.55)
      expect(variant.settings.dimensions).toEqual({ width: 3840, height: 2160 })
    }
  })

  it('preserve seed, mix, placement, and dimensions when a revision only reduces grain', () => {
    const sourceUrl = `${DEFAULT_APP_ORIGIN}/?mood=contour&look=merged&pack=atmospheric&mix=meta-blue:50,steel:20,slate:20,near-black:10&from=0.82,0.55&to=0.22,0.35&seed=14&format=16x9&filter=grain&strength=0.6`
    const batch = resolveVariants({ sourceUrl, changes: { strength: 0.2 } }, ORIGINS)
    expect(batch.variants).toHaveLength(1)
    const revised = batch.variants[0]
    expect(revised.changedSettings).toEqual([{ field: 'strength', before: 0.6, after: 0.2 }])
    expect(revised.settings.seed).toBe(14)
    expect(revised.settings.line).toEqual({ from: [0.82, 0.55], to: [0.22, 0.35] })
    expect(revised.settings.mix).toEqual({ 'Meta Blue': 50, Steel: 20, Slate: 20, 'Near-black': 10 })
    expect(revised.settings.dimensions).toEqual({ width: 3840, height: 2160 })
    expect(diffStates(batch.sourceState!, revised.state)).toEqual([{ field: 'strength', before: 0.6, after: 0.2 }])
  })

  it('scale and round mixes to 5% steps and cap any single color at 90%', () => {
    const scaled = makeLink({ mix: { 'Meta Blue': 1, Cyan: 1, Yellow: 1 }, seed: 2 })
    expect(mixPercents(bold, scaled.state.mix)).toEqual([35, 35, 30, 0])
    expect(scaled.notes).toEqual([
      'The mix added up to 3%, so it was scaled to 100%.',
      'The mix was rounded to 5% steps, as the color sliders set it.',
    ])

    const capped = makeLink({ mix: { 'Meta Blue': 95, Cyan: 5 }, seed: 2 })
    expect(mixPercents(bold, capped.state.mix)).toEqual([90, 10, 0, 0])
    expect(capped.notes).toEqual(['Meta Blue was lowered to 90%, the most one color can have.'])
  })

  it('reject unsupported packs, colors, and mood/filter-specific controls with actionable alternatives', () => {
    expect(() => makeLink({ pack: 'neon' })).toThrow('Unknown color pack "neon". Valid packs are Primary, Atmospheric, Elemental and Bold.')
    expect(() => makeLink({ mood: 'aurora' })).toThrow('Unknown mood "aurora". Valid moods are Sunrise, Contour and Rush.')
    expect(() => makeLink({ mix: { Plum: 50, Cyan: 50 } })).toThrow('Bold has no color named "Plum". Valid colors in Bold are Meta Blue, Cyan, Yellow and Orange-red.')
    expect(() => makeLink({ mix: { 'Meta Blue': 100 } })).toThrow('The mix needs at least 2 colors above 0%: one color can have at most 90% of the picture.')
    expect(() => makeLink({ mood: 'Rush', option: 'Horizon' })).toThrow(/Rush has no shape or position options.*Sunrise.*Contour/)
    expect(() => makeLink({ mood: 'Contour', option: 'Corner' })).toThrow('Contour has no option named "Corner". Valid Contour options are Bend, Horizon and Wash.')
    expect(() => makeLink({ pack: 'Bold', lightMode: true })).toThrow('Bold does not support Light mode. Use Primary (White ground) or Atmospheric (Ice ground) for Light mode, or set lightMode to false.')
    expect(() => makeLink({ filter: 'Grain', asymmetrical: false })).toThrow('Asymmetrical only applies to the "Pixel" filter.')
    expect(() => makeLink({ filter: 'None', strength: 0.3 })).toThrow('Strength only applies when filter is "Grain" or "Pixel".')
    expect(() => resolveVariants({ changes: { mood: 'Rush' }, vary: 'option' }, ORIGINS)).toThrow(/Rush has no shape or position options/)
  })

  it("keep Meta Blue's share on pack change and handle light mode ground color cleanly", () => {
    const link = '?mood=sunset&look=merged&pack=bold&mix=meta-blue:70,cyan:10,yellow:10,orange-red:10&seed=3&format=16x9'
    const switched = makeLink({ link, pack: 'Elemental' }, Math.random, ORIGINS)
    expect(switched.state.mix).toEqual(mixForPack(bold, readShareUrl(link, ORIGINS).mix, elemental))
    expect(mixPercents(elemental, switched.state.mix)[0]).toBe(70)

    const light = makeLink({ pack: 'Primary', lightMode: true, mix: { White: 50, 'Meta Blue': 25, 'Near-black': 25 }, seed: 5 })
    expect(light.query).toContain('mode=light')
    expect(mixPercents(primary, light.state.mix)).toEqual([50, 0, 50])
    expect(light.notes).toEqual(['In light mode White is the ground and counts as no color, so it is at 0% and the other colors keep their ratio.'])

    const restored = makeLink({ link: '?mood=sunset&look=merged&pack=primary&mode=light&mix=meta-blue:65,near-black:35&seed=5&format=16x9', lightMode: false }, Math.random, ORIGINS)
    expect(restored.state.light).toBe(false)
    expect(mixPercents(primary, restored.state.mix)[1]).toBe(25)
  })

  it('support Figma device names, aspect ratios, and custom sizes within limits', () => {
    expect(makeLink({ seed: 2, format: 'iPhone 16' }).query).toContain('format=iphone-16')
    expect(makeLink({ seed: 2, format: '9:16' }).settings.dimensions).toEqual({ width: 2160, height: 3840 })
    const wide = makeLink({ seed: 2, size: { width: 5000, height: 500 } })
    expect(wide.state.size).toEqual({ width: 3840, height: 960 })
    expect(wide.notes[0]).toContain('3840 × 960 px')
    expect(() => makeLink({ seed: 2, format: '16:9', size: { width: 1200, height: 628 } })).toThrow(LinkRequestError)
    expect(() => makeLink({ seed: 2, format: 'custom' })).toThrow(LinkRequestError)
  })
})
