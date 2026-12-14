import { describe, expect, it } from 'vitest'
import { defaultMix, setMetaBlue } from '../../color/mix'
import { getPack } from '../../color/packs'
import { composeMerged, mergedBands, mergedLayout, mergedParts } from './merged'
import { cropExtent, cropMetrics, FIXED_SUNRISE_CROPS } from './symbolCrops'
import { META_LOGO_WIDTH } from './symbolField'

const CONTROLS = { intensity: 0.5, softness: 0.5, mood: 0.5 }
const PACKS = ['primary', 'bold', 'elemental', 'atmospheric'].map((id) => getPack(id as 'bold'))
const ASPECTS = [16 / 9, 9 / 16, 1, 4 / 5]
const SEEDS = Array.from({ length: 24 }, (_, i) => i + 1)

const SAMPLE_DRAG = { from: [0.58, 0.68] as [number, number], to: [0.34, 0.34] as [number, number] }

// Everything in the params except direct-render color stop metadata, which only applies when colorMix is off.
const designOf = (params: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(params).filter(([key]) => key !== 'directCount' && key !== 'directStops'))

describe('merged Sunrise (10:1 blurred Meta symbol)', () => {
  it("uses only the pack's own colors, and black for unused slots", () => {
    for (const pack of PACKS)
      for (const seed of SEEDS)
        for (const aspect of [16 / 9, 9 / 16]) {
          const { colors } = composeMerged({ pack, controls: CONTROLS, seed, aspect })
          for (const hex of colors) expect(hex === '#000000' || pack.colors.some((c) => c.hex.toUpperCase() === hex.toUpperCase()), `${pack.id} s${seed} ${hex}`).toBe(true)
        }
  })

  it('draws the exact same 10:1 Meta symbol crop design in every pack and mix, with and without a drag', () => {
    for (const seed of SEEDS)
      for (const aspect of [16 / 9, 9 / 16])
        for (const drag of [undefined, SAMPLE_DRAG]) {
          const designs = PACKS.flatMap((pack) =>
            [defaultMix(pack), setMetaBlue(pack, defaultMix(pack), false)].map((mix) =>
              designOf(composeMerged({ pack, controls: { ...CONTROLS, drag }, seed, aspect, mix: mix.shares }).params),
            ),
          )
          for (const design of designs) expect(design).toEqual(designs[0])
        }
  })

  it('scales the Meta symbol at 10:1 relative to asset short side (Figma 469:6) on standard formats and exposes the 4 fixed positions on seeds 1..4', () => {
    expect(FIXED_SUNRISE_CROPS.map((c) => c.name)).toEqual(['Arch', 'Cross', 'Outer', 'Inner'])
    for (const aspect of ASPECTS) {
      const [cropW, cropH] = cropExtent(aspect)
      expect(Math.min(cropW, cropH)).toBeCloseTo(META_LOGO_WIDTH / 10, 6)
      expect(cropW / cropH).toBeCloseTo(aspect, 6)
    }
    for (let s = 1; s <= 4; s++) {
      const L = mergedLayout(s, 16 / 9)
      expect(L.cropName).toBe(FIXED_SUNRISE_CROPS[s - 1].name)
    }
  })

  it('produces healthy sweeping dynamic range across all 100 Shuffle seeds and all 4 standard formats (no empty or flat frames)', () => {
    for (let seed = 1; seed <= 100; seed++) {
      for (const aspect of ASPECTS) {
        const m = cropMetrics(seed, aspect)
        const lightSpan = m.lightRange[1] - m.lightRange[0]
        const darkSpan = m.darkRange[1] - m.darkRange[0]
        expect(lightSpan, `seed ${seed} aspect ${aspect.toFixed(2)} lightSpan`).toBeGreaterThanOrEqual(0.35)
        expect(darkSpan, `seed ${seed} aspect ${aspect.toFixed(2)} darkSpan`).toBeGreaterThanOrEqual(0.25)
      }
    }
  })

  it('keeps the focal light inside the frame for every seed and aspect', () => {
    for (const seed of SEEDS)
      for (const aspect of [16 / 9, 9 / 16]) {
        const { params } = composeMerged({ pack: PACKS[0], controls: CONTROLS, seed, aspect })
        const parts = mergedParts(params, aspect)
        const horizon = parts.find((part) => part.kind === 'horizon')
        if (horizon?.kind !== 'horizon' || !horizon.light) throw new Error('no focal light')
        for (const v of horizon.light) expect(v, `s${seed} ${aspect.toFixed(2)}`).toBeGreaterThanOrEqual(-0.02)
        for (const v of horizon.light) expect(v, `s${seed} ${aspect.toFixed(2)}`).toBeLessThanOrEqual(1.02)
      }
  })

  it('uses Contour-style dragging: keeps the 10:1 symbol crop anchored while short/medium/full drags grow glow coverage smoothly', () => {
    const shortDrag = { from: [0.58, 0.68] as [number, number], to: [0.50, 0.58] as [number, number] }
    const medDrag = { from: [0.58, 0.68] as [number, number], to: [0.34, 0.34] as [number, number] }
    const fullDrag = { from: [0.58, 0.68] as [number, number], to: [0.06, 0.06] as [number, number] }

    const base = mergedLayout(1, 16 / 9)
    for (const drag of [shortDrag, medDrag, fullDrag]) {
      const dragged = mergedLayout(1, 16 / 9, drag)
      // Symbol crop stays strictly anchored in place.
      expect(dragged.center).toEqual(base.center)
      expect(dragged.cropSize).toEqual(base.cropSize)
      expect(dragged.rotate).toBe(base.rotate)
      expect(dragged.flip).toBe(base.flip)
    }

    // Coverage rises monotonically from short -> medium -> full drag.
    const meanField = (drag?: typeof shortDrag) => {
      const { params } = composeMerged({ pack: PACKS[0], controls: { ...CONTROLS, drag }, seed: 1, aspect: 16 / 9 })
      const { place } = mergedBands(params, 16 / 9, 32, 18)
      return place.reduce((a, b) => a + b, 0) / place.length
    }
    const sMean = meanField(shortDrag)
    const mMean = meanField(medDrag)
    const fMean = meanField(fullDrag)
    const uMean = meanField(undefined)
    expect(sMean).toBeGreaterThan(0.03)
    expect(mMean).toBeGreaterThan(sMean)
    expect(fMean).toBeGreaterThan(mMean)
    expect(Math.abs(fMean - uMean)).toBeLessThan(0.08)
  })

  it('moves the field only a little under a few pixels of drag and never depends on the mix', () => {
    const base = mergedBands(composeMerged({ pack: PACKS[0], controls: { ...CONTROLS, drag: SAMPLE_DRAG }, seed: 1, aspect: 16 / 9 }).params, 16 / 9, 32, 18)
    for (let k = -4; k <= 4; k++) {
      const drag = { from: [SAMPLE_DRAG.from[0] + 0.004 * k, SAMPLE_DRAG.from[1]] as [number, number], to: [SAMPLE_DRAG.to[0] + 0.004 * k, SAMPLE_DRAG.to[1]] as [number, number] }
      const moved = mergedBands(composeMerged({ pack: PACKS[0], controls: { ...CONTROLS, drag }, seed: 1, aspect: 16 / 9 }).params, 16 / 9, 32, 18)
      let most = 0
      for (let i = 0; i < base.place.length; i++) most = Math.max(most, Math.abs(moved.place[i] - base.place[i]))
      expect(most).toBeLessThan(0.03 * Math.abs(k) + 1e-6)
    }
    const noBlue = composeMerged({ pack: PACKS[1], controls: { ...CONTROLS, drag: SAMPLE_DRAG }, seed: 1, aspect: 16 / 9, mix: setMetaBlue(PACKS[1], defaultMix(PACKS[1]), false).shares })
    expect(Array.from(mergedBands(noBlue.params, 16 / 9, 32, 18).place)).toEqual(Array.from(base.place))
  })
})
