import { describe, expect, it } from 'vitest'
import { getPack } from '@/light'
import { mixForPack, mixPercents } from '@/light/color/mix'
import { MOOD_OPTIONS } from '@/tool/dialConfig'
import { parseQuery, toQuery } from '@/tool/state'
import { LinkRequestError, makeLink, MOOD_BY_NAME, readLink } from './links'

const bold = getPack('bold')
const primary = getPack('primary')
const elemental = getPack('elemental')

describe('MCP links', () => {
  it('name the moods as the panel does, in lower case', () => {
    expect(Object.entries(MOOD_BY_NAME).map(([name, mood]) => [mood, name])).toEqual(MOOD_OPTIONS.map(({ value, label }) => [value, label.toLowerCase()]))
  })

  it("open on a plain link's defaults with a random seed, like Shuffle", () => {
    const { query, notes } = makeLink({}, () => 0.5)
    expect(query).toBe('mood=sunset&look=merged&pack=bold&seed=51&format=16x9')
    expect(notes).toEqual([])
    expect(makeLink({}, () => 0).state.seed).toBe(1)
    expect(makeLink({}, () => 0.999999).state.seed).toBe(100)
  })

  it('are written as Share writes them, and open with the state they return', () => {
    const { state, query, notes } = makeLink({
      mood: 'contour',
      option: 'Horizon',
      pack: 'elemental',
      mix: { Plum: 50, 'Meta Blue': 20, Tan: 10, Lime: 10, Forest: 10 },
      filter: 'grain',
      strength: 0.4,
    })
    expect(query).toBe('mood=contour&look=merged&pack=elemental&mix=tan:10,lime:10,forest:10,meta-blue:20,plum:50&seed=8&format=16x9&filter=grain&strength=0.4')
    expect(toQuery(state)).toBe(query)
    expect(parseQuery(new URLSearchParams(query))).toEqual(state)
    expect(notes).toEqual([])
  })

  it('keep a link they start from as it is', () => {
    for (const link of [
      'https://example.com/?mood=rush&look=split&pack=primary&mix=white:75,meta-blue:15,near-black:10&seed=4&format=9x16',
      '?mood=sunset&look=merged&pack=bold&from=0,1&to=1,0&seed=4&format=custom&size=1200x628&filter=pixel&strength=0.3&asymmetrical=off',
      'mood=contour&look=merged&pack=atmospheric&mode=light&mix=meta-blue:70,steel:10,slate:10,near-black:10&seed=12&format=iphone-16',
    ]) {
      const { query, notes } = makeLink({ link })
      expect(query).toBe(toQuery(readLink(link)))
      expect(query).toBe(link.slice(link.indexOf('?') + 1))
      expect(notes).toEqual([])
    }
  })

  it('change only the settings the request names', () => {
    const link = 'https://example.com/?mood=sunset&look=merged&pack=bold&mix=meta-blue:70,cyan:30&from=0.2,0.8&to=0.8,0.2&seed=33&format=1x1'
    expect(makeLink({ link, filter: 'grain' }).state).toEqual({ ...readLink(link), filter: 'grain' })
  })

  it('take color names in any case, with spaces or hyphens', () => {
    expect(makeLink({ mix: { 'meta blue': 60, 'ORANGE-RED': 40 }, seed: 2 }).query).toContain('mix=meta-blue:60,orange-red:40')
  })

  it('scale a mix to 100 and round it to 5% steps, and say so', () => {
    const { state, notes } = makeLink({ mix: { 'Meta Blue': 1, Cyan: 1, Yellow: 1 }, seed: 2 })
    expect(mixPercents(bold, state.mix)).toEqual([35, 35, 30, 0])
    expect(notes).toEqual(['The mix added up to 3%, so it was scaled to 100%.', 'The mix was rounded to 5% steps, as the color sliders set it.'])
  })

  it('lower a color above 90% to 90%, and say so', () => {
    const { state, notes } = makeLink({ mix: { 'Meta Blue': 95, Cyan: 5 }, seed: 2 })
    expect(mixPercents(bold, state.mix)).toEqual([90, 10, 0, 0])
    expect(notes).toEqual(['Meta Blue was lowered to 90%, the most one color can have.'])
  })

  it('reject a mix with one color, or with a color the pack lacks', () => {
    expect(() => makeLink({ mix: { 'Meta Blue': 100 } })).toThrow('The mix needs at least 2 colors above 0%: one color can have at most 90% of the picture.')
    expect(() => makeLink({ mix: { Plum: 50, Cyan: 50 } })).toThrow('Bold has no color named "Plum". Its colors are Meta Blue, Cyan, Yellow and Orange-red.')
    expect(() => makeLink({ mix: { Cyan: 50, cyan: 50 } })).toThrow(LinkRequestError)
  })

  it("keep Meta Blue's share when the pack changes, as the panel does", () => {
    const link = '?mood=sunset&look=merged&pack=bold&mix=meta-blue:70,cyan:10,yellow:10,orange-red:10&seed=3&format=16x9'
    const { state } = makeLink({ link, pack: 'elemental' })
    expect(state.mix).toEqual(mixForPack(bold, readLink(link).mix, elemental))
    expect(mixPercents(elemental, state.mix)[0]).toBe(70)
  })

  it('turn light mode on only in Primary and Atmospheric, with White or Ice at 0%', () => {
    const light = makeLink({ pack: 'primary', lightMode: true, seed: 5 })
    expect(light.query).toContain('mode=light')
    expect(mixPercents(primary, light.state.mix)[1]).toBe(0)
    const dark = makeLink({ pack: 'bold', lightMode: true, seed: 5 })
    expect(dark.query).not.toContain('mode=light')
    expect(dark.notes).toEqual(['Bold has no light mode. Only Primary and Atmospheric have one.'])
  })

  it('set White to 0% in light mode when the mix names it, and say so', () => {
    const { state, notes } = makeLink({ pack: 'primary', lightMode: true, mix: { White: 50, 'Meta Blue': 25, 'Near-black': 25 }, seed: 5 })
    expect(mixPercents(primary, state.mix)).toEqual([50, 0, 50])
    expect(notes).toEqual(['In light mode White is the ground and counts as no color, so it is at 0% and the other colors keep their ratio.'])
  })

  it('bring White back at its default share when light mode turns off', () => {
    const { state } = makeLink({ link: '?mood=sunset&look=merged&pack=primary&mode=light&mix=meta-blue:65,near-black:35&seed=5&format=16x9', lightMode: false })
    expect(state.light).toBe(false)
    expect(mixPercents(primary, state.mix)[1]).toBe(25)
  })

  it("set a mood option's seed and line; a Contour option drops the line", () => {
    expect(makeLink({ mood: 'sunrise', option: 'corner' }).query).toContain('from=0,1&to=1,0&seed=4')
    const contour = makeLink({ link: '?mood=contour&look=merged&pack=bold&from=0.2,0.2&to=0.8,0.8&seed=3&format=16x9', option: 'Bend' })
    expect(contour.state.seed).toBe(12)
    expect(contour.state.drag).toBeUndefined()
  })

  it('reject an option given with a seed or a line, an option the mood lacks, and options in Rush', () => {
    expect(() => makeLink({ mood: 'contour', option: 'Bend', seed: 3 })).toThrow(LinkRequestError)
    expect(() => makeLink({ mood: 'sunrise', option: 'Rise', line: null })).toThrow(LinkRequestError)
    expect(() => makeLink({ mood: 'contour', option: 'Corner' })).toThrow('Contour has no option named "Corner". Its options are Bend, Horizon and Wash.')
    expect(() => makeLink({ mood: 'rush', option: 'Bend' })).toThrow('Rush has no options. Give a seed instead.')
  })

  it('drop the line when the mood changes and keep the seed, and say so', () => {
    const { state, notes } = makeLink({ link: '?mood=sunset&look=merged&pack=bold&from=0,1&to=1,0&seed=4&format=16x9', mood: 'rush' })
    expect(state.mood).toBe('rush')
    expect(state.seed).toBe(4)
    expect(state.drag).toBeUndefined()
    expect(notes).toEqual(["The link's line was dropped, as picking a new mood in the panel does."])
  })

  it('keep a line on the 0.001 steps a link keeps, remove it for null, and reject one too short', () => {
    expect(makeLink({ seed: 2, line: { from: [0.12345, 0.9], to: [0.8, 0.1] } }).query).toContain('from=0.123,0.9&to=0.8,0.1')
    expect(makeLink({ link: '?from=0,1&to=1,0&seed=4', line: null }).state.drag).toBeUndefined()
    expect(() => makeLink({ seed: 2, line: { from: [0.5, 0.5], to: [0.5, 0.5] } })).toThrow(LinkRequestError)
  })

  it('take a device, and a custom size brought within the limits', () => {
    expect(makeLink({ seed: 2, format: 'iphone-16' }).query).toContain('format=iphone-16')
    expect(makeLink({ seed: 2, size: { width: 1200, height: 628 } }).query).toContain('format=custom&size=1200x628')
    const wide = makeLink({ seed: 2, size: { width: 5000, height: 500 } })
    expect(wide.state.size).toEqual({ width: 3840, height: 960 })
    expect(wide.notes).toEqual(['5000 × 500 px is outside the limits, so the size is 3840 × 960 px. Each side is 64 to 3840 px, and the long side at most 4 times the short side.'])
    expect(makeLink({ link: '?format=custom&size=800x600&seed=2', format: 'custom' }).state.size).toEqual({ width: 800, height: 600 })
    expect(() => makeLink({ seed: 2, format: 'custom' })).toThrow(LinkRequestError)
    expect(() => makeLink({ seed: 2, format: '16:9', size: { width: 1200, height: 628 } })).toThrow(LinkRequestError)
  })

  it("turn Pixel's Asymmetrical off, and leave out settings that go with a filter when there is none", () => {
    expect(makeLink({ seed: 2, filter: 'pixel', strength: 0.3, asymmetrical: false }).query).toContain('filter=pixel&strength=0.3&asymmetrical=off')
    const plain = makeLink({ seed: 2, strength: 0.3, asymmetrical: false })
    expect(plain.query).not.toContain('strength')
    expect(plain.notes).toEqual(['Strength goes with a filter (grain or pixel), so the link leaves it out.', 'Asymmetrical goes with the Pixel filter, so the link leaves it out.'])
  })
})
