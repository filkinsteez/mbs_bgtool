import { describe, expect, it } from 'vitest'
import * as lightModeMod from '@/light/color/lightMode'
import * as mixMod from '@/light/color/mix'
import { getPack, hueOrder, type PackId } from '@/light/color/packs'
import { FORMAT_SIZES } from '@/light/engine/frame'
import {
  activeSwatchesForMix,
  buildEvalCases,
  bytesToHex,
  DEFAULT_THRESHOLD,
  deltaEOk,
  formatMarkdownSummary,
  formatTerminalReport,
  hexToBytes,
  hexToOklab,
  maxChannelDelta,
  measureFrameHexHits,
  parseFormatSpec,
  parseModes,
  parseMoods,
  parsePacks,
  parseSeeds,
  renderDimensions,
  resolveMixSpec,
  summarizeFrames,
} from '../scripts/light/lib/hex-eval.mjs'

function makeFrame(width: number, height: number, fillHex: string, patches: Array<{ x0: number; y0: number; x1: number; y1: number; hex: string }> = []) {
  const buf = new Uint8Array(width * height * 4)
  const [fr, fg, fb] = hexToBytes(fillHex)
  for (let p = 0; p < width * height; p++) {
    buf[p * 4] = fr
    buf[p * 4 + 1] = fg
    buf[p * 4 + 2] = fb
    buf[p * 4 + 3] = 255
  }
  for (const patch of patches) {
    const [r, g, b] = hexToBytes(patch.hex)
    for (let y = patch.y0; y < patch.y1; y++) {
      for (let x = patch.x0; x < patch.x1; x++) {
        const o = (y * width + x) * 4
        buf[o] = r
        buf[o + 1] = g
        buf[o + 2] = b
      }
    }
  }
  return buf
}

describe('hex-eval pixel metrics', () => {
  it('detects exact swatch hits across a multi-color frame', () => {
    const frame = makeFrame(100, 100, '#0064E0', [
      { x0: 0, y0: 0, x1: 20, y1: 100, hex: '#25C8EE' },
      { x0: 80, y0: 0, x1: 100, y1: 100, hex: '#FFD61E' },
    ])
    const res = measureFrameHexHits(frame, 100, 100, [
      { name: 'Meta Blue', hex: '#0064E0', share: 0.6 },
      { name: 'Cyan', hex: '#25C8EE', share: 0.2 },
      { name: 'Yellow', hex: '#FFD61E', share: 0.2 },
    ])
    expect(res.pass).toBe(true)
    expect(res.worstDeltaE).toBe(0)
    for (const s of res.swatches) {
      expect(s.nearestHex).toBe(s.hex)
      expect(s.p01Hex).toBe(s.hex)
      expect(s.minDeltaE).toBe(0)
      expect(s.p01DeltaE).toBe(0)
      expect(s.maxChannelDelta).toBe(0)
      expect(s.pass).toBe(true)
    }
    expect(res.swatches[0].pctWithin04).toBe(60)
    expect(res.swatches[1].pctWithin04).toBe(20)
    expect(res.swatches[2].pctWithin04).toBe(20)
  })

  it('prevents a single stray pixel from faking a PASS via p0.1% quantile', () => {
    // 100x100 = 10,000 lit pixels -> p0.1% sample size is 10 pixels.
    // Put only 1 exact Yellow pixel in a field of Meta Blue.
    const frame = makeFrame(100, 100, '#0064E0', [{ x0: 0, y0: 0, x1: 1, y1: 1, hex: '#FFD61E' }])
    const res = measureFrameHexHits(frame, 100, 100, [
      { name: 'Meta Blue', hex: '#0064E0', share: 0.85 },
      { name: 'Yellow', hex: '#FFD61E', share: 0.15 },
    ])
    expect(res.pass).toBe(false)
    const yellow = res.swatches[1]
    expect(yellow.nearestHex).toBe('#FFD61E')
    expect(yellow.minDeltaE).toBe(0)
    expect(yellow.p01Hex).toBe('#0064E0')
    expect(yellow.p01DeltaE).toBeGreaterThan(0.3)
    expect(yellow.pass).toBe(false)
  })

  it('passes once a visible region (>= 0.1% of lit pixels) hits the swatch', () => {
    // 100x100 = 10,000 pixels -> 10 exact pixels meet the 0.1% threshold.
    const frame = makeFrame(100, 100, '#0064E0', [{ x0: 0, y0: 0, x1: 10, y1: 1, hex: '#FFD61E' }])
    const res = measureFrameHexHits(frame, 100, 100, [
      { name: 'Meta Blue', hex: '#0064E0', share: 0.85 },
      { name: 'Yellow', hex: '#FFD61E', share: 0.15 },
    ])
    expect(res.pass).toBe(true)
    expect(res.swatches[1].p01DeltaE).toBe(0)
  })

  it('ignores pure black dark-room background when computing lit sample count', () => {
    // 90% pure black background (like a dark Contour frame), 10% lit (1,000 pixels -> p0.1% = 10 px min).
    const frame = makeFrame(100, 100, '#000000', [
      { x0: 0, y0: 0, x1: 99, y1: 10, hex: '#0064E0' },
      { x0: 99, y0: 0, x1: 100, y1: 10, hex: '#FF4F00' },
    ])
    const res = measureFrameHexHits(frame, 100, 100, [
      { name: 'Meta Blue', hex: '#0064E0', share: 0.85 },
      { name: 'Orange-red', hex: '#FF4F00', share: 0.15 },
    ])
    expect(res.litPixels).toBe(1000)
    expect(res.litFraction).toBe(0.1)
    expect(res.samplePixels).toBe(10)
    expect(res.pass).toBe(true)
    expect(res.swatches[1].pctWithin04).toBe(0.1)
  })

  it('flags muted or shifted colors honestly against the default threshold', () => {
    // Muted tan-grey instead of vivid Orange-red #FF4F00
    const frame = makeFrame(40, 40, '#B06A4A')
    const res = measureFrameHexHits(frame, 40, 40, [{ name: 'Orange-red', hex: '#FF4F00', share: 1 }])
    expect(res.pass).toBe(false)
    expect(res.swatches[0].p01DeltaE).toBeGreaterThan(DEFAULT_THRESHOLD)
    expect(res.swatches[0].maxChannelDelta).toBe(maxChannelDelta(hexToBytes('#FF4F00'), hexToBytes('#B06A4A')))
    expect(deltaEOk(hexToOklab('#FF4F00'), hexToOklab('#B06A4A'))).toBeCloseTo(res.swatches[0].minDeltaE, 3)
    expect(bytesToHex(0, 100, 224)).toBe('#0064E0')
  })
})

describe('hex-eval CLI parsing and mix resolution', () => {
  it('parses moods, packs, modes, seeds, and formats', () => {
    expect(parseMoods(['sunrise', 'contour', 'rush'])).toEqual(['sunset.merged', 'contour.merged', 'rush.split'])
    expect(parsePacks(['bold', 'primary'])).toEqual(['bold', 'primary'])
    expect(parseModes('both')).toEqual(['dark', 'light'])
    expect(parseSeeds(['1-3', '8', '12'])).toEqual([1, 2, 3, 8, 12])
    expect(parseFormatSpec('16x9', FORMAT_SIZES).id).toBe('16:9')
    expect(parseFormatSpec('iphone-16', FORMAT_SIZES).id).toBe('iphone-16')
    expect(renderDimensions(16 / 9, 480)).toEqual({ width: 480, height: 270 })
    expect(renderDimensions(9 / 16, 480)).toEqual({ width: 270, height: 480 })
    expect(() => parseMoods(['bogus'])).toThrow()
    expect(() => parsePacks(['bogus'])).toThrow()
    expect(() => parseModes('sepia')).toThrow()
  })

  it('builds the default 60-frame matrix (4 packs dark + primary/atmospheric light)', () => {
    const cases = buildEvalCases({
      moods: parseMoods([]),
      packs: parsePacks([]),
      modes: parseModes('both'),
      seedsOverride: null,
      hasLightMode: (id: PackId) => lightModeMod.hasLightMode(getPack(id)),
    })
    // Sunrise: 4 seeds x 6 pack-modes = 24; Contour: 4 seeds x 6 = 24; Rush: 2 seeds x 6 = 12 -> 60 total.
    expect(cases).toHaveLength(60)
    expect(cases.filter((c) => c.mode === 'light').map((c) => c.packId)).toSatisfy((ids: string[]) =>
      ids.every((id) => id === 'primary' || id === 'atmospheric'),
    )
    expect(cases.find((c) => c.mood === 'sunset.merged' && c.seed === 1)?.seedLabel).toBe('Arch')
    expect(cases.find((c) => c.mood === 'contour.merged' && c.seed === 27)?.seedLabel).toBe('Wash')
  })

  it('resolves custom mixes and excludes 0% swatches (such as White/Ice in Light mode)', () => {
    const primary = getPack('primary')
    const lightDefault = resolveMixSpec(primary, 'default', true, mixMod, lightModeMod)
    const lightSwatches = activeSwatchesForMix(primary, lightDefault, hueOrder(primary))
    expect(lightSwatches.map((s: { name: string }) => s.name)).toEqual(['Meta Blue', 'Near-black'])

    const custom = resolveMixSpec(primary, 'meta-blue:50,near-black:50', false, mixMod, lightModeMod)
    const customSwatches = activeSwatchesForMix(primary, custom, hueOrder(primary))
    expect(customSwatches.map((s: { name: string }) => s.name)).toEqual(['Meta Blue', 'Near-black'])
    expect(customSwatches[0].share).toBeCloseTo(0.5)
    expect(customSwatches[1].share).toBeCloseTo(0.5)

    const bold = getPack('bold')
    const singleOverride = resolveMixSpec(bold, 'teal:0.6', false, mixMod, lightModeMod)
    expect(singleOverride.shares[1]).toBeCloseTo(0.6)

    expect(() => resolveMixSpec(primary, 'cyan:50,meta-blue:50', false, mixMod, lightModeMod)).toThrow()
  })

  it('formats terminal and Markdown summaries cleanly', () => {
    const frame = makeFrame(40, 40, '#0064E0', [{ x0: 0, y0: 0, x1: 20, y1: 40, hex: '#FFFFFF' }])
    const metrics = measureFrameHexHits(frame, 40, 40, [
      { name: 'White', hex: '#FFFFFF', share: 0.5 },
      { name: 'Meta Blue', hex: '#0064E0', share: 0.5 },
    ])
    const summary = summarizeFrames(
      [{ id: 'sunset-merged-primary-dark-s1', mood: 'sunset.merged', pack: 'primary', packName: 'Primary', mode: 'dark', seed: 1, seedLabel: 'Arch', renderMs: 12, ...metrics }],
      { format: '16:9', exportSize: { width: 3840, height: 2160 }, renderSize: { width: 480, height: 270 }, mix: 'default', threshold: DEFAULT_THRESHOLD, elapsedSeconds: 1.2, generatedAt: '2026-12-14T00:00:00.000Z' },
    )
    expect(summary.totals.pass).toBe(true)
    expect(formatTerminalReport(summary)).toContain('Sunrise · Primary (Dark) — PASS')
    expect(formatMarkdownSummary(summary)).toContain('# Hex eval')
  })
})
