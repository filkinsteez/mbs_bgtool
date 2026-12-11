import { describe, expect, it } from 'vitest'
import {
  buildArtDirectionCandidates,
  measureRegionContrast,
  resolveArtDirection,
  resolveCandidateStates,
  resolveRegion,
  resolveTextColor,
  scoreCandidate,
} from './artDirection'
import { makeLink } from './links'

function solidImage(width: number, height: number, rgb: (x: number, y: number) => [number, number, number]): Uint8Array {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = rgb(x, y)
      const i = (y * width + x) * 4
      data[i] = r
      data[i + 1] = g
      data[i + 2] = b
      data[i + 3] = 255
    }
  }
  return data
}

describe('art direction and WCAG contrast measurement', () => {
  it('resolve named regions and custom normalized rects, rejecting invalid inputs', () => {
    expect(resolveRegion('left-third')).toEqual({
      label: 'left-third',
      rect: { x: 0, y: 0, width: 1 / 3, height: 1 },
    })
    expect(resolveRegion('Top Right').label).toBe('top-right')
    expect(resolveRegion({ x: 0.1, y: 0.2, width: 0.4, height: 0.3 }).rect).toEqual({ x: 0.1, y: 0.2, width: 0.4, height: 0.3 })
    expect(() => resolveRegion('diagonal-corner')).toThrow(/Valid named regions are/)
    expect(() => resolveRegion({ x: 0.8, y: 0, width: 0.5, height: 0.5 })).toThrow(/must fit within 0..1/)
  })

  it('resolve text colors and reject invalid colors', () => {
    expect(resolveTextColor('white')).toBe('#FFFFFF')
    expect(resolveTextColor('black')).toBe('#000000')
    expect(resolveTextColor('#0064e0')).toBe('#0064E0')
    expect(() => resolveTextColor('chartreuse')).toThrow(/Invalid textColor/)
  })

  it('measure WCAG contrast accurately across 16:9 and 9:16 regions', () => {
    // Dark left third (#000000), bright right two thirds (#FFFFFF) at both 16:9 and 9:16.
    for (const [width, height] of [
      [180, 100],
      [100, 180],
    ]) {
      const img = solidImage(width, height, (x) => (x < width / 3 ? [0, 0, 0] : [255, 255, 255]))
      const artLeft = resolveArtDirection({ region: 'left-third', textColor: 'white' })
      const left = measureRegionContrast(img, width, height, artLeft)
      expect(left.report.minContrast).toBe(21)
      expect(left.report.p10Contrast).toBe(21)
      expect(left.report.passesAAA).toBe(true)
      expect(left.frameLuminanceSpan).toBeCloseTo(1, 2)

      const artRight = resolveArtDirection({ region: 'right-third', textColor: 'white' })
      const right = measureRegionContrast(img, width, height, artRight)
      expect(right.report.medianContrast).toBe(1)
      expect(right.report.passesAALarge).toBe(false)
    }
  })

  it('keep p10Contrast resilient to isolated bright grain pixels while still reporting minContrast', () => {
    const width = 90
    const height = 90
    // 1% white speckles inside a dark left-third region
    const img = solidImage(width, height, (x, y) => ((x + y * 7) % 100 === 0 ? [255, 255, 255] : [18, 24, 34]))
    const art = resolveArtDirection({ region: 'left-third', textColor: 'white' })
    const { report } = measureRegionContrast(img, width, height, art)
    expect(report.minContrast).toBe(1)
    expect(report.p10Contrast).toBeGreaterThan(14)
    expect(report.passesAAA).toBe(true)
  })

  it('generate distinct placement candidates for Contour, Sunrise, and Rush without altering pack or format', () => {
    const art = resolveArtDirection({ region: 'left-third', textColor: 'white' })
    for (const mood of ['Contour', 'Sunrise', 'Rush'] as const) {
      const base = makeLink({ mood, pack: 'Atmospheric', format: '9:16', filter: 'Grain', strength: 0.3, seed: 8 }).state
      const patches = buildArtDirectionCandidates(base, art, 3)
      const resolved = resolveCandidateStates(base, patches)
      if (mood === 'Sunrise') {
        expect(resolved).toHaveLength(4)
        expect(resolved.map((candidate) => candidate.state.seed)).toEqual([1, 2, 3, 4])
      } else {
        expect(resolved.length).toBeGreaterThanOrEqual(5)
      }
      for (const candidate of resolved) {
        expect(candidate.state.pack).toBe('atmospheric')
        expect(candidate.state.format).toBe('9:16')
        expect(candidate.state.filter).toBe('grain')
        expect(candidate.state.strength).toBe(0.3)
        if (mood === 'Sunrise') expect(candidate.state.drag).toBeUndefined()
      }
    }
  })

  it('prefer passing readable candidates that also keep frame dynamic range', () => {
    const art = resolveArtDirection({ region: 'left-third', textColor: 'white', minContrast: 4.5 })
    const flatBlack = measureRegionContrast(solidImage(60, 60, () => [0, 0, 0]), 60, 60, art)
    const richDarkLeft = measureRegionContrast(
      solidImage(60, 60, (x) => (x < 25 ? [16, 22, 32] : [90, 150, 230])),
      60,
      60,
      art,
    )
    const poorContrast = measureRegionContrast(solidImage(60, 60, () => [220, 225, 235]), 60, 60, art)

    const richScore = scoreCandidate(richDarkLeft.report, richDarkLeft.frameLuminanceSpan, art.minContrast)
    const flatScore = scoreCandidate(flatBlack.report, flatBlack.frameLuminanceSpan, art.minContrast)
    const poorScore = scoreCandidate(poorContrast.report, poorContrast.frameLuminanceSpan, art.minContrast)
    expect(richScore).toBeGreaterThan(flatScore)
    expect(flatScore).toBeGreaterThan(poorScore)
  })
})
