import { afterEach, describe, expect, it, vi } from 'vitest'
import type { LightDrag } from './controls'
import { easedProgress, lineAt } from './motion'
import { evenPace, paceFrom, paceLengths, shareAt, type Pace } from './motionPace'
import { MotionPlayer } from './motionPlayer'

const LINE: LightDrag = { from: [0.2, 0.9], to: [0.8, 0.1] }

/** A player on a hand-driven clock: `step(ms)` moves time on and runs the waiting animation frame. */
function harness() {
  let time = 1000
  let waiting: (() => void) | null = null
  const lines: (LightDrag | null)[] = []
  const finished: LightDrag[] = []
  const player = new MotionPlayer({
    onLine: (line) => lines.push(line),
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
  return { player, lines, finished, step, onFinish: (line: LightDrag) => finished.push(line), hasFrame: () => waiting !== null }
}

/** Lets the pace's promise settle. */
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

afterEach(() => vi.restoreAllMocks())

describe('Play', () => {
  const pace: Pace = paceFrom(paceLengths(0.05, 4), [0.1, 0.4, 0.3, 0.2])

  it('shows the line at its start share at once, then grows it by the time since the pace came', async () => {
    const h = harness()
    h.player.play(LINE, 0.05, async () => pace, h.onFinish)
    expect(h.player.playing).toBe(true)
    expect(h.lines).toEqual([lineAt(LINE, 0.05)])
    await settle()
    expect(h.lines[1]).toEqual(lineAt(LINE, 0.05))
    for (const ms of [500, 700, 800]) h.step(ms)
    expect(h.lines.at(-1)).toEqual(lineAt(LINE, shareAt(pace, easedProgress(2))))
    expect(h.finished).toHaveLength(0)
  })

  it('reaches the full line at 4 s, says so, then hands the preview back', async () => {
    const h = harness()
    h.player.play(LINE, 0.05, async () => pace, h.onFinish)
    await settle()
    h.step(3990)
    expect(h.player.playing).toBe(true)
    h.step(20)
    expect(h.finished).toEqual([LINE])
    expect(h.lines.at(-1)).toBeNull()
    expect(h.player.playing).toBe(false)
    expect(h.hasFrame()).toBe(false)
  })

  it('stops mid-growth: the preview goes back, nothing finishes and no frame waits', async () => {
    const h = harness()
    h.player.play(LINE, 0.05, async () => pace, h.onFinish)
    await settle()
    h.step(1500)
    h.player.stop()
    expect(h.lines.at(-1)).toBeNull()
    expect(h.player.playing).toBe(false)
    expect(h.hasFrame()).toBe(false)
    h.step(5000)
    expect(h.finished).toHaveLength(0)
    expect(h.lines.at(-1)).toBeNull()
  })

  it('stops while the pace is being measured: the measuring is told to stop and the line never grows', async () => {
    const h = harness()
    let signal: AbortSignal | null = null
    let resolve: (pace: Pace) => void = () => {}
    h.player.play(
      LINE,
      0.05,
      (s) => {
        signal = s
        return new Promise<Pace>((r) => (resolve = r))
      },
      h.onFinish,
    )
    h.player.stop()
    expect(signal!.aborted).toBe(true)
    resolve(pace)
    await settle()
    expect(h.lines).toEqual([lineAt(LINE, 0.05), null])
    expect(h.hasFrame()).toBe(false)
  })

  it('starts again from the start when played again', async () => {
    const h = harness()
    h.player.play(LINE, 0.05, async () => pace, h.onFinish)
    await settle()
    h.step(3000)
    const other: LightDrag = { from: [0.5, 0.5], to: [0.9, 0.5] }
    h.player.play(other, 0.05, async () => evenPace(0.05), h.onFinish)
    expect(h.lines.at(-1)).toEqual(lineAt(other, 0.05))
    await settle()
    h.step(4000)
    expect(h.finished).toEqual([other])
  })

  it('grows the line evenly when the pace fails to come', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const h = harness()
    h.player.play(LINE, 0.05, async () => Promise.reject(new Error('no GPU')), h.onFinish)
    await settle()
    h.step(2000)
    expect(h.lines.at(-1)).toEqual(lineAt(LINE, 0.05 + 0.95 * easedProgress(2)))
  })
})
