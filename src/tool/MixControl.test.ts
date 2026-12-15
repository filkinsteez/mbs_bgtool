import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { getPack, PACKS, type ColorPack } from '@/light'
import { defaultMix, formatMix, linkMix, MAX_SHARE, MIN_COLORS_ON, mixFromShares, mixPercents, neighbourMixes, setColorOn, setShare, type ColorMix } from '@/light/color/mix'
import { HUE_ORDER, hueOrder } from '@/light/color/packs'
import { MixControl, runStep, toggleMixColor, type MixRun } from './MixControl'
import { Refine } from './Refine'

/** The control's markup for a pack and mix, as the server draws it. */
const markup = (pack: ColorPack, mix: ColorMix) => renderToStaticMarkup(createElement(MixControl, { pack, mix, onChange: () => {} }))
const all = (html: string, pattern: RegExp) => [...html.matchAll(pattern)].map((match) => match[1])
const labels = (html: string) => all(html, /class="dialkit-slider-label">([^<]+)</g)
const values = (html: string) => all(html, /class="dialkit-slider-value[^"]*"[^>]*>(\d+)</g).map(Number)
const at = (pack: ColorPack, name: string) => pack.colors.findIndex((color) => color.name === name)

describe("a run of changes to one color's slider", () => {
  const key = (mix: ColorMix) => mix.shares.map((share) => share.toFixed(9)).join(',')

  it('lands every step on a mix the preview solved ahead of time, whatever steps came before in the run', () => {
    for (const pack of PACKS) {
      const start = defaultMix(pack)
      const near = new Set(neighbourMixes(pack, start).map(key))
      for (const index of hueOrder(pack)) {
        let run: MixRun | null = null
        let mix = start
        for (const value of [0.2, 0.4, 0.6, 0.8, 0.25, 0.5, 0.75, 0, 0.4]) {
          ;({ mix, run } = runStep(pack, run, mix, index, value))
          if (key(mix) !== key(start)) expect(near.has(key(mix)), `${pack.id} ${pack.colors[index].name} ${value}`).toBe(true)
        }
      }
    }
  })

  it('gives mixes in the link’s whole percents, so a link brings back exactly the mix on screen', () => {
    const elemental = getPack('elemental')
    let run: MixRun | null = null
    let mix = defaultMix(elemental)
    for (const [index, value] of [[1, 0.2], [2, 0.4], [1, 0.6], [4, 0.2]] as const) {
      ;({ mix, run } = runStep(elemental, run, mix, index, value))
      expect(linkMix(elemental, mix), formatMix(elemental, mix) ?? 'default').toEqual(mix)
    }
  })

  it('starts again from the mix on screen for another color or a mix changed elsewhere', () => {
    const bold = getPack('bold')
    const first = runStep(bold, null, defaultMix(bold), 1, 0.25)
    const other = runStep(bold, first.run, first.mix, 2, 0.25)
    expect(other.run.from).toBe(first.mix)
    const elsewhere = linkMix(bold, setShare(bold, first.mix, 3, 0.5))
    expect(runStep(bold, first.run, elsewhere, 1, 0.5).run.from).toBe(elsewhere)
  })
})

describe('the color percentages control', () => {
  it("is one of DialKit's sliders per pack color in hue order, labeled with the color's name and its exact hex", () => {
    for (const pack of PACKS) {
      const html = markup(pack, defaultMix(pack))
      expect(labels(html), pack.id).toEqual(HUE_ORDER[pack.id])
      expect(all(html, /--mix-color:(#[0-9A-Fa-f]{6})/g), pack.id).toEqual(hueOrder(pack).map((i) => pack.colors[i].hex))
      expect(html.match(/class="dialkit-slider-wrapper"/g), pack.id).toHaveLength(pack.colors.length)
    }
    expect(HUE_ORDER.elemental).toEqual(['Tan', 'Forest', 'Lime', 'Meta Blue', 'Plum'])
  })

  it('shows each share in whole percents adding up to 100', () => {
    for (const pack of PACKS) {
      const mix = setShare(pack, defaultMix(pack), hueOrder(pack)[1], 0.4)
      const shown = values(markup(pack, mix))
      expect(shown, pack.id).toEqual(hueOrder(pack).map((i) => mixPercents(pack, mix)[i]))
      expect(shown.reduce((a, b) => a + b, 0)).toBe(100)
    }
  })

  it("moves in steps of 5%, with DialKit's own marks every 10%", () => {
    const marks = (pack: ColorPack) => all(markup(pack, defaultMix(pack)), /class="dialkit-slider-hashmark" style="left:([\d.]+)%"/g).map((left) => Math.round(Number(left)))
    for (const pack of PACKS) expect(marks(pack), pack.id).toEqual(Array.from({ length: pack.colors.length }, () => [10, 20, 30, 40, 50, 60, 70, 80, 90]).flat())
  })

  it("shows a five-color pack's default Meta Blue at 60%", () => {
    const elemental = getPack('elemental')
    const html = markup(elemental, defaultMix(elemental))
    const row = HUE_ORDER.elemental.indexOf('Meta Blue')
    expect(values(html)[row]).toBe(60)
    expect(all(html, /class="dialkit-slider-fill" style="width:([\d.]+)%"/g).map(Number)[row]).toBe(60)
  })

  it('gives every color a multiple of 5 after a run of slider moves, adding up to 100', () => {
    for (const pack of PACKS) {
      let run: MixRun | null = null
      let mix = defaultMix(pack)
      for (const [row, value] of [[0, 0.33], [1, 0.71], [1, 0.12], [2, 0.48], [0, 0.07]] as const) {
        ;({ mix, run } = runStep(pack, run, mix, hueOrder(pack)[row], value))
        const percents = mixPercents(pack, mix)
        expect(percents.every((p) => p % 5 === 0), `${pack.id} ${percents.join(',')}`).toBe(true)
        expect(percents.reduce((a, b) => a + b, 0)).toBe(100)
      }
    }
  })

  it('draws a color at 0% as off', () => {
    const bold = getPack('bold')
    const html = markup(bold, setColorOn(bold, defaultMix(bold), at(bold, 'Yellow'), false))
    expect(values(html)[HUE_ORDER.bold.indexOf('Yellow')]).toBe(0)
    expect(values(html).reduce((a, b) => a + b, 0)).toBe(100)
    const rows = [...html.matchAll(/<div class="tool-mix-row"[^>]*>/g)].map((match) => match[0].includes('data-off'))
    expect(rows).toEqual([false, false, true, false])
  })
})

describe('the color rows in light mode', () => {
  const disabledRows = (html: string) => [...html.matchAll(/<div class="tool-mix-row"[^>]*>/g)].map((match) => match[0].includes('data-disabled'))

  it('keep White in Primary and Ice in Atmospheric in their place, disabled at 0%, and show the others with their shares', () => {
    const primary = getPack('primary')
    const light = mixFromShares(primary, [0.65, 0, 0.35])!
    const html = renderToStaticMarkup(createElement(MixControl, { pack: primary, mix: light, onChange: () => {}, disabled: at(primary, 'White') }))
    expect(labels(html)).toEqual(['White', 'Meta Blue', 'Near-black'])
    expect(values(html)).toEqual([0, 65, 35])
    expect(disabledRows(html)).toEqual([true, false, false])
    const atmospheric = getPack('atmospheric')
    const ice = mixFromShares(atmospheric, [0.7, 0, 0.1, 0.1, 0.1])!
    const rows = renderToStaticMarkup(createElement(MixControl, { pack: atmospheric, mix: ice, onChange: () => {}, disabled: at(atmospheric, 'Ice') }))
    expect(labels(rows)).toEqual(['Meta Blue', 'Ice', 'Steel', 'Slate', 'Near-black'])
    expect(values(rows)).toEqual([70, 0, 10, 10, 10])
    expect(disabledRows(rows)).toEqual([false, true, false, false, false])
  })

  it('show every row enabled with light mode off', () => {
    const primary = getPack('primary')
    const html = markup(primary, defaultMix(primary))
    expect(labels(html)).toEqual(['White', 'Meta Blue', 'Near-black'])
    expect(disabledRows(html)).toEqual([false, false, false])
  })

  it('disable White or Ice’s per-color switch in light mode while keeping active colors’ switches accurate', () => {
    const atmospheric = getPack('atmospheric')
    const ice = mixFromShares(atmospheric, [0.7, 0, 0.1, 0.1, 0.1])!
    const html = renderToStaticMarkup(createElement(MixControl, { pack: atmospheric, mix: ice, onChange: () => {}, disabled: at(atmospheric, 'Ice') }))
    const switches = [...html.matchAll(/<button[^>]*class="tool-mix-switch"[^>]*>/g)].map(([tag]) => ({
      label: /aria-label="([^"]+)"/.exec(tag)?.[1],
      checked: tag.includes('aria-checked="true"'),
      disabled: tag.includes('disabled'),
    }))
    expect(switches).toEqual([
      { label: 'Meta Blue', checked: true, disabled: false },
      { label: 'Ice', checked: false, disabled: true },
      { label: 'Steel', checked: true, disabled: false },
      { label: 'Slate', checked: true, disabled: false },
      { label: 'Near-black', checked: true, disabled: false },
    ])
  })
})

describe('per-color switches and Refine disclosure', () => {
  it('render one switch per color, disabling active switches once only 2 colors remain on', () => {
    const bold = getPack('bold')
    const pair = mixFromShares(bold, [0.6, 0.4, 0, 0])!
    const html = markup(bold, pair)
    const switches = [...html.matchAll(/<button[^>]*class="tool-mix-switch"[^>]*>/g)].map(([tag]) => ({
      label: /aria-label="([^"]+)"/.exec(tag)?.[1],
      checked: tag.includes('aria-checked="true"'),
      disabled: tag.includes('disabled'),
    }))
    expect(switches).toEqual([
      { label: 'Meta Blue', checked: true, disabled: true },
      { label: 'Cyan', checked: true, disabled: true },
      { label: 'Yellow', checked: false, disabled: false },
      { label: 'Orange-red', checked: false, disabled: false },
    ])
  })

  it('toggle colors off and back on in 5% steps, keeping at least 2 colors on and none over 90%', () => {
    const bold = getPack('bold')
    const [blue, cyan, yellow] = ['Meta Blue', 'Cyan', 'Yellow'].map((name) => at(bold, name))
    // Turning off a third color when Meta Blue is already at 90% still turns it off cleanly without exceeding 90%.
    const tight = mixFromShares(bold, [0.9, 0.05, 0.05, 0])!
    const offYellow = toggleMixColor(bold, tight, yellow)
    expect(mixPercents(bold, offYellow)).toEqual([90, 10, 0, 0])
    expect(Math.max(...offYellow.shares)).toBeLessThanOrEqual(MAX_SHARE + 1e-9)

    // With 2 colors on, toggling either active color off leaves the mix unchanged (MIN_COLORS_ON = 2).
    expect(MIN_COLORS_ON).toBe(2)
    expect(toggleMixColor(bold, offYellow, cyan)).toEqual(offYellow)
    expect(toggleMixColor(bold, offYellow, blue)).toEqual(offYellow)

    // Toggling Yellow back on restores it on a 5% step, summing to 100%.
    const backOn = toggleMixColor(bold, offYellow, yellow, 0.15)
    const percents = mixPercents(bold, backOn)
    expect(percents[yellow]).toBe(15)
    expect(percents.every((p) => p % 5 === 0)).toBe(true)
    expect(percents.reduce((a, b) => a + b, 0)).toBe(100)
  })

  it('start "Adjust the color mix" collapsed when the page loads', () => {
    const html = renderToStaticMarkup(createElement(Refine, null, createElement('span', null, 'sliders')))
    expect(html).toContain('Adjust the color mix')
    expect(html).toContain('aria-expanded="false"')
    expect(html).toContain('hidden=""')
    expect(html).not.toContain('sliders')
  })
})
