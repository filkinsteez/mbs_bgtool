import { describe, expect, it } from 'vitest'
import type { Scene } from '@/light'
import type { LightDrag } from './controls'
import { lineAt } from './motion'
import { evenPace, keepPace, keptPace, labThumb, meanChange, measurePace, paceFrom, paceKey, paceLengths, paceSize, PACE_STEPS, shareAt, type DrawPixels } from './motionPace'

/** An RGBA8 frame of one grey. */
const grey = (value: number, width: number, height: number) => new Uint8Array(width * height * 4).fill(value)

describe('pace', () => {
  it('draws the line at 49 lengths from its start to its full length', () => {
    const lengths = paceLengths(0.05)
    expect(lengths).toHaveLength(PACE_STEPS + 1)
    expect(PACE_STEPS).toBe(48)
    expect(lengths[0]).toBe(0.05)
    expect(lengths[lengths.length - 1]).toBeCloseTo(1, 12)
  })

  it('runs from the start share to the full line, never back', () => {
    const shares = paceLengths(0.05, 8)
    const pace = paceFrom(shares, [0.01, 0.02, 0, 0.05, 0.01, 0.03, 0.02, 0.01])
    expect(shareAt(pace, 0)).toBe(0.05)
    expect(shareAt(pace, 1)).toBeCloseTo(1, 12)
    let last = 0
    for (let i = 0; i <= 100; i++) {
      const share = shareAt(pace, i / 100)
      expect(share).toBeGreaterThanOrEqual(last)
      last = share
    }
  })

  it('moves the line fast where a longer line changes the picture little and slowly where it changes it most', () => {
    // As Sunrise does: the picture changes only once the line's end is past most of its length.
    const shares = paceLengths(0.05, 20)
    const changes = shares.slice(1).map((share) => (share > 0.8 ? 1 : 0))
    const pace = paceFrom(shares, changes)
    // Half the change is past by half the eased progress, so half way the line is well into its last fifth.
    expect(shareAt(pace, 0.5)).toBeGreaterThan(0.85)
    // The flat part, up to the step from 0.7625 to 0.81, is crossed in under a tenth of the progress, but never in no time.
    expect(shareAt(pace, 0.1)).toBeGreaterThan(0.7625)
    expect(shareAt(pace, 0.001)).toBeLessThan(0.2)
  })

  it('moves the line evenly when every length changes the picture alike', () => {
    const shares = paceLengths(0.05, 10)
    const pace = paceFrom(shares, Array(10).fill(0.02))
    for (const e of [0.1, 0.4, 0.65]) expect(shareAt(pace, e)).toBeCloseTo(0.05 + 0.95 * e, 9)
    expect(shareAt(evenPace(0.05), 0.4)).toBeCloseTo(0.05 + 0.95 * 0.4, 12)
  })

  it('needs one change for each two neighbouring lengths', () => {
    expect(() => paceFrom([0.1, 0.5, 1], [0.1])).toThrow()
  })

  it('has a continuous slope across measured knots instead of jumping at step boundaries', () => {
    const shares = paceLengths(0.05, 12)
    const pace = paceFrom(shares, [0.01, 0.01, 0.02, 0.06, 0.12, 0.08, 0.05, 0.04, 0.03, 0.02, 0.02, 0.01])
    const eps = 1e-4
    const total = pace.done[pace.done.length - 1]
    for (let k = 1; k < pace.done.length - 1; k++) {
      const e = pace.done[k] / total
      const leftSlope = (shareAt(pace, e) - shareAt(pace, e - eps)) / eps
      const rightSlope = (shareAt(pace, e + eps) - shareAt(pace, e)) / eps
      expect(Math.abs(rightSlope - leftSlope)).toBeLessThan(0.05 * Math.max(leftSlope, rightSlope, 1))
    }
  })
})

describe('measuring the change', () => {
  it('draws at 160 px on the long side in the frame\'s shape', () => {
    expect(paceSize(16 / 9)).toEqual({ width: 160, height: 90 })
    expect(paceSize(9 / 16)).toEqual({ width: 90, height: 160 })
    expect(paceSize(1)).toEqual({ width: 160, height: 160 })
  })

  it('finds no change between equal frames and a change of 1 between black and white', () => {
    const black = labThumb(grey(0, 160, 90), 160, 90)
    const white = labThumb(grey(255, 160, 90), 160, 90)
    expect(black).toHaveLength(160 * 90 * 3)
    expect(meanChange(black, labThumb(grey(0, 160, 90), 160, 90))).toBe(0)
    expect(meanChange(black, white)).toBeCloseTo(1, 3)
  })

  it('averages a larger frame down to 160 px on its long side, in linear light', () => {
    const big = grey(0, 320, 180)
    // Every other pixel white: the average is half the light, not half the code value.
    for (let p = 0; p < 320 * 180; p += 2) big.fill(255, 4 * p, 4 * p + 3)
    const thumb = labThumb(big, 320, 180)
    expect(thumb).toHaveLength(160 * 90 * 3)
    const halfLight = labThumb(grey(188, 160, 90), 160, 90)
    expect(Math.abs(thumb[0] - halfLight[0])).toBeLessThan(0.01)
  })

  it('times the line by where a drawn picture changes', async () => {
    const line: LightDrag = { from: [0.5, 1], to: [0.5, 0] }
    // A stand-in look: the picture brightens only while the line's end crosses the top fifth of the frame.
    const sceneAt = (at: LightDrag) => ({ end: at.to[1] }) as unknown as Scene
    const draw: DrawPixels = async (scene, width, height) => {
      const end = (scene as unknown as { end: number }).end
      return grey(Math.round(255 * Math.min(1, Math.max(0, (0.2 - end) / 0.2))), width, height)
    }
    const drawn: number[] = []
    const pace = await measurePace({ sceneAt, line, start: 0.05, aspect: 16 / 9 }, draw, { onProgress: (done) => drawn.push(done) })
    expect(drawn).toHaveLength(PACE_STEPS + 1)
    expect(drawn[drawn.length - 1]).toBe(1)
    expect(lineAt(line, shareAt(pace, 0.5)).to[1]).toBeLessThan(0.2)
    expect(lineAt(line, shareAt(pace, 0.5)).to[1]).toBeGreaterThan(0)
  })

  it('stops when its signal is aborted', async () => {
    const controller = new AbortController()
    let draws = 0
    const draw: DrawPixels = async (_scene, width, height) => {
      if (++draws === 3) controller.abort()
      return grey(0, width, height)
    }
    const line: LightDrag = { from: [0, 0], to: [1, 1] }
    await expect(measurePace({ sceneAt: () => ({}) as Scene, line, start: 0.05, aspect: 1 }, draw, { signal: controller.signal })).rejects.toMatchObject({ name: 'AbortError' })
    expect(draws).toBe(3)
  })

  it('keeps the last 16 paces by look, line and start', () => {
    const line: LightDrag = { from: [0.1, 0.2], to: [0.3, 0.4] }
    const first = paceKey('test-keep|0', line, 0.05)
    expect(paceKey('test-keep|0', line, 0.05)).toBe(first)
    expect(paceKey('test-keep|0', line, 0.1)).not.toBe(first)
    keepPace(first, evenPace(0.05))
    expect(keptPace(first)).toEqual(evenPace(0.05))
    for (let i = 1; i <= 16; i++) keepPace(paceKey(`test-keep|${i}`, line, 0.05), evenPace(0.05))
    expect(keptPace(first)).toBeUndefined()
    expect(keptPace(paceKey('test-keep|16', line, 0.05))).toBeDefined()
  })
})
