import { describe, expect, it } from 'vitest'
import { DEVICE_FRAMES, EXPORT_FORMATS, PACKS } from '@/light'
import { MOOD_CHOICES } from '@/tool/moodChoices'
import { buildBackgroundOptions, describeState, optionNames, optionsText } from './describe'
import { readShareUrl } from './links'

describe('MCP options and summaries', () => {
  it('build structured options using designer-facing names directly from editor definitions', () => {
    const options = buildBackgroundOptions()
    expect(options.moods.map((m) => [m.name, m.supportsDragLine])).toEqual([
      ['Sunrise', false],
      ['Contour', true],
      ['Rush', true],
    ])
    expect(options.packs.map((p) => p.name)).toEqual(PACKS.map((p) => p.name))
    expect(options.packs.find((p) => p.name === 'Primary')?.supportsLightMode).toBe(true)
    expect(options.packs.find((p) => p.name === 'Atmospheric')?.lightModeGround).toBe('Ice')
    expect(options.packs.find((p) => p.name === 'Bold')?.supportsLightMode).toBe(false)
    expect(options.filters.map((f) => f.name)).toEqual(['None', 'Grain', 'Pixel'])
    expect(options.formats.aspectRatios.map((r) => r.id)).toEqual(['16:9', '9:16', '1:1', '4:5'])
    expect(options.formats.devices).toHaveLength(Object.keys(DEVICE_FRAMES).length)
    expect(options.artDirection.namedRegions).toContain('left-third')
  })

  it("list what a link shows in the panel's words", () => {
    const state = readShareUrl('?mood=contour&look=merged&pack=elemental&mix=tan:10,forest:10,lime:10,meta-blue:20,plum:50&seed=8&format=16x9&filter=grain&strength=0.4')
    expect(describeState(state)).toEqual([
      'Mood: Contour, Shape Horizon',
      'Pack: Elemental',
      'Colors: Tan 10%, Forest 10%, Lime 10%, Meta Blue 20%, Plum 50%',
      'Seed: 8',
      'Line: none, so the light is where the seed puts it',
      'Format: 16:9, 3840 × 2160 px',
      'Filter: Grain, Strength 0.4',
    ])
  })

  it('show default mix, light mode, lines, devices, custom sizes, and Pixel details', () => {
    expect(describeState(readShareUrl('?mood=sunset&pack=primary&seed=3&format=iphone-16&filter=pixel&strength=0.3&asymmetrical=off'))).toEqual([
      'Mood: Sunrise, Position Outer',
      'Pack: Primary',
      'Colors: White 25%, Meta Blue 50%, Near-black 25% (the default mix)',
      'Light mode: off',
      'Seed: 3',
      'Line: none, so the light is where the seed puts it',
      'Format: iPhone 16, 1179 × 2556 px',
      'Filter: Pixel, Density 0.3, Asymmetrical off',
    ])
    const dragged = describeState(readShareUrl('?mood=contour&pack=primary&from=0,1&to=1,0&seed=4&format=iphone-16'))
    expect(dragged).toContain('Line: from (0, 1) to (1, 0)')
    const ignoredSunriseLine = describeState(readShareUrl('?mood=sunset&pack=primary&from=0,1&to=1,0&seed=4&format=iphone-16'))
    expect(ignoredSunriseLine).toContain('Line: none, so the light is where the seed puts it')
    const light = describeState(readShareUrl('?mood=rush&pack=atmospheric&mode=light&seed=9&format=custom&size=1200x628'))
    expect(light).toContain('Light mode: on, the ground is Ice')
    expect(light).toContain('Format: Custom size, 1200 × 628 px')
  })

  it('list every pack color hex, format, and mood option in optionsText', () => {
    const text = optionsText()
    for (const pack of PACKS) for (const color of pack.colors) expect(text).toContain(`${color.name} ${color.hex}`)
    for (const format of EXPORT_FORMATS) expect(text).toContain(format)
    for (const frame of Object.values(DEVICE_FRAMES)) expect(text).toContain(frame.name)
    for (const choice of Object.values(MOOD_CHOICES).flat()) expect(text).toContain(`${choice?.name} (seed ${choice?.seed}`)
    expect(optionNames()).toBe('Arch, Cross, Outer and Inner in Sunrise; Bend, Horizon and Wash in Contour')
  })
})
