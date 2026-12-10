import { clampDuration, clampTime, TIMELINE_SECONDS } from './motionTimeline'

export interface Playhead {
  /** Seconds from the timeline's start, 0 to the current duration. */
  time: number
  playing: boolean
}

export interface TimelineClockOptions {
  onChange: (playhead: Playhead) => void
  duration?: number
  loop?: boolean
  now?: () => number
  requestFrame?: (callback: () => void) => number
  cancelFrame?: (id: number) => void
}

/**
 * The timeline's playhead and its clock. The playhead starts at the end, where the picture is as drawn. Playing from
 * the end starts from the beginning, and playing from anywhere else goes on from there. While it plays the playhead
 * moves by the time since it started, once per animation frame, stopping at the end unless loop is on (when it wraps
 * cleanly from 0 s). While the pace isn't known (`setReady(false)`), playing holds the playhead where it is and goes
 * on from there once the pace is known.
 */
export class TimelineClock {
  private totalDuration: number
  private looping: boolean
  private playhead: Playhead
  private ready = true
  private frame = 0
  /** The clock's time and the playhead's when the playhead last started moving. */
  private runStart = 0
  private runFrom = 0
  private readonly now: () => number
  private readonly requestFrame: (callback: () => void) => number
  private readonly cancelFrame: (id: number) => void

  constructor(private readonly options: TimelineClockOptions) {
    this.totalDuration = clampDuration(options.duration ?? TIMELINE_SECONDS)
    this.looping = options.loop ?? false
    this.playhead = { time: this.totalDuration, playing: false }
    this.now = options.now ?? (() => performance.now())
    this.requestFrame = options.requestFrame ?? ((callback) => requestAnimationFrame(callback))
    this.cancelFrame = options.cancelFrame ?? ((id) => cancelAnimationFrame(id))
  }

  get time(): number {
    return this.playhead.time
  }

  get playing(): boolean {
    return this.playhead.playing
  }

  get duration(): number {
    return this.totalDuration
  }

  get loop(): boolean {
    return this.looping
  }

  setLoop(loop: boolean): void {
    this.looping = loop
  }

  /** Updates the timeline's duration: if resting at the end, stays at the new end; otherwise clamps to [0, duration]. */
  setDuration(seconds: number): void {
    const next = clampDuration(seconds)
    if (next === this.totalDuration) return
    const wasAtEnd = !this.playhead.playing && this.playhead.time >= this.totalDuration - 1e-6
    this.totalDuration = next
    if (wasAtEnd) {
      this.set({ time: next, playing: false })
      return
    }
    if (this.playhead.playing) {
      const liveTime = this.ready ? this.runFrom + (this.now() - this.runStart) / 1000 : this.playhead.time
      if (liveTime >= next) {
        if (this.looping) {
          const wrapped = liveTime % next
          this.cancel()
          this.set({ time: wrapped, playing: true })
          this.run()
        } else {
          this.cancel()
          this.set({ time: next, playing: false })
        }
      } else {
        this.runStart = this.now()
        this.runFrom = liveTime
      }
      return
    }
    const clamped = clampTime(this.playhead.time, next)
    if (clamped !== this.playhead.time) this.set({ time: clamped, playing: false })
  }

  play(): void {
    if (this.playhead.playing) return
    this.set({ time: this.playhead.time >= this.totalDuration ? 0 : this.playhead.time, playing: true })
    this.run()
  }

  /** Stops the playhead where it is. */
  pause(): void {
    if (!this.playhead.playing) return
    this.cancel()
    this.set({ time: this.playhead.time, playing: false })
  }

  toggle(): void {
    if (this.playhead.playing) this.pause()
    else this.play()
  }

  /** Puts the playhead at `seconds` and stops it there: scrubbing and the arrow keys. */
  seek(seconds: number): void {
    this.cancel()
    this.set({ time: clampTime(seconds, this.totalDuration), playing: false })
  }

  /** The playhead goes to the end and stops: the picture as drawn. */
  toEnd(): void {
    this.seek(this.totalDuration)
  }

  /** As `toEnd`, without calling `onChange`: for a hook that already shows the end after a change of its own. */
  halt(): void {
    this.cancel()
    this.playhead = { time: this.totalDuration, playing: false }
  }

  setReady(ready: boolean): void {
    if (ready === this.ready) return
    this.ready = ready
    this.cancel()
    if (this.playhead.playing) this.run()
  }

  dispose(): void {
    this.cancel()
  }

  private run(): void {
    if (!this.ready) return
    this.runStart = this.now()
    this.runFrom = this.playhead.time
    this.frame = this.requestFrame(this.tick)
  }

  private readonly tick = (): void => {
    this.frame = 0
    if (!this.playhead.playing || !this.ready) return
    const time = this.runFrom + (this.now() - this.runStart) / 1000
    if (time >= this.totalDuration) {
      if (this.looping) {
        const wrapped = time % this.totalDuration
        this.runStart = this.now()
        this.runFrom = wrapped
        this.set({ time: wrapped, playing: true })
        this.frame = this.requestFrame(this.tick)
        return
      }
      this.set({ time: this.totalDuration, playing: false })
      return
    }
    this.set({ time, playing: true })
    this.frame = this.requestFrame(this.tick)
  }

  private cancel(): void {
    if (this.frame) this.cancelFrame(this.frame)
    this.frame = 0
  }

  private set(playhead: Playhead): void {
    this.playhead = playhead
    this.options.onChange(playhead)
  }
}
