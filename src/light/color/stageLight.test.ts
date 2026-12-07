import { describe, expect, it } from 'vitest'
import type { Scene } from '../scene'
import { lightMix } from './lightMode'
import { defaultMix } from './mix'
import { getPack } from './packs'
import { hexToLinear } from './srgb'
import { withColorMix } from './stage'
import type { StageGrid } from './stageFields'
import { COLOR_STAGE_GLSL } from './stageGlsl'
import {
  ACTIVE_LIGHT_MODE,
  darkness,
  designLightRange,
  groundColor,
  LIGHT_MODE_OPTION_1,
  LIGHT_MODE_OPTION_2,
  lightCounts,
  lightGroundLevel,
  lightModeUniforms,
  lightRise,
} from './stageLight'
import { stageColors } from './stageSolve'

const primary = getPack('primary')
const atmospheric = getPack('atmospheric')
const luminance = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]

/** A grid of `w` by `h` cells with the light (as luminance) of `light(x, y)`. */
function grid(w: number, h: number, light: (x: number, y: number) => number): StageGrid {
  const lightness = new Float32Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) lightness[y * w + x] = Math.cbrt(light(x, y))
  return { width: w, height: h, lightness, coverage: new Float32Array(w * h).fill(1), peak: lightness, slope: new Float32Array(w * h) }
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

  it('gives the shader no ground while off, and the ground, color stats and curve while on', () => {
    const colors = stageColors(primary, lightMix(primary, defaultMix(primary)), true)
    expect(lightModeUniforms(primary, 0, colors)).toMatchObject({ uMixGround: 0, uMixGroundColor: [0, 0, 0] })
    const g = grid(20, 1, (x) => (0.5 + 0.025 * x) ** 3)
    const on = lightModeUniforms(primary, 1, colors, g.lightness)
    expect(on.uMixGround).toBe(1)
    expect(on.uMixGroundColor).toEqual(hexToLinear('#FFFFFF'))
    expect(Array.from(on.uMixNominal as Float32Array).slice(0, 2)).toEqual(colors.map((c) => Math.fround(luminance(hexToLinear(c.hex)))))
    expect(Array.from(on.uMixDark as Float32Array).slice(0, 2)).toEqual([0, 1])
    expect((on.uMixLightCurve as number[])[0]).toBeGreaterThan(0.35)
    expect(on.uMixLightLift).toEqual([ACTIVE_LIGHT_MODE.lightLift, ACTIVE_LIGHT_MODE.darkLift])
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

describe('how a color maps onto the light ground in light mode', () => {
  it('moves monotonically from the ground at the ambient floor to peak color at the bright end, with no solarization', () => {
    for (const profile of [LIGHT_MODE_OPTION_1, LIGHT_MODE_OPTION_2]) {
      for (const [own, dark] of [
        [0.145, 0],
        [0.022, 1],
      ] as const) {
        const atFloor = lightRise(own, dark, 0, 1, 0, 1, profile)
        expect(atFloor.t).toBe(0)
        expect(atFloor.y).toBeCloseTo(1)
        let lastT = 0
        let lastY = 1
        for (let L = 0.05; L <= 1.001; L += 0.05) {
          const next = lightRise(own, dark, L ** 3, 1, 0, 1, profile)
          expect(next.t).toBeGreaterThanOrEqual(lastT - 1e-12)
          expect(next.y).toBeLessThanOrEqual(lastY + 1e-12)
          lastT = next.t
          lastY = next.y
        }
        expect(lastT).toBeCloseTo(1)
        // Dark colors lift above their dark hex luminance so light mode stays airy.
        if (dark === 1) expect(Math.cbrt(lastY)).toBeGreaterThan(0.45)
      }
    }
  })

  it('keeps dark-room designs anchored near 0 and lifts high-ambient designs like Wash onto the ground', () => {
    const darkRoom = grid(20, 1, (x) => (x < 16 ? 0.04 : 0.6) ** 3)
    const wash = grid(20, 1, (x) => (0.5 + 0.02 * x) ** 3)
    const rDark = designLightRange(darkRoom.lightness, LIGHT_MODE_OPTION_1)
    const rWash = designLightRange(wash.lightness, LIGHT_MODE_OPTION_1)
    expect(rDark.floorSub).toBe(0)
    expect(rWash.floorSub).toBeGreaterThan(0.4)
    // Outer wash pixels (L = 0.50) sit near the White/Ice ground instead of saturated mid-blue.
    const washOuter = lightRise(0.145, 0, 0.5 ** 3, 0.903, rWash.floorSub, rWash.hi, LIGHT_MODE_OPTION_1)
    expect(Math.cbrt(washOuter.y)).toBeGreaterThan(0.9)
    // Option 2 pushes mid and peak tones even lighter than Option 1.
    const o1Peak = lightRise(0.145, 0, 0.9 ** 3, 1, 0, 1, LIGHT_MODE_OPTION_1)
    const o2Peak = lightRise(0.145, 0, 0.9 ** 3, 1, 0, 1, LIGHT_MODE_OPTION_2)
    expect(o2Peak.y).toBeGreaterThan(o1Peak.y)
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

describe('the light-mode counts the share solve uses', () => {
  it('count a color where it shows and not where it has faded into White or Ice', () => {
    const mix = lightMix(atmospheric, defaultMix(atmospheric))
    const colors = stageColors(atmospheric, mix, true)
    const g = grid(10, 1, (x) => (x / 9) ** 3)
    const counts = lightCounts(g, colors, atmospheric, 1)!
    const blue = counts[colors.findIndex((c) => c.hex === '#0064E0')]
    expect(blue[0]).toBe(0)
    expect(blue[9]).toBeGreaterThan(0.9)
  })
})
