import { describe, expect, it } from 'vitest'
import { DEVICE_FRAMES, EXPORT_FORMATS, PACKS } from '@/light'
import { MOOD_CHOICES } from '@/tool/moodChoices'
import { describeState, optionNames, optionsText } from './describe'
import { readLink } from './links'

describe('MCP replies', () => {
  it("list what a link shows in the panel's words", () => {
    const state = readLink('?mood=contour&look=merged&pack=elemental&mix=tan:10,lime:10,forest:10,meta-blue:20,plum:50&seed=8&format=16x9&filter=grain&strength=0.4')
    expect(describeState(state)).toEqual([
      'Mood: Contour, Shape Horizon',
      'Pack: Elemental',
      'Colors: Tan 10%, Lime 10%, Forest 10%, Meta Blue 20%, Plum 50%',
      'Seed: 8',
      'Line: none, so the light is where the seed puts it',
      'Format: 16:9, 3840 × 2160 px',
      'Filter: Grain, Strength 0.4',
    ])
  })

  it('say when the mix is the default, and show light mode, lines, devices, custom sizes and Pixel', () => {
    expect(describeState(readLink('?mood=sunset&pack=primary&from=0,1&to=1,0&seed=4&format=iphone-16&filter=pixel&strength=0.3&asymmetrical=off'))).toEqual([
      'Mood: Sunrise, Position Corner',
      'Pack: Primary',
      'Colors: White 25%, Meta Blue 50%, Near-black 25% (the default mix)',
      'Light mode: off',
      'Seed: 4',
      'Line: from (0, 1) to (1, 0)',
      'Format: iPhone 16, 1179 × 2556 px',
      'Filter: Pixel, Density 0.3, Asymmetrical off',
    ])
    const light = describeState(readLink('?mood=rush&pack=atmospheric&mode=light&seed=9&format=custom&size=1200x628'))
    expect(light).toContain('Light mode: on, the ground is Ice')
    expect(light).toContain('Format: Custom size, 1200 × 628 px')
  })

  it('list every pack color with its exact hex, every format and every mood option', () => {
    const text = optionsText()
    for (const pack of PACKS) for (const color of pack.colors) expect(text).toContain(`${color.name} ${color.hex}`)
    for (const format of EXPORT_FORMATS) expect(text).toContain(format)
    for (const frame of Object.values(DEVICE_FRAMES)) expect(text).toContain(frame.name)
    for (const choice of Object.values(MOOD_CHOICES).flat()) expect(text).toContain(`${choice?.name} (seed ${choice?.seed}`)
    expect(optionNames()).toBe('Rise, Corner and Side in Sunrise; Bend, Horizon and Wash in Contour')
  })
})
