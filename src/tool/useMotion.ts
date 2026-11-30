import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ExportRequest } from '@/light'
import type { LightDrag } from './controls'
import { exportVideo, videoFileName } from './exportVideo'
import { motionLine, startShare } from './motion'
import { drawPixelsWith, keepPace, keptPace, measurePace, paceKey, paceRenderer } from './motionPace'
import { MotionPlayer } from './motionPlayer'
import { lightScene, picksAspect, toolScene, type ScenePicks } from './toolScene'

/** What a pace is measured for besides the line: the look, seed and frame (`paceKey`). */
export const lookKey = (picks: Pick<ScenePicks, 'look' | 'seed' | 'frame'>) => `${picks.look}|${picks.seed}|${picks.frame.width}x${picks.frame.height}`

export interface PlayControls {
  /** The line the preview grows while Play runs; null otherwise. */
  line: LightDrag | null
  playing: boolean
  toggle: () => void
  stop: () => void
}

/**
 * Play (owner, 2026-11-25): grows the line in the preview with the video's timing. Without a dragged line it grows the
 * look's default line, and when it finishes `onFinish` gets that line. A new `stateKey` (any change to what the panel
 * or the line sets) stops it.
 */
export function usePlay(picks: ScenePicks, drag: LightDrag | undefined, stateKey: string, onFinish: (line: LightDrag) => void): PlayControls {
  const [line, setLine] = useState<LightDrag | null>(null)
  const [player] = useState(() => new MotionPlayer({ onLine: setLine }))
  const finishRef = useRef(onFinish)

  useLayoutEffect(() => {
    finishRef.current = onFinish
  })

  useEffect(() => {
    player.stop()
  }, [player, stateKey])

  useEffect(() => () => player.stop(), [player])

  function toggle() {
    if (player.playing) {
      player.stop()
      return
    }
    const aspect = picksAspect(picks)
    const full = motionLine(picks.look, picks.seed, aspect, drag)
    const start = startShare(full)
    const key = paceKey(lookKey(picks), full, start)
    const pace = async (signal: AbortSignal) => {
      const known = keptPace(key)
      if (known) return known
      const measured = await measurePace({ sceneAt: (at) => lightScene(picks, at), line: full, start, aspect }, drawPixelsWith(paceRenderer(), signal), { signal })
      return keepPace(key, measured)
    }
    player.play(full, start, pace, (done) => finishRef.current(done))
  }

  return { line, playing: line !== null, toggle, stop: () => player.stop() }
}

export type VideoStatus = 'idle' | 'busy' | 'failed'

export interface VideoExportControls {
  status: VideoStatus
  /** The share done while busy, 0 to 1. */
  progress: number
  /**
   * Exports the motion for these picks and line. `mix` is the link's mix value and `size` the image export's size
   * request (`{ aspect: '16:9' }`), both for the file name.
   */
  start: (picks: ScenePicks, drag: LightDrag | undefined, mix: string | null, size: Pick<ExportRequest, 'aspect' | 'width' | 'height'>) => void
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

  async function run(picks: ScenePicks, drag: LightDrag | undefined, mix: string | null, size: Pick<ExportRequest, 'aspect' | 'width' | 'height'>) {
    if (controllerRef.current) return
    const controller = new AbortController()
    controllerRef.current = controller
    clearTimeout(failedTimerRef.current)
    setStatus('busy')
    setProgress(0)
    try {
      const outcome = await exportVideo({
        sceneAt: (at) => toolScene(picks, at),
        lightSceneAt: (at) => lightScene(picks, at),
        line: motionLine(picks.look, picks.seed, picksAspect(picks), drag),
        lookKey: lookKey(picks),
        frame: picks.frame,
        fileName: videoFileName(toolScene(picks, drag), picks.pack, size, { drag, mix }),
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
    start: (picks, drag, mix, size) => void run(picks, drag, mix, size),
    cancel: () => controllerRef.current?.abort(),
  }
}
