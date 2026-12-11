import { describe, expect, it } from 'vitest'
import { getPack } from '@/light'
import { COLOR_DESIGN_PACK } from '@/light/color/stage'
import { washesBothSides } from '@/light/recipes/contour/mergedCompose'
import { mergedLayout } from '@/light/recipes/sunset/merged'
import { buildScene, clampDrag, FIXED_CONTROLS, lightPlace, MIN_DRAG_LENGTH, POINT_REACH, toolControls, type LightDrag } from './controls'
import {
  cubicBezier,
  defaultLine,
  easedProgress,
  easeInOut,
  lineAt,
  MOTION_FPS,
  MOTION_FRAMES,
  motionFrames,
  MOTION_HOLD_SECONDS,
  MOTION_SECONDS,
  MOTION_START,
  motionLine,
  startShare,
} from './motion'
import { MOOD_LOOKS } from './state'

const lengthOf = (line: LightDrag) => Math.hypot(line.to[0] - line.from[0], line.to[1] - line.from[1])
const angleOf = (line: LightDrag) => Math.atan2(line.to[1] - line.from[1], line.to[0] - line.from[0])

describe('timing', () => {
  it('grows for 4 s and holds 1 s at 30 frames a second, as the clips do', () => {
    expect(MOTION_SECONDS).toBe(4)
    expect(MOTION_HOLD_SECONDS).toBe(1)
    expect(MOTION_FPS).toBe(30)
    expect(MOTION_START).toBe(0.05)
    expect(MOTION_FRAMES).toBe(150)
  })

  it('eases in and out like Figma: slow at both ends, half way at half time, symmetric', () => {
    expect(easeInOut(0)).toBe(0)
    expect(easeInOut(1)).toBe(1)
    expect(easeInOut(0.5)).toBeCloseTo(0.5, 6)
    expect(easeInOut(0.1)).toBeLessThan(0.05)
    expect(easeInOut(0.9)).toBeGreaterThan(0.95)
    for (const t of [0.05, 0.2, 0.35, 0.45]) expect(easeInOut(t) + easeInOut(1 - t)).toBeCloseTo(1, 6)
    let last = 0
    for (let i = 1; i <= 100; i++) {
      const value = easeInOut(i / 100)
      expect(value).toBeGreaterThanOrEqual(last)
      last = value
    }
  })

  it('a linear curve gives the time itself', () => {
    const linear = cubicBezier(0, 0, 1, 1)
    for (const t of [0, 0.13, 0.5, 0.77, 1]) expect(linear(t)).toBeCloseTo(t, 6)
  })

  it('takes the progress from the time: none at the start, half at 2 s, all from 4 s on', () => {
    expect(easedProgress(0)).toBe(0)
    expect(easedProgress(2)).toBeCloseTo(0.5, 6)
    expect(easedProgress(4)).toBe(1)
    expect(easedProgress(4.5)).toBe(1)
    // The video's frame 119 is the last of the growth and frame 120 the first at the full line.
    expect(easedProgress(119 / MOTION_FPS)).toBeLessThan(1)
    expect(easedProgress(120 / MOTION_FPS)).toBe(1)
  })

  it('supports custom reveal duration and frame counts for variable clip durations', () => {
    expect(easedProgress(0, 2.4)).toBe(0)
    expect(easedProgress(1.2, 2.4)).toBeCloseTo(0.5, 6)
    expect(easedProgress(2.4, 2.4)).toBe(1)
    expect(easedProgress(3, 2.4)).toBe(1)
    expect(motionFrames(5)).toBe(150)
    expect(motionFrames(3)).toBe(90)
    expect(motionFrames(2.5)).toBe(75)
    expect(motionFrames(8)).toBe(240)
  })
})

describe('the growing line', () => {
  const line: LightDrag = { from: [0.2, 0.7], to: [0.9, 0.15] }

  it('keeps its start and direction and only its end moves', () => {
    for (const share of [0.05, 0.3, 0.77]) {
      const at = lineAt(line, share)
      expect(at.from).toEqual(line.from)
      expect(angleOf(at)).toBeCloseTo(angleOf(line), 12)
      expect(lengthOf(at)).toBeCloseTo(share * lengthOf(line), 12)
    }
  })

  it('is the line itself at its full length', () => {
    expect(lineAt(line, 1)).toBe(line)
  })

  it("keeps its end off the tool's 0.001 steps, which made short lines turn from frame to frame", () => {
    const at = lineAt(line, 0.0503)
    expect(at.to[0]).not.toBe(Math.round(at.to[0] * 1000) / 1000)
    expect(angleOf(at)).toBeCloseTo(angleOf(line), 12)
  })

  it('starts at 5% of the line, or longer on a line too short for 5% of it to count as a line', () => {
    expect(startShare(line)).toBe(MOTION_START)
    const short: LightDrag = { from: [0.5, 0.5], to: [0.53, 0.5] }
    const start = startShare(short)
    expect(start).toBeGreaterThan(MOTION_START)
    expect(lengthOf(lineAt(short, start))).toBeGreaterThanOrEqual(MIN_DRAG_LENGTH)
    expect(startShare({ from: [0.5, 0.5], to: [0.5005, 0.5] })).toBe(1)
  })
})

describe('the default line', () => {
  const formats = [16 / 9, 9 / 16, 1, 4 / 5]
  const seeds = [1, 2, 3, 4, 5, 16, 37]

  it('stays within the drag\'s reach, on the tool\'s 0.001 steps, and is long enough to grow', () => {
    for (const look of Object.values(MOOD_LOOKS))
      for (const aspect of formats)
        for (const seed of seeds) {
          const line = defaultLine(look, seed, aspect)
          expect(clampDrag(line), `${look} seed ${seed} aspect ${aspect.toFixed(2)}`).toEqual(line)
          for (const v of [...line.from, ...line.to]) {
            expect(v).toBeGreaterThanOrEqual(-POINT_REACH)
            expect(v).toBeLessThanOrEqual(1 + POINT_REACH)
          }
          const shorts = aspect >= 1 ? [aspect, 1] : [1, 1 / aspect]
          expect(Math.hypot((line.to[0] - line.from[0]) * shorts[0], (line.to[1] - line.from[1]) * shorts[1])).toBeGreaterThan(0.3)
        }
  })

  it("Sunrise: from the seed's own light up its own sky, past the far edge", () => {
    for (const seed of seeds) {
      const aspect = 16 / 9
      const { sun, up } = mergedLayout(seed, aspect)
      const line = defaultLine(MOOD_LOOKS.sunset, seed, aspect)
      expect(line.from[0]).toBeCloseTo(sun[0] / aspect + 0.5, 2)
      expect(line.from[1]).toBeCloseTo(sun[1] + 0.5, 2)
      const way = [(line.to[0] - line.from[0]) * aspect, line.to[1] - line.from[1]]
      const length = Math.hypot(way[0], way[1])
      expect(way[0] / length).toBeCloseTo(up[0], 2)
      expect(way[1] / length).toBeCloseTo(up[1], 2)
    }
  })

  it("Contour: from the seed's own light straight out from its edge, to the side its glow is on (a wash: along its edge), and the light stays near its place under it", () => {
    const design = getPack(COLOR_DESIGN_PACK)
    expect(washesBothSides(9) && washesBothSides(18) && !washesBothSides(8)).toBe(true)
    for (const aspect of formats)
      for (const seed of [...seeds, 9, 18]) {
        const name = `seed ${seed} aspect ${aspect.toFixed(2)}`
        const shorts = aspect >= 1 ? [aspect, 1] : [1, 1 / aspect]
        const scene = buildScene(MOOD_LOOKS.contour, design, seed, { ...FIXED_CONTROLS.contour }, aspect)
        const home = lightPlace(scene, aspect)
        const face = scene.params.faceDir as number[]
        const line = defaultLine(MOOD_LOOKS.contour, seed, aspect)
        expect(home, name).not.toBeNull()
        expect(line.from[0], name).toBeCloseTo(home![0], 2)
        expect(line.from[1], name).toBeCloseTo(home![1], 2)
        const way = [(line.to[0] - line.from[0]) * shorts[0], (line.to[1] - line.from[1]) * shorts[1]]
        const length = Math.hypot(way[0], way[1])
        const facing = (way[0] * face[0] + way[1] * face[1]) / (length * Math.hypot(face[0], face[1]))
        if (washesBothSides(seed)) expect(Math.abs(facing), name).toBeLessThan(0.25)
        else {
          expect(facing, name).toBeGreaterThan(0.999)
          expect(length, name).toBeGreaterThan(0.499)
          expect(length, name).toBeLessThan(0.603)
        }
        const dragged = lightPlace(buildScene(MOOD_LOOKS.contour, design, seed, toolControls(MOOD_LOOKS.contour, design, seed, aspect, line), aspect), aspect)
        expect(Math.hypot((dragged![0] - home![0]) * shorts[0], (dragged![1] - home![1]) * shorts[1]), name).toBeLessThan(0.04)
      }
  })

  it("Rush: the seed's own run, so the full line draws the seed's own streaks", () => {
    const design = getPack(COLOR_DESIGN_PACK)
    for (const seed of seeds) {
      const aspect = 16 / 9
      const line = defaultLine(MOOD_LOOKS.rush, seed, aspect)
      const own = buildScene(MOOD_LOOKS.rush, design, seed, toolControls(MOOD_LOOKS.rush, design, seed, aspect), aspect).params.run as number[]
      const dragged = buildScene(MOOD_LOOKS.rush, design, seed, toolControls(MOOD_LOOKS.rush, design, seed, aspect, line), aspect).params.run as number[]
      expect(dragged[0]).toBeCloseTo(own[0], 2)
      expect(dragged[1]).toBeCloseTo(own[1], 2)
      expect(Math.cos(dragged[2])).toBeCloseTo(Math.cos(own[2]), 2)
      expect(Math.sin(dragged[2])).toBeCloseTo(Math.sin(own[2]), 2)
    }
  })

  it('a dragged line wins over the default line', () => {
    const drag: LightDrag = { from: [0.1, 0.2], to: [0.3, 0.4] }
    expect(motionLine(MOOD_LOOKS.sunset, 1, 16 / 9, drag)).toBe(drag)
    expect(motionLine(MOOD_LOOKS.sunset, 1, 16 / 9, undefined)).toEqual(defaultLine(MOOD_LOOKS.sunset, 1, 16 / 9))
  })
})
