import { describe, expect, it } from 'vitest'
import { getPack, type PackId } from '../../color/packs'
import type { StagePart } from '../../color/stageFields'
import type { ControlValues, ParamValue } from '../../scene'
import { defaultLine, lineAt } from '../../../tool/motion'
import { parseQuery, sceneLook, toQuery } from '../../../tool/state'
import { recipesForMood } from '../index'
import { outlinePieces } from './curveLight'
import { MERGED_LAYOUT } from './merged'
import { composeMerged, MERGED_SHAPES, mergedParts, mergedShape, seedWithShape, shapeOfSeed, startedShape } from './mergedCompose'
import { buildMergedShape, MERGED_SHAPE_KINDS } from './mergedShapes'
import { primitiveLength, primitivePoint, type Vec2 } from './shapes'

const hexes = (id: PackId) => getPack(id).colors.map((c) => c.hex)
const LISTS: string[][] = [
  hexes('bold'),
  hexes('elemental'),
  hexes('atmospheric'),
  hexes('bold').filter((h) => h !== '#0064E0'),
  [...hexes('elemental')].reverse(),
  hexes('atmospheric').slice(1),
  ['#FF4F00', '#FFD61E'],
]
const CONTROLS: ControlValues = { intensity: 0.5, softness: 0.7, mood: 0.5 }
const OWNER: ControlValues = { ...CONTROLS, drag: { from: [1.011, 1.224], to: [-0.078, -0.067] } }
/** Params that place the shape and the light and set its brightness and widths; the rest only say which color goes where. */
const isLayout = (key: string) =>
  !/^e\d/.test(key) && !['keySlot', 'groundNear', 'groundFar', 'air1Color', 'air2Color', 'air3Color', 'rayUnit', 'secondUnit', 'thirdUnit', 'meetUnit'].includes(key)
const layoutOf = (params: Record<string, ParamValue>) => Object.fromEntries(Object.entries(params).filter(([key]) => isLayout(key)))

describe('contour.merged', () => {
  it('gives every color list the same layout at a seed, drag and format', () => {
    for (const aspect of [16 / 9, 9 / 16]) {
      for (const controls of [CONTROLS, OWNER]) {
        for (let seed = 1; seed <= 12; seed++) {
          const first = layoutOf(composeMerged({ colors: LISTS[0], controls, seed, aspect }).params)
          for (const colors of LISTS.slice(1)) expect(layoutOf(composeMerged({ colors, controls, seed, aspect }).params), `seed ${seed}`).toEqual(first)
        }
      }
    }
  })

  it('uses only the list colors and black', () => {
    for (const colors of LISTS) {
      for (let seed = 1; seed <= 9; seed++) {
        for (const hex of composeMerged({ colors, controls: CONTROLS, seed, aspect: 16 / 9 }).colors) expect(['#000000', ...colors]).toContain(hex)
      }
    }
  })

  it('fits every outline into its emitter, with stops only on the contour the light is on and fades at its tips', () => {
    for (const aspect of [16 / 9, 9 / 16]) {
      for (const controls of [CONTROLS, OWNER]) {
        for (let seed = 1; seed <= 27; seed++) {
          const { params } = composeMerged({ colors: LISTS[0], controls, seed, aspect })
          const at = params.at as number[]
          const [fw, fh] = aspect >= 1 ? [aspect, 1] : [1, 1 / aspect]
          const spec = {
            kind: MERGED_SHAPE_KINDS[Math.round(params.shape as number) - 1],
            size: params.size as number,
            radius: params.radius as number,
            rotate: params.rotate as number,
            flip: params.flip as boolean,
          }
          const shape = startedShape(mergedShape(spec, [(at[0] - 0.5) * fw, (at[1] - 0.5) * fh], aspect), params.starts as number[])
          const stops = Array.from({ length: 8 }, (_, k) => ({ t: 0.3 + 0.05 * k, color: [1, 1, 1], gain: 1 }))
          const tipContour = params.tipContour as number[]
          const fades = (params.tipAt as number[]).flatMap((t, i) => (t >= 0 ? [{ contour: tipContour[i], t, dark: params.tipDark as number, fade: params.tipFade as number }] : []))
          const pieces = outlinePieces({ shape, stops, stopContour: params.stopContour as number, restStops: [stops[0]], fades })
          expect(pieces.length, `seed ${seed}`).toBeLessThanOrEqual(MERGED_LAYOUT.primitives)
        }
      }
    }
  })

  it('keeps the straight chords that stand in for far pieces of an outline out of the frame', () => {
    const problems: string[] = []
    const same = (a: Vec2, b: Vec2) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-9
    for (const aspect of [16 / 9, 9 / 16, 1, 4 / 5]) {
      const [fw, fh] = aspect >= 1 ? [aspect, 1] : [1, 1 / aspect]
      for (let seed = 1; seed <= 48; seed++) {
        const { params } = composeMerged({ colors: LISTS[0], controls: CONTROLS, seed, aspect })
        const at = params.at as number[]
        const anchor: Vec2 = [(at[0] - 0.5) * fw, (at[1] - 0.5) * fh]
        const spec = {
          kind: MERGED_SHAPE_KINDS[Math.round(params.shape as number) - 1],
          size: params.size as number,
          radius: params.radius as number,
          rotate: params.rotate as number,
          flip: params.flip as boolean,
        }
        const own = buildMergedShape(spec).contours.flatMap((c) => c.primitives)
        for (const chord of mergedShape(spec, anchor, aspect).contours.flatMap((c) => c.primitives)) {
          if (chord.kind !== 'segment' || own.some((p) => p.kind === 'segment' && same(p.a, chord.a) && same(p.b, chord.b))) continue
          const steps = Math.ceil(primitiveLength(chord) / 5e-4)
          for (let k = 0; k <= steps; k++) {
            const [x, y] = primitivePoint(chord, k / steps)
            if (Math.abs(x + anchor[0]) <= fw / 2 && Math.abs(y + anchor[1]) <= fh / 2) {
              problems.push(`seed ${seed}, aspect ${aspect.toFixed(3)}`)
              break
            }
          }
        }
      }
    }
    expect(problems).toEqual([])
  })

  it('lights the edge the light is on with the key color out to both ends', () => {
    const mixes: { colors: string[]; shares?: number[] }[] = [
      ...LISTS.map((colors) => ({ colors })),
      { colors: LISTS[0], shares: [0.1 / 3, 0.1 / 3, 0.1 / 3, 0.9] },
      { colors: LISTS[1], shares: [0.9, 0.025, 0.025, 0.025, 0.025] },
    ]
    for (const { colors, shares } of mixes) {
      for (const aspect of [16 / 9, 9 / 16]) {
        for (const controls of [CONTROLS, OWNER]) {
          for (let seed = 1; seed <= 27; seed++) {
            const { params } = composeMerged({ colors, shares, controls, seed, aspect })
            // The key's unit is the one that lights the other contours; the accents and the second light leave them dark.
            const keyUnit = [1, 2, 3].find((e) => params[`e${e}On`] && params[`e${e}Rest`] !== 1)
            expect(keyUnit, `seed ${seed}`).toBeDefined()
            const slots = [...(params[`e${keyUnit}StopColor`] as number[]), ...(params[`e${keyUnit}StopColor2`] as number[])]
            const used = slots.slice(0, params[`e${keyUnit}Stops`] as number)
            expect([used[0], used.at(-1)], `seed ${seed} ${colors.join(',')}`).toEqual([params.keySlot, params.keySlot])
          }
        }
      }
    }
  })

  it('gives the color stage the main light, the second light, the far stretch and the dim room, the same in every list', () => {
    for (const aspect of [16 / 9, 9 / 16]) {
      for (let seed = 1; seed <= 18; seed++) {
        const seconds = LISTS.map((colors) => composeMerged({ colors, controls: CONTROLS, seed, aspect }).params)
        const { params } = composeMerged({ colors: LISTS[0], controls: CONTROLS, seed, aspect })
        const parts = mergedParts(params)
        const wants = parts.map((p) => (p.kind === 'horizon' ? 'horizon' : p.want))
        // The second light's sixteen pieces ask for the warm color, the other warm color (a ring of its own: a light color
        // that isn't warm) and a cool one, walking along it.
        expect(['warm2', 'pale'], `seed ${seed}`).toContain(wants[17])
        expect(wants.slice(0, 53), `seed ${seed}`).toEqual(['any', ...Array(16).fill('warm'), ...Array(16).fill(wants[17]), ...Array(16).fill('cool'), 'cool', 'cool', 'dark', 'dark'])
        // The third light's eight pieces ask its own color (the bright one or the cool one) and, beside a cool one, `pale`;
        // without a third light they ask nothing new.
        expect(wants.length, `seed ${seed}`).toBe(69)
        for (const want of wants.slice(53)) expect(['bright', 'cool', 'pale'], `seed ${seed}`).toContain(want)
        for (const part of parts) expect(JSON.stringify(part)).not.toMatch(/null|NaN/)
        // The parts are part of the design: the same in every list, and the second light there in every list or none.
        expect(new Set(seconds.map((p) => Number(p.secondUnit) > 0)).size, `seed ${seed}`).toBe(1)
        expect(new Set(seconds.map((p) => JSON.stringify(mergedParts(p)))).size, `seed ${seed}`).toBe(1)
      }
    }
  })

  it('moves its parts only a little for a small step of the dragged line', () => {
    const moved = (a: readonly StagePart[], b: readonly StagePart[]) =>
      Math.max(...a.map((p, i) => {
        const q = b[i]
        if (p.kind === 'spot' && q.kind === 'spot') return Math.hypot(p.at[0] - q.at[0], p.at[1] - q.at[1])
        if (p.kind === 'line' && q.kind === 'line') return Math.max(Math.hypot(p.from[0] - q.from[0], p.from[1] - q.from[1]), Math.hypot(p.to[0] - q.to[0], p.to[1] - q.to[1]))
        return 0
      }))
    for (let seed = 1; seed <= 9; seed++) {
      let last: StagePart[] | null = null
      for (let k = 0; k <= 40; k++) {
        const x = 0.1 + (0.8 * k) / 40
        const controls = { ...CONTROLS, drag: { from: [x, 0.9] as [number, number], to: [x - 0.05, 0.5] as [number, number] } }
        const parts = mergedParts(composeMerged({ colors: LISTS[0], controls, seed, aspect: 16 / 9 }).params)
        if (last) expect(moved(last, parts), `seed ${seed} step ${k}`).toBeLessThan(0.25)
        last = parts
      }
    }
  })

  it('draws a crop of the Meta logo at every seed, in every format', () => {
    for (const aspect of [16 / 9, 9 / 16, 1, 4 / 5])
      for (let seed = 1; seed <= 100; seed++) {
        const params = composeMerged({ colors: LISTS[0], controls: CONTROLS, seed, aspect }).params
        expect(MERGED_SHAPE_KINDS[Math.round(params.shape as number) - 1], `seed ${seed} at ${aspect.toFixed(3)}`).toBe('logo')
      }
  })

  it('has no rounded squares; their seeds show another layout, never the one the seed before or after shows', () => {
    expect(MERGED_SHAPES).not.toContain('Corner')
    expect(MERGED_SHAPES).not.toContain('Close')
    for (const first of [4, 7])
      for (let seed = first; seed <= 600; seed += 9) {
        expect([shapeOfSeed(seed - 1), shapeOfSeed(seed + 1)], `seed ${seed}`).not.toContain(shapeOfSeed(seed))
      }
  })

  it('names its shapes and moves a seed to another shape keeping its place among that shape’s seeds', () => {
    expect(MERGED_SHAPES).toHaveLength(6)
    for (let seed = 1; seed <= 100; seed++) {
      for (let shape = 0; shape < MERGED_SHAPES.length; shape++) {
        const moved = seedWithShape(seed, shape)
        expect(moved).toBeGreaterThanOrEqual(1)
        expect(moved).toBeLessThanOrEqual(100)
        expect(shapeOfSeed(moved)).toBe(shape)
      }
    }
  })

  it('has no Halo layout; its seeds show another layout, never the one the seed before or after shows', () => {
    expect(MERGED_SHAPES).not.toContain('Halo')
    for (let seed = 6; seed <= 600; seed += 9) {
      expect([shapeOfSeed(seed - 1), shapeOfSeed(seed + 1)], `seed ${seed}`).not.toContain(shapeOfSeed(seed))
    }
  })

  it('is not one of the looks a Contour seed picks', () => {
    expect(recipesForMood('contour').map((r) => r.id)).not.toContain('contour.merged')
  })

  it('is the look Contour draws in the tool; an old link with contour=merged opens on it and drops the switch', () => {
    const on = parseQuery(new URLSearchParams('mood=contour&look=rim&pack=bold&contour=merged&seed=7&format=16x9'))
    expect(sceneLook(on)).toBe('contour.merged')
    expect(toQuery(on)).toBe('mood=contour&look=merged&pack=bold&seed=7&format=16x9')
    const off = parseQuery(new URLSearchParams('mood=contour&look=rim&pack=bold&seed=7&format=16x9'))
    expect(off).not.toHaveProperty('contour')
    expect(sceneLook(off)).toBe(off.look)
    const sunrise = parseQuery(new URLSearchParams('mood=sunset&look=bands&pack=bold&contour=merged&seed=7&format=16x9'))
    expect(sceneLook(sunrise)).toBe(sunrise.look)
    for (const value of ['1', 'Merged', 'rim', '']) expect(parseQuery({ contour: value }), value).not.toHaveProperty('contour')
  })

  it('fades out detached second and third lights on short drags and brings them in smoothly as the drag lengthens', () => {
    const ownerShort: ControlValues = { ...CONTROLS, drag: { from: [0.486, 0.961], to: [0.491, 0.833] } }
    const ownerParams = composeMerged({ colors: LISTS[0], controls: ownerShort, seed: 8, aspect: 16 / 9 }).params
    const u8 = Number(ownerParams.secondUnit)
    expect(u8).toBeGreaterThan(0)
    expect([...(ownerParams[`e${u8}StopGain`] as number[]), ...(ownerParams[`e${u8}StopGain2`] as number[])]).toEqual(Array(8).fill(0))
    expect(ownerParams.gapDepth).toBe(0)
    expect(ownerParams.gap3Depth).toBe(0)
    expect(ownerParams.partWarmFade).toBe(0)
    expect(ownerParams.partThirdFade).toBe(0)

    // Across all layouts, short motion-start drags keep side flares off, and full-length drags restore them smoothly.
    for (const seed of [1, 2, 3, 4, 5, 6, 8, 12, 27]) {
      const fullLine = defaultLine('contour.merged', seed, 16 / 9)
      const shortParams = composeMerged({ colors: LISTS[0], controls: { ...CONTROLS, drag: lineAt(fullLine, 0.15) }, seed, aspect: 16 / 9 }).params
      const unit = Number(shortParams.secondUnit)
      expect(unit, `seed ${seed}`).toBeGreaterThan(0)
      const shortGains = [...(shortParams[`e${unit}StopGain`] as number[]), ...(shortParams[`e${unit}StopGain2`] as number[])]
      expect(Math.max(...shortGains), `seed ${seed} short`).toBe(0)
      expect(shortParams.gapDepth, `seed ${seed} short gap`).toBe(0)
      expect(shortParams.partWarmFade, `seed ${seed} short part`).toBe(0)
      if (seed === 27) expect(shortParams.secondFar).toBe(0)

      // Smooth, monotonic rise across the motion line from 5% to 100%.
      let prevPeak = 0
      for (let k = 1; k <= 20; k++) {
        const share = 0.05 + (0.95 * k) / 20
        const p = composeMerged({ colors: LISTS[0], controls: { ...CONTROLS, drag: lineAt(fullLine, share) }, seed, aspect: 16 / 9 }).params
        const gains = [...(p[`e${unit}StopGain`] as number[]), ...(p[`e${unit}StopGain2`] as number[])]
        const peak = Math.max(...gains)
        expect(peak, `seed ${seed} share ${share}`).toBeGreaterThanOrEqual(prevPeak - 1e-4)
        prevPeak = peak
      }
      expect(prevPeak, `seed ${seed} full`).toBeGreaterThan(0.3)
    }

    // Horizon rays tighten on short drags and match the undragged level and reach by the full default line.
    const def8 = composeMerged({ colors: LISTS[0], controls: CONTROLS, seed: 8, aspect: 16 / 9 }).params
    const full8 = composeMerged({ colors: LISTS[0], controls: { ...CONTROLS, drag: defaultLine('contour.merged', 8, 16 / 9) }, seed: 8, aspect: 16 / 9 }).params
    expect(Number(ownerParams.rayLevel)).toBeLessThan(Number(def8.rayLevel))
    expect(Number(ownerParams.rayReach)).toBeLessThan(Number(def8.rayReach))
    expect(full8.rayLevel).toBe(def8.rayLevel)
    expect(full8.rayReach).toBe(def8.rayReach)
  })
})
