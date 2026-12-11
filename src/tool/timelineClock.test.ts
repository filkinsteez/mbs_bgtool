import { describe, expect, it } from 'vitest'
import { TIMELINE_SECONDS } from './motionTimeline'
import { TimelineClock, type Playhead } from './timelineClock'

/** A clock on a hand-driven time: `step(ms)` moves time on and runs the waiting animation frame. */
function harness() {
  let time = 1000
  let waiting: (() => void) | null = null
  const seen: Playhead[] = []
  const clock = new TimelineClock({
    onChange: (playhead) => seen.push(playhead),
    now: () => time,
    requestFrame: (callback) => {
      waiting = callback
      return 1
    },
    cancelFrame: () => {
      waiting = null
    },
  })
  const step = (ms: number) => {
    time += ms
    const callback = waiting
    waiting = null
    callback?.()
  }
  return { clock, seen, step, last: () => seen.at(-1), hasFrame: () => waiting !== null }
}

describe('the playhead', () => {
  it('starts at the end, where the picture is as drawn, and not playing', () => {
    const h = harness()
    expect(h.clock.time).toBe(TIMELINE_SECONDS)
    expect(h.clock.playing).toBe(false)
    expect(h.hasFrame()).toBe(false)
  })

  it('plays from the start when it is at the end, and moves by the time since', () => {
    const h = harness()
    h.clock.play()
    expect(h.last()).toEqual({ time: 0, playing: true })
    h.step(16)
    expect(h.last()!.time).toBeCloseTo(0.016, 9)
    h.step(484)
    expect(h.last()!.time).toBeCloseTo(0.5, 9)
    h.step(1000)
    expect(h.last()).toEqual({ time: 1.5, playing: true })
  })

  it('stops at the end after 5 s, with no frame waiting', () => {
    const h = harness()
    h.clock.play()
    h.step(4990)
    expect(h.clock.playing).toBe(true)
    h.step(20)
    expect(h.last()).toEqual({ time: TIMELINE_SECONDS, playing: false })
    expect(h.hasFrame()).toBe(false)
  })

  it('pauses where it is, and plays on from there', () => {
    const h = harness()
    h.clock.play()
    h.step(1200)
    h.clock.pause()
    expect(h.last()).toEqual({ time: 1.2, playing: false })
    expect(h.hasFrame()).toBe(false)
    h.step(3000)
    expect(h.clock.time).toBe(1.2)
    h.clock.toggle()
    expect(h.last()).toEqual({ time: 1.2, playing: true })
    h.step(500)
    expect(h.last()!.time).toBeCloseTo(1.7, 9)
    h.clock.toggle()
    expect(h.clock.playing).toBe(false)
  })

  it('goes where scrubbing puts it, stops there, and stays between the start and the end', () => {
    const h = harness()
    h.clock.play()
    h.step(800)
    h.clock.seek(3.25)
    expect(h.last()).toEqual({ time: 3.25, playing: false })
    expect(h.hasFrame()).toBe(false)
    h.clock.seek(-2)
    expect(h.clock.time).toBe(0)
    h.clock.seek(12)
    expect(h.clock.time).toBe(TIMELINE_SECONDS)
  })

  it('plays from the start again once scrubbing has put it at the end', () => {
    const h = harness()
    h.clock.seek(2)
    h.clock.seek(TIMELINE_SECONDS)
    h.clock.play()
    expect(h.last()).toEqual({ time: 0, playing: true })
  })

  it('goes back to the end on a new line or any other change', () => {
    const h = harness()
    h.clock.play()
    h.step(900)
    h.clock.toEnd()
    expect(h.last()).toEqual({ time: TIMELINE_SECONDS, playing: false })
    expect(h.hasFrame()).toBe(false)
  })

  it("stops quietly when the tool already shows the end, and plays from the start next", () => {
    const h = harness()
    h.clock.play()
    h.step(700)
    const before = h.seen.length
    h.clock.halt()
    expect(h.seen).toHaveLength(before)
    expect(h.hasFrame()).toBe(false)
    expect(h.clock.time).toBe(TIMELINE_SECONDS)
    h.clock.play()
    expect(h.last()).toEqual({ time: 0, playing: true })
  })

  it('holds while the pace is being measured, then plays on from where it was', () => {
    const h = harness()
    h.clock.setReady(false)
    h.clock.play()
    expect(h.last()).toEqual({ time: 0, playing: true })
    expect(h.hasFrame()).toBe(false)
    h.step(800)
    expect(h.last()).toEqual({ time: 0, playing: true })
    h.clock.setReady(true)
    h.step(250)
    expect(h.last()!.time).toBeCloseTo(0.25, 9)
  })

  it('holds where it is when a new pace is being measured mid-play, then plays on from there', () => {
    const h = harness()
    h.clock.play()
    h.step(1500)
    h.clock.setReady(false)
    h.step(600)
    expect(h.last()).toEqual({ time: 1.5, playing: true })
    h.clock.setReady(true)
    h.step(100)
    expect(h.last()!.time).toBeCloseTo(1.6, 9)
  })

  it('loops smoothly from 0 s when loop mode is enabled', () => {
    const h = harness()
    h.clock.setLoop(true)
    h.clock.play()
    h.step(4800)
    expect(h.clock.playing).toBe(true)
    expect(h.clock.time).toBeCloseTo(4.8, 9)
    h.step(350)
    expect(h.clock.playing).toBe(true)
    expect(h.clock.time).toBeCloseTo(0.15, 9)
    expect(h.hasFrame()).toBe(true)
    h.step(500)
    expect(h.clock.time).toBeCloseTo(0.65, 9)
    // Turning loop off stops at the end on the next completion.
    h.clock.setLoop(false)
    h.step(4500)
    expect(h.last()).toEqual({ time: TIMELINE_SECONDS, playing: false })
    expect(h.hasFrame()).toBe(false)
  })

  it('updates duration: stays at the new end if resting at the end, or clamps otherwise', () => {
    const h = harness()
    expect(h.clock.time).toBe(5)
    h.clock.setDuration(8)
    expect(h.clock.duration).toBe(8)
    expect(h.clock.time).toBe(8)

    h.clock.seek(6)
    h.clock.setDuration(3)
    expect(h.clock.duration).toBe(3)
    expect(h.clock.time).toBe(3)

    h.clock.seek(1.5)
    h.clock.setDuration(10)
    expect(h.clock.time).toBe(1.5)

    // Playing respects the updated duration.
    h.clock.setDuration(3)
    h.clock.toEnd()
    h.clock.play()
    expect(h.last()).toEqual({ time: 0, playing: true })
    h.step(2900)
    expect(h.clock.playing).toBe(true)
    h.step(200)
    expect(h.last()).toEqual({ time: 3, playing: false })
  })

  it('handles duration changes mid-playback cleanly with and without loop', () => {
    const h = harness()
    h.clock.play()
    h.step(2500)
    // Shortening duration below current playback time stops at the new end when not looping.
    h.clock.setDuration(2)
    expect(h.last()).toEqual({ time: 2, playing: false })
    expect(h.hasFrame()).toBe(false)

    // With loop on, shortening below current playback time wraps into the new duration.
    h.clock.setDuration(5)
    h.clock.setLoop(true)
    h.clock.play()
    h.step(2500)
    h.clock.setDuration(2)
    expect(h.clock.playing).toBe(true)
    expect(h.clock.time).toBeCloseTo(0.5, 9)
  })
})
