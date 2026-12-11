import { describe, expect, it } from 'vitest'
import type { LightDrag } from './controls'
import { defaultLine, easedProgress, lineAt, MOTION_FPS, MOTION_FRAMES, MOTION_SECONDS, MOTION_START, motionLine, startShare } from './motion'
import { evenPace, paceFrom, paceLengths, shareAt, type Pace } from './motionPace'
import {
  clampDuration,
  clampTime,
  formatDuration,
  lineAtTime,
  MAX_DURATION,
  MIN_DURATION,
  readDuration,
  revealDuration,
  rulerTicks,
  secondsLabel,
  shareAtTime,
  stepTime,
  TIME_BIG_STEP,
  TIME_STEP,
  timeAtPoint,
  TIMELINE_SECONDS,
  timelineKey,
} from './motionTimeline'
import { MOOD_LOOKS, parseQuery } from './state'

const PATH: LightDrag = { from: [0.2, 0.9], to: [0.8, 0.1] }
const lengthOf = (line: LightDrag) => Math.hypot(line.to[0] - line.from[0], line.to[1] - line.from[1])
const angleOf = (line: LightDrag) => Math.atan2(line.to[1] - line.from[1], line.to[0] - line.from[0])
/** A pace like Sunrise's: the picture changes little over the first half of the lengths and a lot after. */
const PACE: Pace = paceFrom(paceLengths(MOTION_START, 4), [0.05, 0.1, 0.5, 0.35])

describe('the timeline', () => {
  it("is as long as Export video's clip: 4 s of growth, then 1 s of the whole path", () => {
    expect(TIMELINE_SECONDS).toBe(5)
    expect(TIMELINE_SECONDS * MOTION_FPS).toBe(MOTION_FRAMES)
  })

  it('reads the time to a tenth of a second, rounded down, so it reads the end only at the end', () => {
    expect(secondsLabel(0)).toBe('0.0 s')
    expect(secondsLabel(1.25)).toBe('1.2 s')
    expect(secondsLabel(2.3)).toBe('2.3 s')
    expect(secondsLabel(4.99)).toBe('4.9 s')
    expect(secondsLabel(TIMELINE_SECONDS)).toBe('5.0 s')
    expect(secondsLabel(-1)).toBe('0.0 s')
    expect(secondsLabel(9)).toBe('5.0 s')
  })

  it('keeps the playhead between the start and the end', () => {
    expect(clampTime(-0.5)).toBe(0)
    expect(clampTime(7)).toBe(TIMELINE_SECONDS)
    expect(clampTime(Number.NaN)).toBe(0)
    expect(clampTime(2.4)).toBe(2.4)
  })
})

describe('scrubbing', () => {
  it("takes the time from the pointer's place on the track, from 0 s at its left end to 5 s at its right end", () => {
    expect(timeAtPoint(100, 100, 500)).toBe(0)
    expect(timeAtPoint(350, 100, 500)).toBeCloseTo(2.5, 12)
    expect(timeAtPoint(600, 100, 500)).toBe(TIMELINE_SECONDS)
    expect(timeAtPoint(40, 100, 500)).toBe(0)
    expect(timeAtPoint(900, 100, 500)).toBe(TIMELINE_SECONDS)
  })

  it("shows the light's line at that moment: 5% of the path at 0 s, the whole path from 4 s, rising in between", () => {
    expect(shareAtTime(PACE, 0)).toBe(MOTION_START)
    expect(lineAtTime(PATH, PACE, 0)).toEqual(lineAt(PATH, MOTION_START))
    expect(shareAtTime(PACE, MOTION_SECONDS)).toBe(1)
    expect(lineAtTime(PATH, PACE, MOTION_SECONDS)).toBe(PATH)
    expect(lineAtTime(PATH, PACE, 4.6)).toBe(PATH)
    expect(lineAtTime(PATH, PACE, TIMELINE_SECONDS)).toBe(PATH)
    let last = 0
    for (let k = 0; k <= 100; k++) {
      const share = shareAtTime(PACE, (k / 100) * TIMELINE_SECONDS)
      expect(share).toBeGreaterThanOrEqual(last)
      last = share
    }
  })

  it('keeps the eased, picture-paced timing of Play and Export video', () => {
    for (const seconds of [0.3, 1, 1.7, 2.5, 3.9]) expect(shareAtTime(PACE, seconds)).toBe(shareAt(PACE, easedProgress(seconds)))
    // Even without a measured pace the line's end moves along the ease: half way at half the growth.
    expect(shareAtTime(evenPace(MOTION_START), 2)).toBeCloseTo(MOTION_START + (1 - MOTION_START) / 2, 6)
    // The picture-paced line is longer early on where the picture changes little at short lengths.
    expect(shareAtTime(PACE, 1)).toBeGreaterThan(shareAtTime(evenPace(MOTION_START), 1))
  })

  it("keeps the line on the path: the path's start, its direction, and the length the time gives", () => {
    for (const seconds of [0, 0.8, 2.2, 3.5]) {
      const line = lineAtTime(PATH, PACE, seconds)
      expect(line.from).toEqual(PATH.from)
      expect(angleOf(line)).toBeCloseTo(angleOf(PATH), 12)
      expect(lengthOf(line)).toBeCloseTo(shareAtTime(PACE, seconds) * lengthOf(PATH), 12)
    }
  })

  it('a small move of the playhead moves the line a little', () => {
    for (let k = 0; k < 400; k++) {
      const a = lineAtTime(PATH, PACE, (k / 400) * TIMELINE_SECONDS)
      const b = lineAtTime(PATH, PACE, ((k + 1) / 400) * TIMELINE_SECONDS)
      expect(Math.hypot(b.to[0] - a.to[0], b.to[1] - a.to[1])).toBeLessThan(0.03)
    }
  })
})

describe('the keys on the track', () => {
  it('step to the next tenth of a second, or the next second with Shift, up to the end and down to the start', () => {
    expect(stepTime(1.23, TIME_STEP)).toBe(1.3)
    expect(stepTime(1.23, -TIME_STEP)).toBe(1.2)
    expect(stepTime(1.3, TIME_STEP)).toBe(1.4)
    expect(stepTime(1.3, -TIME_STEP)).toBe(1.2)
    expect(stepTime(4.95, TIME_STEP)).toBe(5)
    expect(stepTime(TIMELINE_SECONDS, TIME_STEP)).toBe(TIMELINE_SECONDS)
    expect(stepTime(0.05, -TIME_STEP)).toBe(0)
    expect(stepTime(2.5, TIME_BIG_STEP)).toBe(3)
    expect(stepTime(2.5, -TIME_BIG_STEP)).toBe(2)
    expect(stepTime(3, -TIME_BIG_STEP)).toBe(2)
    expect(stepTime(0.7, TIME_STEP)).toBe(0.8)
  })
})

describe('the path', () => {
  const contourState = parseQuery(new URLSearchParams('mood=contour&pack=bold&seed=3&format=16x9'))
  const sunriseState = parseQuery(new URLSearchParams('mood=sunset&pack=bold&seed=3&format=16x9'))
  const aspect = 16 / 9

  it('is the line drawn on the background, when there is one', () => {
    const drawn: LightDrag = { from: [0.3, 0.8], to: [0.7, 0.2] }
    expect(motionLine(contourState.look, contourState.seed, aspect, drawn)).toBe(drawn)
  })

  it("is the mood's default line when nothing is drawn yet", () => {
    for (const look of Object.values(MOOD_LOOKS)) expect(motionLine(look, 3, aspect, undefined)).toEqual(defaultLine(look, 3, aspect))
  })

  it('needs no new link parameter on draggable moods: the link with the path as its line is the link to the drawn line', () => {
    const drawn: LightDrag = { from: [0.3, 0.8], to: [0.7, 0.2] }
    const key = timelineKey({ ...contourState, drag: drawn }, drawn)
    expect(key).toContain('from=0.3,0.8&to=0.7,0.2')
    expect(Object.fromEntries(new URLSearchParams(key))).toMatchObject({ mood: 'contour', pack: 'bold', seed: '3', format: '16x9' })
  })

  it('keeps Sunrise links free of from/to while still resetting on mood, pack, seed, mix, filter or format changes', () => {
    const path = defaultLine(sunriseState.look, sunriseState.seed, aspect)
    const key = timelineKey(sunriseState, path)
    expect(key).not.toContain('from=')
    expect(key).not.toContain('to=')
    expect(timelineKey({ ...sunriseState, drag: path }, path)).toBe(key)
    expect(timelineKey({ ...sunriseState, seed: 4 }, defaultLine(sunriseState.look, 4, aspect))).not.toBe(key)
    expect(timelineKey({ ...sunriseState, pack: 'elemental' }, path)).not.toBe(key)
  })

  it('keeps the playhead where it is when the default line stays as the line, as if it had been dragged', () => {
    const path = defaultLine(contourState.look, contourState.seed, aspect)
    expect(timelineKey({ ...contourState, drag: undefined }, path)).toBe(timelineKey({ ...contourState, drag: path }, path))
  })

  it('moves the playhead to the end for a new line, mood, pack, seed, mix, filter or format', () => {
    const path: LightDrag = { from: [0.3, 0.8], to: [0.7, 0.2] }
    const key = timelineKey({ ...contourState, drag: path }, path)
    const other: LightDrag = { from: [0.3, 0.8], to: [0.7, 0.25] }
    expect(timelineKey({ ...contourState, drag: other }, other)).not.toBe(key)
    expect(timelineKey({ ...contourState, mood: 'rush', look: MOOD_LOOKS.rush, drag: path }, path)).not.toBe(key)
    expect(timelineKey({ ...contourState, pack: 'elemental', drag: path }, path)).not.toBe(key)
    expect(timelineKey({ ...contourState, seed: 4, drag: path }, path)).not.toBe(key)
    expect(timelineKey({ ...contourState, mix: { ...contourState.mix, shares: [0.7, 0.1, 0.1, 0.1] }, drag: path }, path)).not.toBe(key)
    expect(timelineKey({ ...contourState, filter: 'grain', drag: path }, path)).not.toBe(key)
    expect(timelineKey({ ...contourState, format: '9:16', drag: path }, path)).not.toBe(key)
  })

  it('starts the growth at 5% of the path, or more on a path too short for 5% of it to count as a line', () => {
    expect(startShare(PATH)).toBe(MOTION_START)
    expect(startShare({ from: [0.5, 0.5], to: [0.53, 0.5] })).toBeGreaterThan(MOTION_START)
  })
})

describe('variable duration and ruler ticks', () => {
  it('parses, clamps, and formats duration values cleanly', () => {
    expect(clampDuration(0.2)).toBe(MIN_DURATION)
    expect(clampDuration(99)).toBe(MAX_DURATION)
    expect(clampDuration(2.54)).toBe(2.5)
    expect(clampDuration(Number.NaN)).toBe(TIMELINE_SECONDS)

    expect(readDuration('3', 5)).toBe(3)
    expect(readDuration('2.5 s', 5)).toBe(2.5)
    expect(readDuration('8s', 5)).toBe(8)
    expect(readDuration('', 5)).toBe(5)
    expect(readDuration('abc', 5)).toBe(5)
    expect(readDuration('0.1', 5)).toBe(MIN_DURATION)
    expect(readDuration('60', 5)).toBe(MAX_DURATION)

    expect(formatDuration(5)).toBe('5')
    expect(formatDuration(10)).toBe('10')
    expect(formatDuration(2.5)).toBe('2.5')
  })

  it('scales the reveal and hold proportionally (80% growth, 20% hold) for any duration', () => {
    expect(revealDuration(5)).toBe(4)
    expect(revealDuration(3)).toBe(2.4)
    expect(revealDuration(8)).toBe(6.4)
    expect(revealDuration(10)).toBe(8)
    expect(revealDuration(2.5)).toBe(2)

    expect(shareAtTime(PACE, 0, 3)).toBe(MOTION_START)
    expect(shareAtTime(PACE, 1.2, 3)).toBe(shareAt(PACE, easedProgress(1.2, 2.4)))
    expect(shareAtTime(PACE, 2.4, 3)).toBe(1)
    expect(lineAtTime(PATH, PACE, 2.4, 3)).toBe(PATH)
    expect(lineAtTime(PATH, PACE, 3, 3)).toBe(PATH)
  })

  it('generates crisp ruler ticks and adapts label spacing so labels never overlap', () => {
    const fiveWide = rulerTicks(5, 800)
    expect(fiveWide.filter((t) => t.label).map((t) => t.label)).toEqual(['0s', '1s', '2s', '3s', '4s', '5s'])
    expect(fiveWide.some((t) => t.kind === 'fine')).toBe(true)
    expect(fiveWide.some((t) => t.kind === 'medium')).toBe(true)

    const threeWide = rulerTicks(3, 800)
    expect(threeWide.filter((t) => t.label).map((t) => t.label)).toEqual(['0s', '1s', '2s', '3s'])

    const twoHalf = rulerTicks(2.5, 800)
    expect(twoHalf.filter((t) => t.label).map((t) => t.label)).toEqual(['0s', '1s', '2s', '2.5s'])

    // Long duration on a narrower track skips intermediate labels cleanly.
    const thirtyNarrow = rulerTicks(30, 500)
    const labels = thirtyNarrow.filter((t) => t.label)
    expect(labels[0].label).toBe('0s')
    expect(labels.at(-1)?.label).toBe('30s')
    for (let i = 1; i < labels.length; i++) {
      const gapPx = (labels[i].share - labels[i - 1].share) * 500
      expect(gapPx).toBeGreaterThanOrEqual(34)
    }
  })
})
