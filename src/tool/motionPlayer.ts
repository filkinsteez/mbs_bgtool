import type { LightDrag } from './controls'
import { easedProgress, lineAt, MOTION_SECONDS } from './motion'
import { evenPace, shareAt, type Pace } from './motionPace'

export interface MotionPlayerOptions {
  /** The line the preview shows while playing, or null once Play has stopped or finished. */
  onLine: (line: LightDrag | null) => void
  now?: () => number
  requestFrame?: (callback: () => void) => number
  cancelFrame?: (id: number) => void
}

const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'

/**
 * Play's clock. Play shows the line at its start share at once, waits for the pace (a pre-pass may draw it), then
 * grows the line by the time since then, one line per animation frame, until MOTION_SECONDS have passed. A pace that
 * can't be measured falls back to the line's end moving along the ease.
 */
export class MotionPlayer {
  private run = 0
  private frame = 0
  private controller: AbortController | null = null
  private line: LightDrag | null = null
  private readonly now: () => number
  private readonly requestFrame: (callback: () => void) => number
  private readonly cancelFrame: (id: number) => void

  constructor(private readonly options: MotionPlayerOptions) {
    this.now = options.now ?? (() => performance.now())
    this.requestFrame = options.requestFrame ?? ((callback) => requestAnimationFrame(callback))
    this.cancelFrame = options.cancelFrame ?? ((id) => cancelAnimationFrame(id))
  }

  get playing(): boolean {
    return this.line !== null
  }

  /**
   * Grows `line` from `start` (a share of it) to all of it, timed by the pace `pace` gives. `onFinish` is called when
   * the growth reaches the full line, just before the line goes back to null, in the same task.
   */
  play(line: LightDrag, start: number, pace: (signal: AbortSignal) => Promise<Pace>, onFinish?: (line: LightDrag) => void): void {
    this.stop()
    const run = ++this.run
    const controller = new AbortController()
    this.controller = controller
    this.show(lineAt(line, start))
    pace(controller.signal)
      .catch((error: unknown) => {
        if (isAbort(error)) throw error
        console.error('Measuring the motion failed; the line grows evenly', error)
        return evenPace(start)
      })
      .then(
        (known) => {
          if (run !== this.run) return
          const started = this.now()
          const tick = () => {
            this.frame = 0
            if (run !== this.run) return
            const seconds = (this.now() - started) / 1000
            if (seconds >= MOTION_SECONDS) {
              this.run++
              this.controller = null
              onFinish?.(line)
              this.show(null)
              return
            }
            this.show(lineAt(line, shareAt(known, easedProgress(seconds))))
            this.frame = this.requestFrame(tick)
          }
          tick()
        },
        (error: unknown) => {
          if (!isAbort(error)) console.error(error)
        },
      )
  }

  /** Stops Play; the preview goes back to the tool's own line. */
  stop(): void {
    this.run++
    if (this.frame) this.cancelFrame(this.frame)
    this.frame = 0
    this.controller?.abort()
    this.controller = null
    if (this.line) this.show(null)
  }

  private show(line: LightDrag | null): void {
    this.line = line
    this.options.onLine(line)
  }
}
