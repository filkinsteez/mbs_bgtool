import { describe, expect, it } from 'vitest'
import { lightMix } from './lightMode'
import { defaultMix, linkMix, setStep, type ColorMix } from './mix'
import { getPack, PACK_IDS, type PackId } from './packs'
import { rampFor } from './ramps'
import { COLOR_STAGE_GLSL } from './stageGlsl'
import { designPeak, noWhiteAmount, noWhiteRamp, noWhiteTop, noWhiteUniforms, openShare } from './stageNoWhite'
import { stageColors } from './stageSolve'

/** A mix from shares by color name; colors not named are off. */
function mixOf(id: PackId, shares: Record<string, number>): ColorMix {
  return { shares: getPack(id).colors.map((c) => shares[c.name] ?? 0) }
}

/** The pack's default mix with one color set to a share, as its slider sets it. */
function stepped(id: PackId, name: string, share: number): ColorMix {
  const pack = getPack(id)
  const index = pack.colors.findIndex((c) => c.name === name)
  return linkMix(pack, setStep(pack, defaultMix(pack), index, share))
}

const amountOf = (id: PackId, mix: ColorMix, ground = 0) => noWhiteAmount(getPack(id), stageColors(getPack(id), mix, true), ground)
const topOf = (id: PackId, mix: ColorMix) => noWhiteTop(stageColors(getPack(id), mix, true))

describe('no white with no white or light color on', () => {
  it('applies in full to two-color mixes with no white or light color', () => {
    expect(amountOf('primary', mixOf('primary', { 'Meta Blue': 0.5, 'Near-black': 0.5 }))).toBe(1)
    expect(amountOf('elemental', mixOf('elemental', { 'Meta Blue': 0.5, Plum: 0.5 }))).toBe(1)
    expect(amountOf('atmospheric', mixOf('atmospheric', { Slate: 0.5, 'Near-black': 0.5 }))).toBe(1)
  })

  it('leaves every default mix as it is', () => {
    for (const id of PACK_IDS) expect(amountOf(id, defaultMix(getPack(id)))).toBe(0)
  })

  it('stays off with White or a light color on', () => {
    expect(amountOf('primary', mixOf('primary', { 'Meta Blue': 0.5, White: 0.5 }))).toBe(0)
    expect(amountOf('bold', mixOf('bold', { 'Meta Blue': 0.5, Cyan: 0.5 }))).toBe(0)
    expect(amountOf('bold', mixOf('bold', { 'Meta Blue': 0.5, Yellow: 0.5 }))).toBe(0)
    expect(amountOf('atmospheric', mixOf('atmospheric', { Steel: 0.5, Ice: 0.5 }))).toBe(0)
  })

  it('fades in evenly over the last 20% of White in Primary', () => {
    const amounts = [0.25, 0.2, 0.15, 0.1, 0.05, 0].map((share) => amountOf('primary', stepped('primary', 'White', share)))
    expect(amounts.map((a) => Number(a.toFixed(6)))).toEqual([0, 0, 0.25, 0.5, 0.75, 1])
  })

  it('fades in over the last 10% of Lime in Elemental and of Ice in Atmospheric, whose defaults hold 10%', () => {
    expect(openShare(getPack('primary'))).toBeCloseTo(0.2, 6)
    expect(openShare(getPack('bold'))).toBeCloseTo(0.2, 6)
    expect(openShare(getPack('elemental'))).toBeCloseTo(0.1, 6)
    expect(openShare(getPack('atmospheric'))).toBeCloseTo(0.1, 6)
    for (const [id, name] of [
      ['elemental', 'Lime'],
      ['atmospheric', 'Ice'],
    ] as const) {
      const amounts = [0.1, 0.05, 0].map((share) => amountOf(id, stepped(id, name, share)))
      expect(amounts[0]).toBeCloseTo(0, 2)
      expect(amounts[1]).toBeCloseTo(0.5, 2)
      expect(amounts[2]).toBe(1)
    }
  })

  it('keeps a light color fading out from holding the top up, so Lime at 5% does half of the change', () => {
    const half = topOf('elemental', stepped('elemental', 'Lime', 0.05))
    const none = topOf('elemental', stepped('elemental', 'Lime', 0))
    expect(Math.abs(half - none)).toBeLessThan(0.01)
    expect(none).toBeLessThan(0.9)
  })

  it('takes the brightest light to a light shade of the lightest color, a light grey for a grey pair', () => {
    expect(topOf('primary', mixOf('primary', { 'Meta Blue': 0.5, 'Near-black': 0.5 }))).toBeCloseTo(0.794, 2)
    expect(topOf('atmospheric', mixOf('atmospheric', { Slate: 0.5, 'Near-black': 0.5 }))).toBeGreaterThanOrEqual(0.8)
  })

  it('treats light mode as White on, so light mode pictures stay as they are', () => {
    for (const id of ['primary', 'atmospheric'] as const) expect(amountOf(id, lightMix(getPack(id), defaultMix(getPack(id))), 1)).toBe(0)
    const twoColors = mixOf('primary', { 'Meta Blue': 0.5, 'Near-black': 0.5 })
    expect(amountOf('primary', twoColors, 1)).toBe(0)
    expect(amountOf('primary', twoColors, 0.5)).toBe(0.5)
  })

  it('sends the shader nothing to do while the change is off', () => {
    const colors = stageColors(getPack('primary'), defaultMix(getPack('primary')), true)
    expect(noWhiteUniforms(colors, 0, new Float32Array(16).fill(0.9))).toEqual({ uMixNoWhite: [0, 1, 2, 0] })
    expect(COLOR_STAGE_GLSL).toContain('if (uMixNoWhite.x > 0.0) {')
  })

  it('reads the design peak as the light under its brightest half percent', () => {
    expect(designPeak(Float32Array.from({ length: 1000 }, (_, i) => i / 1000))).toBeCloseTo(0.995, 6)
  })

  it("keeps a dark color's pale shades a light shade of it only while the change applies", () => {
    const ramp = rampFor('#1C2B33', 'primary')
    if (!ramp) throw new Error('no ramp for Near-black')
    expect(noWhiteRamp(ramp, 0)).toBe(ramp)
    const kept = noWhiteRamp(ramp, 1)
    const at = (r: typeof ramp, L: number) => r.find((p) => p[0] === L)?.[1] ?? 0
    expect(at(kept, 0.7)).toBeGreaterThan(at(ramp, 0.7))
    expect(at(kept, 0.42)).toBe(at(ramp, 0.42))
  })
})
