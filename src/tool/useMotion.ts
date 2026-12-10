import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ExportRequest } from '@/light'
import type { LightDrag } from './controls'
import { exportVideo, videoFileName } from './exportVideo'
import { MOTION_SECONDS, motionLine, startShare } from './motion'
import { drawPixelsWith, evenPace, keepPace, keptPace, measurePace, paceKey, paceRenderer, type Pace } from './motionPace'
import { clampDuration, clampRevealEnd, lineAtTime, scaleRevealEnd, TIMELINE_SECONDS } from './motionTimeline'
import { TimelineClock, type Playhead } from './timelineClock'
import { lightScene, picksAspect, toolScene, type ScenePicks } from './toolScene'

/** What a pace is measured for besides the line: the look, seed and frame (`paceKey`). */
export const lookKey = (picks: Pick<ScenePicks, 'look' | 'seed' | 'frame'>) => `${picks.look}|${picks.seed}|${picks.frame.width}x${picks.frame.height}`

/** How long after the preview settles the pace of the path is measured, when the timeline hasn't asked for it sooner. */
const PACE_AFTER_SETTLE_MS = 500

const isAbort = (error: unknown) => error instanceof DOMException && error.name === 'AbortError'

export type ScrubPhase = 'start' | 'move' | 'end'

export interface TimelineTiming {
  duration: number
  revealEnd: number
}

export interface TimelineControls {
  /** The playhead, 0 to `duration`. */
  time: number
  /** Total timeline length in seconds. */
  duration: number
  /** Seconds from the start when the reveal finishes and holds. */
  revealEnd: number
  playing: boolean
  loop: boolean
  /**
   * The light's line at the playhead while the timeline is in use (playing, scrubbing, or the playhead before the end);
   * null otherwise, when the preview draws the picture as drawn.
   */
  line: LightDrag | null
  /** Play, or pause while playing. */
  toggle: () => void
  /** Turn loop playback on or off. */
  toggleLoop: () => void
  /** Dragging the playhead: 'start' on the press, 'move', 'end' on the release. */
  scrub: (seconds: number, phase: ScrubPhase) => void
  /** Puts the playhead at `seconds` and stops it: the arrow keys. */
  seek: (seconds: number) => void
  /** Sets total timeline duration, scaling revealEnd proportionally and keeping the playhead valid. */
  setDuration: (seconds: number) => void
  /** Sets when the reveal finishes, clamped between MIN_REVEAL and duration. */
  setRevealEnd: (seconds: number) => void
  pause: () => void
  toEnd: () => void
  /** Starts measuring the path's pace if it isn't known: when the pointer or the focus comes to the timeline. */
  prepare: () => void
  /** The preview drew a settled frame: the path's pace is measured a moment later if it isn't known. */
  settled: () => void
}

/**
 * The timeline (owner, 2026-11-30 and 2026-12-09): its playhead moves the light's line along the path, the dragged
 * line or the mood's default line, with Export video's timing. A new `key` (`timelineKey`) puts the playhead back at
 * the end while preserving chosen duration, reveal end, and loop settings. `onUse` is called on every use, so the
 * default line can stay as the line, as if it had been dragged.
 */
export function useTimeline(picks: ScenePicks, path: LightDrag, key: string, onUse: () => void): TimelineControls {
  const [timing, setTiming] = useState<TimelineTiming>({ duration: TIMELINE_SECONDS, revealEnd: MOTION_SECONDS })
  const [loop, setLoop] = useState(false)
  const [playhead, setPlayhead] = useState<Playhead>({ time: TIMELINE_SECONDS, playing: false })
  const [clock] = useState(() => new TimelineClock({ onChange: setPlayhead }))
  const timingRef = useRef<TimelineTiming>(timing)
  const loopRef = useRef(loop)
  // The key the timeline was last used at, or null after a change: the playhead then shows the end from the first
  // render with the new key, and the clock stops before the next paint.
  const [usedKey, setUsedKey] = useState<string | null>(null)
  const [scrubbing, setScrubbing] = useState(false)
  const [seenKey, setSeenKey] = useState(key)
  if (seenKey !== key) {
    setSeenKey(key)
    setUsedKey(null)
    setScrubbing(false)
  }
  const start = startShare(path)
  const paceId = paceKey(lookKey(picks), path, start)
  const [measured, setMeasured] = useState<{ id: string; pace: Pace } | null>(null)
  const pace = measured?.id === paceId ? measured.pace : (keptPace(paceId) ?? null)
  const measuringRef = useRef<{ id: string; controller: AbortController } | null>(null)
  const settleTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const latestRef = useRef({ picks, path, start, paceId, onUse })

  useLayoutEffect(() => {
    latestRef.current = { picks, path, start, paceId, onUse }
  })

  useLayoutEffect(() => clock.halt(), [clock, key])

  useEffect(() => clock.setReady(pace !== null), [clock, pace])

  // A new path stops measuring the last one's pace.
  useEffect(
    () => () => {
      clearTimeout(settleTimerRef.current)
      if (measuringRef.current?.id !== paceId) return
      measuringRef.current.controller.abort()
      measuringRef.current = null
    },
    [paceId],
  )

  useEffect(() => () => clock.dispose(), [clock])

  function measure() {
    const { picks, path, start, paceId } = latestRef.current
    if (keptPace(paceId) || measuringRef.current?.id === paceId) return
    measuringRef.current?.controller.abort()
    const controller = new AbortController()
    measuringRef.current = { id: paceId, controller }
    const request = { sceneAt: (at: LightDrag) => lightScene(picks, at), line: path, start, aspect: picksAspect(picks) }
    measurePace(request, drawPixelsWith(paceRenderer(), controller.signal), { signal: controller.signal })
      .then(
        (known) => keepPace(paceId, known),
        (error: unknown) => {
          if (isAbort(error)) throw error
          console.error('Measuring the motion failed; the line grows evenly', error)
          return evenPace(start)
        },
      )
      .then(
        (known) => {
          if (measuringRef.current?.controller === controller) measuringRef.current = null
          setMeasured({ id: paceId, pace: known })
        },
        () => {
          if (measuringRef.current?.controller === controller) measuringRef.current = null
        },
      )
  }

  function beginUse() {
    setUsedKey(key)
    latestRef.current.onUse()
    measure()
  }

  const { duration, revealEnd } = timing
  const current = usedKey === key
  const time = current ? Math.min(playhead.time, duration) : duration
  const playing = current && playhead.playing
  const inUse = playing || (current && scrubbing) || time < duration - 1e-6
  const line = useMemo(() => (inUse ? lineAtTime(path, pace ?? evenPace(start), time, revealEnd) : null), [inUse, path, pace, start, time, revealEnd])

  return {
    time,
    duration,
    revealEnd,
    playing,
    loop,
    line,
    toggle() {
      if (playing) {
        clock.pause()
        return
      }
      beginUse()
      clock.play()
    },
    toggleLoop() {
      const next = !loopRef.current
      loopRef.current = next
      setLoop(next)
      clock.setLoop(next)
    },
    scrub(seconds, phase) {
      if (phase === 'end') {
        setScrubbing(false)
        if (current) clock.seek(seconds)
        return
      }
      beginUse()
      setScrubbing(true)
      clock.seek(seconds)
    },
    seek(seconds) {
      beginUse()
      clock.seek(seconds)
    },
    setDuration(seconds) {
      const clamped = clampDuration(seconds)
      const prev = timingRef.current
      if (clamped === prev.duration) return
      const nextTiming = { duration: clamped, revealEnd: scaleRevealEnd(prev.revealEnd, prev.duration, clamped) }
      timingRef.current = nextTiming
      setTiming(nextTiming)
      clock.setDuration(clamped)
    },
    setRevealEnd(seconds) {
      const prev = timingRef.current
      const clamped = clampRevealEnd(seconds, prev.duration)
      if (clamped === prev.revealEnd) return
      const nextTiming = { duration: prev.duration, revealEnd: clamped }
      timingRef.current = nextTiming
      setTiming(nextTiming)
    },
    pause: () => clock.pause(),
    toEnd() {
      clock.toEnd()
      setScrubbing(false)
    },
    prepare: measure,
    settled() {
      clearTimeout(settleTimerRef.current)
      settleTimerRef.current = setTimeout(measure, PACE_AFTER_SETTLE_MS)
    },
  }
}

export type VideoStatus = 'idle' | 'busy' | 'failed'

export interface VideoExportControls {
  status: VideoStatus
  /** The share done while busy, 0 to 1. */
  progress: number
  /**
   * Exports the motion for these picks and line. `mix` is the link's mix value and `size` the image export's size
   * request (`{ aspect: '16:9' }`), both for the file name. `timing` sets the clip's duration and reveal end.
   */
  start: (
    picks: ScenePicks,
    drag: LightDrag | undefined,
    mix: string | null,
    size: Pick<ExportRequest, 'aspect' | 'width' | 'height'>,
    timing?: TimelineTiming,
  ) => void
  cancel: () => void
}

/** How long the row says the export failed. */
const FAILED_MS = 3000

/** Export video (owner, 2026-11-25): one export at a time, with its progress, Cancel, and a few seconds of failure. */
export function useVideoExport(): VideoExportControls {
  const [status, setStatus] = useState<VideoStatus>('idle')
  const [progress, setProgress] = useState(0)
  const controllerRef = useRef<AbortController | null>(null)
  const failedTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(
    () => () => {
      controllerRef.current?.abort()
      clearTimeout(failedTimerRef.current)
    },
    [],
  )

  async function run(
    picks: ScenePicks,
    drag: LightDrag | undefined,
    mix: string | null,
    size: Pick<ExportRequest, 'aspect' | 'width' | 'height'>,
    timing?: TimelineTiming,
  ) {
    if (controllerRef.current) return
    const controller = new AbortController()
    controllerRef.current = controller
    clearTimeout(failedTimerRef.current)
    setStatus('busy')
    setProgress(0)
    try {
      const line = motionLine(picks.look, picks.seed, picksAspect(picks), drag)
      const outcome = await exportVideo({
        sceneAt: (at) => toolScene(picks, at, line),
        lightSceneAt: (at) => lightScene(picks, at),
        line,
        lookKey: lookKey(picks),
        frame: picks.frame,
        fileName: videoFileName(toolScene(picks, drag), picks.pack, size, { drag, mix }),
        duration: timing?.duration,
        revealEnd: timing?.revealEnd,
        signal: controller.signal,
        onProgress: setProgress,
      })
      console.info('Exported video', outcome)
      setStatus('idle')
    } catch (error) {
      if (controller.signal.aborted) {
        setStatus('idle')
        return
      }
      console.error('Video export failed', error)
      setStatus('failed')
      failedTimerRef.current = setTimeout(() => setStatus((current) => (current === 'failed' ? 'idle' : current)), FAILED_MS)
    } finally {
      controllerRef.current = null
    }
  }

  return {
    status,
    progress,
    start: (picks, drag, mix, size, timing) => void run(picks, drag, mix, size, timing),
    cancel: () => controllerRef.current?.abort(),
  }
}
