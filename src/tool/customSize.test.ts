import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { EXPORT_FORMATS, FORMAT_SIZES, frameAspect, type FrameSize } from '@/light'
import { PIXEL_FILTER, pixelBaseGrid } from '@/light/engine/filters/pixel'
import { MAX_SOURCE_SIDE } from '@/light/engine/output'
import { clampSide, clampSize, parseSize, RATIO_MAX, readSide, SIDE_MAX, SIDE_MIN, sideRange, sizeLabel, sizeName } from './customSize'
import { SizeFields } from './SizeFields'

const size = (width: number, height: number): FrameSize => ({ width, height })
const within = ({ width, height }: FrameSize) =>
  Number.isInteger(width) &&
  Number.isInteger(height) &&
  Math.min(width, height) >= SIDE_MIN &&
  Math.max(width, height) <= SIDE_MAX &&
  Math.max(width, height) <= RATIO_MAX * Math.min(width, height)

/** The largest and smallest sizes at the limits, wide, tall and square. */
const EXTREMES = [size(3840, 960), size(960, 3840), size(3840, 3840), size(256, 64), size(64, 256), size(64, 64)]

describe('custom size limits', () => {
  it('are 64 to 3840 px a side, with the long side at most 4 times the short side', () => {
    expect([SIDE_MIN, SIDE_MAX, RATIO_MAX]).toEqual([64, 3840, 4])
    for (const extreme of EXTREMES) expect(within(extreme), sizeName(extreme)).toBe(true)
    for (const format of EXPORT_FORMATS) expect(within(FORMAT_SIZES[format]), format).toBe(true)
  })
})

describe('custom size names', () => {
  it('write a size as the link does, 1200x628, and as the panel and history show it, 1200 × 628', () => {
    expect(sizeName(size(1200, 628))).toBe('1200x628')
    expect(sizeLabel(size(1200, 628))).toBe('1200 × 628')
    expect(parseSize('1200x628')).toEqual(size(1200, 628))
    expect(parseSize('0064x064')).toEqual(size(64, 64))
  })

  it('read nothing else', () => {
    for (const value of ['', '1200', '1200x', 'x628', '1200X628', '1200x628x2', '-5x10', '12.5x10', ' 1200x628', '1200 x 628', '1,200x628']) {
      expect(parseSize(value), value).toBeUndefined()
    }
    expect(parseSize(undefined)).toBeUndefined()
    expect(parseSize(1200)).toBeUndefined()
  })
})

describe('clamping a custom size', () => {
  it('keeps a size within the limits, and every format size', () => {
    for (const kept of [size(1200, 628), size(1080, 1080), ...EXTREMES]) expect(clampSize(kept)).toEqual(kept)
    for (const format of EXPORT_FORMATS) expect(clampSize(FORMAT_SIZES[format]), format).toEqual(FORMAT_SIZES[format])
  })

  it('brings each side to whole pixels from 64 to 3840', () => {
    expect(clampSize(size(10, 10))).toEqual(size(64, 64))
    expect(clampSize(size(0, 0))).toEqual(size(64, 64))
    expect(clampSize(size(5000, 4000))).toEqual(size(3840, 3840))
    expect(clampSize(size(1200.4, 627.6))).toEqual(size(1200, 628))
  })

  it('gives a size longer than 4 to 1 a longer short side', () => {
    expect(clampSize(size(3840, 100))).toEqual(size(3840, 960))
    expect(clampSize(size(100, 3840))).toEqual(size(960, 3840))
    expect(clampSize(size(9000, 1))).toEqual(size(3840, 960))
    expect(clampSize(size(257, 64))).toEqual(size(257, 65))
    expect(clampSize(size(1201, 300))).toEqual(size(1201, 301))
  })

  it('always gives a size within the limits, and keeps the size it gives', () => {
    const sides = [-50, 0, 1, 63.4, 64, 64.6, 100, 255, 256, 257, 628, 960, 1199.5, 1200, 2512, 3839.6, 3840, 3841, 99999]
    for (const width of sides) {
      for (const height of sides) {
        const clamped = clampSize(size(width, height))
        expect(within(clamped), `${width}x${height}`).toBe(true)
        expect(clampSize(clamped), `${width}x${height}`).toEqual(clamped)
      }
    }
  })
})

describe('a side next to the other', () => {
  it('runs from 64 to 3840 and within 4 to 1 of the other side', () => {
    expect(sideRange(3840)).toEqual([960, 3840])
    expect(sideRange(64)).toEqual([64, 256])
    expect(sideRange(628)).toEqual([157, 2512])
    expect(sideRange(1200)).toEqual([300, 3840])
  })

  it('snaps to the nearest whole pixel it can be', () => {
    expect(clampSide(5000, 628)).toBe(2512)
    expect(clampSide(10, 628)).toBe(157)
    expect(clampSide(1200.6, 628)).toBe(1201)
    expect(clampSide(1200, 628)).toBe(1200)
  })
})

describe('the Width and Height fields', () => {
  it('take a typed number as the nearest side it can be', () => {
    expect(readSide('1080', 1200, 628)).toBe(1080)
    expect(readSide('99999', 1200, 628)).toBe(2512)
    expect(readSide('3', 1200, 628)).toBe(157)
    expect(readSide('-20', 1200, 628)).toBe(157)
    expect(readSide('1200.5', 1000, 628)).toBe(1201)
    expect(readSide('5000', 1200, 3840)).toBe(3840)
    expect(readSide('10', 64, 64)).toBe(64)
  })

  it('read "1,200 px" as 1200', () => {
    for (const text of ['1,200 px', '1200px', ' 1200 ', '1200 PX', '1 200']) expect(readSide(text, 640, 628), text).toBe(1200)
  })

  it('go back to the side they had when empty or not a number', () => {
    for (const text of ['', '   ', 'abc', 'px', '12a', 'Infinity', 'NaN']) expect(readSide(text, 1200, 628), text).toBe(1200)
  })

  it('never let a side leave the limits, whatever the other side is', () => {
    for (const other of [64, 100, 628, 960, 1200, 3840]) {
      for (const text of ['', '0', '1', '64', '255', '1000', '3840', '3841', '100000', '-5']) {
        const side = readSide(text, clampSide(1000, other), other)
        expect(within(size(side, other)), `${text} next to ${other}`).toBe(true)
      }
    }
  })

  it('are two rows, Width and Height, each with its number and px', () => {
    const html = renderToStaticMarkup(createElement(SizeFields, { size: size(1200, 628), onChange: () => {} }))
    expect(html.match(/<label class="dialkit-text-control tool-size-row">/g)).toHaveLength(2)
    expect(html).toMatch(/<span class="dialkit-text-label">Width<\/span><input [^>]*value="1200"/)
    expect(html).toMatch(/<span class="dialkit-text-label">Height<\/span><input [^>]*value="628"/)
    expect(html).toContain('inputMode="numeric"')
    expect(html.match(/<span class="tool-size-unit" aria-hidden="true">px<\/span>/g)).toHaveLength(2)
  })
})

describe('Pixel at custom sizes', () => {
  const densities = Array.from({ length: 21 }, (_, k) => k / 20)
  const source = PIXEL_FILTER.source!

  it('fits its frame source within the limit at the longest and smallest sizes, with square cells', () => {
    for (const extreme of EXTREMES) {
      const frame = { ...extreme, seed: 1 }
      for (const density of densities) {
        for (const output of [{}, { pixelEven: 1 }]) {
          const { width, height } = source.size(frame, density, output)
          expect(Math.max(width, height), `${sizeName(extreme)} at ${density} ${JSON.stringify(output)}`).toBeLessThanOrEqual(MAX_SOURCE_SIDE)
        }
        const { across, down } = pixelBaseGrid(frame, density)
        expect(Math.abs(extreme.width / across / (extreme.height / down) - 1), `${sizeName(extreme)} at ${density}`).toBeLessThan(0.05)
      }
    }
  })

  it("gives a preview with the export's aspect the export's cells", () => {
    for (const exported of [...EXTREMES, size(1200, 628), size(1000, 563)]) {
      const aspect = frameAspect(exported.width, exported.height)
      for (const scale of [0.13, 0.25, 0.4]) {
        const preview = { width: Math.max(1, Math.round(exported.width * scale) + 1), height: Math.max(1, Math.round(exported.height * scale)), aspect }
        for (const density of [0, 0.37, 0.74, 1]) {
          expect(pixelBaseGrid(preview, density), `${sizeName(exported)} at ${density}`).toEqual(pixelBaseGrid(exported, density))
        }
      }
    }
  })
})
