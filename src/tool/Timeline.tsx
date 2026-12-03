import '@/styles/timeline.css'
import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { clampTime, secondsLabel, stepTime, TIME_BIG_STEP, TIME_STEP, timeAtPoint, timeLabel, TIMELINE_SECONDS } from './motionTimeline'
import type { TimelineLayout } from './timelineLayout'
import type { ScrubPhase } from './useMotion'

export const PLAY_LABEL = 'Play'
export const PAUSE_LABEL = 'Pause'
const TIMELINE_NAME = 'Timeline'
const TRACK_NAME = 'Time'
/** The playhead's reach stops this far inside the track's ends, so it stays whole at 0 s and at the end. */
const TRACK_INSET = 6
/** A row's height, and the space between the track and the row under it in layout B (timeline.css's row gap). */
const ROW_HEIGHT = 28
const ROW_GAP = 6

/** The timeline's height: one row in layout A, the track over Play and the time in layout B. */
export function timelineHeight(layout: TimelineLayout): number {
  return layout === 'b' ? 2 * ROW_HEIGHT + ROW_GAP : ROW_HEIGHT
}

interface TimelineProps {
  layout: TimelineLayout
  time: number
  playing: boolean
  onToggle: () => void
  onScrub: (seconds: number, phase: ScrubPhase) => void
  onSeek: (seconds: number) => void
  /** The pointer or the focus came to the timeline. */
  onPrepare: () => void
}

/**
 * The timeline under the preview (owner, 2026-11-30): play and pause, the time beside it, and the track with its
 * playhead. Pressing the track puts the playhead there and dragging moves it, at most once per animation frame. The
 * arrow keys move it 0.1 s, or 1 s with Shift or Page Up and Page Down; Home and End go to the start and the end, and
 * Space plays or pauses.
 */
export function Timeline({ layout, time, playing, onToggle, onScrub, onSeek, onPrepare }: TimelineProps) {
  const pressRef = useRef<number | null>(null)
  const pendingRef = useRef<number | null>(null)
  const frameRef = useRef(0)
  const share = clampTime(time) / TIMELINE_SECONDS
  const reach = `calc(${TRACK_INSET}px + (100% - ${2 * TRACK_INSET}px) * ${share})`

  useEffect(() => () => cancelAnimationFrame(frameRef.current), [])

  const timeAt = (event: PointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect()
    return timeAtPoint(event.clientX, rect.left + TRACK_INSET, rect.width - 2 * TRACK_INSET)
  }

  const sendMove = () => {
    frameRef.current = 0
    const seconds = pendingRef.current
    pendingRef.current = null
    if (seconds !== null) onScrub(seconds, 'move')
  }

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (pressRef.current !== null || !event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    pressRef.current = event.pointerId
    onScrub(timeAt(event), 'start')
  }

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerId !== pressRef.current) return
    pendingRef.current = timeAt(event)
    if (!frameRef.current) frameRef.current = requestAnimationFrame(sendMove)
  }

  const finishPress = (event: PointerEvent<HTMLDivElement>, seconds: number) => {
    if (event.pointerId !== pressRef.current) return
    pressRef.current = null
    cancelAnimationFrame(frameRef.current)
    frameRef.current = 0
    pendingRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    onScrub(seconds, 'end')
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const step = event.shiftKey ? TIME_BIG_STEP : TIME_STEP
    let next: number
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = stepTime(time, step)
        break
      case 'ArrowLeft':
      case 'ArrowDown':
        next = stepTime(time, -step)
        break
      case 'PageUp':
        next = stepTime(time, TIME_BIG_STEP)
        break
      case 'PageDown':
        next = stepTime(time, -TIME_BIG_STEP)
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = TIMELINE_SECONDS
        break
      case ' ':
        event.preventDefault()
        onToggle()
        return
      default:
        return
    }
    event.preventDefault()
    onSeek(next)
  }

  return (
    <div className="tool-timeline" data-layout={layout} role="group" aria-label={TIMELINE_NAME} onPointerEnter={onPrepare} onFocus={onPrepare}>
      <button type="button" className="tool-timeline-play" aria-label={playing ? PAUSE_LABEL : PLAY_LABEL} onClick={onToggle}>
        {playing ? (
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <rect x="2.4" y="1.6" width="2.6" height="8.8" rx="0.7" />
            <rect x="7" y="1.6" width="2.6" height="8.8" rx="0.7" />
          </svg>
        ) : (
          <svg viewBox="0 0 12 12" aria-hidden="true">
            <path d="M3.3 1.9c0-.6.6-.9 1.1-.6l6.2 3.9c.5.3.5 1 0 1.3l-6.2 3.9c-.5.3-1.1 0-1.1-.6z" />
          </svg>
        )}
      </button>
      <span className="tool-timeline-time" aria-hidden="true">
        {timeLabel(time)}
      </span>
      <div
        className="tool-timeline-track"
        role="slider"
        tabIndex={0}
        aria-label={TRACK_NAME}
        aria-valuemin={0}
        aria-valuemax={TIMELINE_SECONDS}
        aria-valuenow={Math.round(clampTime(time) * 10) / 10}
        aria-valuetext={secondsLabel(time)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => finishPress(event, timeAt(event))}
        onPointerCancel={(event) => finishPress(event, pendingRef.current ?? time)}
        onLostPointerCapture={(event) => finishPress(event, pendingRef.current ?? time)}
        onKeyDown={handleKeyDown}
      >
        <div className="tool-timeline-fill" style={{ width: reach }} />
        <div className="tool-timeline-playhead" style={{ left: reach }} />
      </div>
    </div>
  )
}
