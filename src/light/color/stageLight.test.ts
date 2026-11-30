import { describe, expect, it } from 'vitest'
import type { Scene } from '../scene'
import { lightMix } from './lightMode'
import { defaultMix } from './mix'
import { getPack } from './packs'
import { hexToLinear } from './srgb'
import { withColorMix } from './stage'
import type { StageGrid } from './stageFields'
import { COLOR_STAGE_GLSL } from './stageGlsl'
import { DARK_FADE_FROM, darkness, groundColor, keptDark, lightCounts, lightFade, lightGroundLevel, lightModeUniforms, lightRise, STEEP } from './stageLight'
import { stageColors } from './stageSolve'

const primary = getPack('primary')
const atmospheric = getPack('atmospheric')
const luminance = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

/** A grid of `w` by `h` cells with the light (as luminance) of `light(x, y)` and a flat slope unless given. */
function grid(w: number, h: number, light: (x: number, y: number) => number, slope = 0): StageGrid {
  const lightness = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) lightness[y * w + x] = Math.cbrt(light(x, y))
  return { width: w, height: h, lightness, coverage: new Float32Array(w * h).fill(1), peak: lightness, slope: new Float32Array(w * h).fill(slope) }
}

describe("light mode's ground setting", () => {
  it('is White in Primary and Ice in Atmospheric, and Bold and Elemental ignore it', () => {
    expect(lightGroundLevel(primary, { ground: 1 })).toBe(1)
    expect(lightGroundLevel(atmospheric, { ground: 1 })).toBe(1)
    expect(lightGroundLevel(getPack('bold'), { ground: 1 })).toBe(0)
    expect(lightGroundLevel(getPack('elemental'), { ground: 1 })).toBe(0)
    expect(lightGroundLevel(primary, {})).toBe(0)
    expect(lightGroundLevel(primary, { ground: 3 })).toBe(1)
    expect(lightGroundLevel(primary, { ground: Number.NaN })).toBe(0)
    expect(groundColor(primary, 1)).toEqual(hexToLinear('#FFFFFF'))
    expect(groundColor(atmospheric, 1)).toEqual(hexToLinear('#F2F4F7'))
    expect(groundColor(primary, 0)).toEqual([0, 0, 0])
  })

  it('gives the shader no ground while off, and the ground and each color’s own luminance while on', () => {
    const colors = stageColors(primary, lightMix(primary, defaultMix(primary)), true)
    expect(lightModeUniforms(primary, 0, colors)).toMatchObject({ uMixGround: 0, uMixGroundColor: [0, 0, 0] })
    const on = lightModeUniforms(primary, 1, colors)
    expect(on.uMixGround).toBe(1)
    expect(on.uMixGroundColor).toEqual(hexToLinear('#FFFFFF'))
    expect(Array.from(on.uMixNominal as Float32Array).slice(0, 2)).toEqual(colors.map((c) => Math.fround(luminance(hexToLinear(c.hex)))))
    expect(Array.from(on.uMixDark as Float32Array).slice(0, 2)).toEqual([0, 1])
  })

  it('goes into the scene only while on, so a scene without light mode stays as it was', () => {
    const scene: Scene = { recipe: 'sunset.merged', seed: 1, colors: [], params: {}, lens: {}, output: {} }
    expect(withColorMix(scene, primary, defaultMix(primary)).colorMix).toEqual({ pack: 'primary', shares: defaultMix(primary).shares })
    expect(withColorMix(scene, primary, defaultMix(primary), 0).colorMix).not.toHaveProperty('ground')
    expect(withColorMix(scene, primary, defaultMix(primary), 1).colorMix).toMatchObject({ ground: 1 })
  })

  it('leaves the dark look’s last line in the shader as it was', () => {
    expect(COLOR_STAGE_GLSL).toContain('if (uMixCount <= 0 || (y <= 1e-8 && uMixGround <= 0.0)) return radiance;')
    expect(COLOR_STAGE_GLSL.trim().endsWith('return m / max(dot(m, LUMA), 1e-6) * y * meetBridgeLight(yE, rise) / max(yE, 1e-8) * yDark / max(yE, 1e-8);\n}')).toBe(true)
  })
})

describe('how a color fades into the ground in light mode', () => {
  it('stays fully at its own light and fades to nothing with no light', () => {
    for (const dark of [0, 0.5, 1]) for (const slope of [0, 1]) {
      expect(lightFade(1, dark, slope)).toBeCloseTo(1)
      expect(lightFade(0, dark, slope)).toBe(0)
      let last = 0
      for (let x = 0.05; x <= 1; x += 0.05) {
        expect(lightFade(x, dark, slope)).toBeGreaterThanOrEqual(last - 1e-12)
        last = lightFade(x, dark, slope)
      }
    }
  })

  it('keeps the square root for a light color, so a dim glow keeps a pale tint of it', () => {
    expect(lightFade(0.25, 0, 0)).toBeCloseTo(0.5)
    expect(lightFade(0.04, 0, 0)).toBeCloseTo(0.2)
  })

  it('fades a dark color fully under DARK_FADE_FROM of its own light where the light changes slowly, and like a light color where it falls fast', () => {
    expect(lightFade(DARK_FADE_FROM - 0.01, 1, 0)).toBe(0)
    expect(lightFade(0.6, 1, 0)).toBe(0)
    expect(lightFade(0.25, 1, STEEP[1])).toBeCloseTo(0.5)
    expect(lightFade(0.25, 1, (STEEP[0] + STEEP[1]) / 2)).toBeGreaterThan(0)
  })

  it('rises from the color’s own luminance toward the ground’s, and keeps its light at or above its own', () => {
    expect(lightRise(0.145, 0, 0.3, 0, 1)).toEqual({ t: 1, y: 0.3 })
    const half = lightRise(0.145, 0, 0.145 / 4, 0, 1)
    expect(half.t).toBeCloseTo(0.5)
    expect(half.y).toBeCloseTo(0.5 + 0.5 * 0.145)
    expect(lightRise(0.145, 0, 0, 0, 1).y).toBeCloseTo(1)
  })

  it('counts Near-black as fully dark, Slate as mostly dark, and Meta Blue and Steel as light', () => {
    const colors = stageColors(atmospheric, defaultMix(atmospheric), true)
    const dark = Object.fromEntries(colors.map((c) => [atmospheric.colors.find((p) => p.hex === c.hex)!.name, darkness(c)]))
    expect(dark['Near-black']).toBe(1)
    expect(dark.Slate).toBeGreaterThan(0.5)
    expect(dark['Meta Blue']).toBe(0)
    expect(dark.Steel).toBe(0)
  })
})

describe('the dark look kept round a dark color', () => {
  it('is kept where Near-black shows at its own light, and nowhere without a dark color', () => {
    const mix = lightMix(primary, defaultMix(primary))
    const colors = stageColors(primary, mix, true)
    const g = grid(24, 12, () => 0.05)
    const blue = new Float32Array(24 * 12)
    const dark = new Float32Array(24 * 12)
    for (let i = 0; i < 24 * 12; i++) (i % 24 < 12 ? blue : dark)[i] = 1
    const kept = keptDark(g, [blue, dark], colors)
    expect(kept[6 * 24 + 22]).toBeCloseTo(1)
    expect(kept[6 * 24 + 1]).toBeLessThan(0.05)
    expect(Math.max(...keptDark(g, [blue, new Float32Array(24 * 12)], colors))).toBe(0)
  })
})

describe('the light-mode counts the share solve uses', () => {
  it('count a color where it shows and not where it has faded into White or Ice', () => {
    const mix = lightMix(atmospheric, defaultMix(atmospheric))
    const colors = stageColors(atmospheric, mix, true)
    const g = grid(10, 1, (x) => (x === 0 ? 0 : 0.03 * x))
    const counts = lightCounts(g, colors, atmospheric, 1)!
    const blue = counts[colors.findIndex((c) => c.hex === '#0064E0')]
    expect(blue[0]).toBe(0)
    expect(blue[9]).toBeGreaterThan(0.9)
  })
})
