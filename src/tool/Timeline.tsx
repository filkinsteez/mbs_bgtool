import '@/styles/timeline.css'
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { MOTION_SECONDS } from './motion'
import {
  clampDuration,
  clampRevealEnd,
  clampTime,
  formatDuration,
  MIN_REVEAL,
  readDuration,
  REVEAL_STEP,
  rulerTicks,
  secondsLabel,
  stepTime,
  TIME_BIG_STEP,
  TIME_STEP,
  timeAtPoint,
  TIMELINE_SECONDS,
} from './motionTimeline'
import type { ScrubPhase } from './useMotion'

export const PLAY_LABEL = 'Play'
export const PAUSE_LABEL = 'Pause'
export const LOOP_LABEL = 'Loop'
const TIMELINE_NAME = 'Timeline'
const TRACK_NAME = 'Time'
const REVEAL_NAME = 'Reveal end'
const DURATION_NAME = 'Duration in seconds'
/** Horizontal inset inside the track so 0 s and end markers, diamonds, and the playhead cap stay unclipped. */
export const TRACK_INSET = 12
const DURATION_ARROW_STEP = 1
const DURATION_SHIFT_STEP = 5
const REVEAL_BIG_STEP = 0.5

export interface TimelineProps {
  time: number
  duration?: number
  revealEnd?: number
  playing: boolean
  loop?: boolean
  onToggle: () => void
  onToggleLoop?: () => void
  onScrub: (seconds: number, phase: ScrubPhase) => void
  onSeek: (seconds: number) => void
  onDurationChange?: (seconds: number) => void
  onRevealEndChange?: (seconds: number) => void
  /** The pointer or the focus came to the timeline. */
  onPrepare: () => void
}

const posAt = (share: number) => `calc(${TRACK_INSET}px + (100% - ${2 * TRACK_INSET}px) * ${share})`
const widthOf = (share: number) => `calc((100% - ${2 * TRACK_INSET}px) * ${share})`

function DurationField({ value, onChange }: { value: number; onChange: (seconds: number) => void }) {
  // The text being typed until Enter or blur commits it; null displays the current duration.
  const [typed, setTyped] = useState<string | null>(null)
  const selectOnMouseUpRef = useRef(false)

  function commit(next: number) {
    setTyped(null)
    if (next !== value) onChange(next)
  }

  function take() {
    if (typed !== null) commit(readDuration(typed, value))
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    event.stopPropagation()
    if (event.key === 'Enter') {
      event.preventDefault()
      take()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setTyped(null)
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const from = typed === null ? value : readDuration(typed, value)
      const step = (event.shiftKey ? DURATION_SHIFT_STEP : DURATION_ARROW_STEP) * (event.key === 'ArrowUp' ? 1 : -1)
      commit(clampDuration(from + step))
    }
  }

  return (
    <label className="tool-timeline-duration">
      <input
        className="tool-timeline-duration-input"
        type="text"
        inputMode="decimal"
        aria-label={DURATION_NAME}
        autoComplete="off"
        spellCheck={false}
        value={typed ?? formatDuration(value)}
        onFocus={(event) => {
          event.currentTarget.select()
          selectOnMouseUpRef.current = true
        }}
        onMouseUp={(event) => {
          if (!selectOnMouseUpRef.current) return
          selectOnMouseUpRef.current = false
          event.preventDefault()
        }}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={() => {
          selectOnMouseUpRef.current = false
          take()
        }}
        onKeyDown={onKeyDown}
      />
      <span className="tool-timeline-duration-unit" aria-hidden="true">
        s
      </span>
    </label>
  )
}

/**
 * The motion timeline under the preview (owner, 2026-11-30 and 2026-12-09):
 * - Left: Play/Pause button and Loop icon toggle.
 * - Center: Time ruler with whole-second labels and sub-second ticks, animation clip lane showing the reveal bar,
 *   hold region, start keyframe diamond, draggable end keyframe diamond (`revealEnd`), and a vertical playhead needle.
 * - Right: Inline numeric duration box (`5 s` by default, editable by typing + Enter or Arrow Up/Down).
 */
export function Timeline({
  time,
  duration = TIMELINE_SECONDS,
  revealEnd,
  playing,
  loop = false,
  onToggle,
  onToggleLoop,
  onScrub,
  onSeek,
  onDurationChange,
  onRevealEndChange,
  onPrepare,
}: TimelineProps) {
  const trackRef = useRef<HTMLDivElement>(null)
  const pressRef = useRef<number | null>(null)
  const revealPressRef = useRef<number | null>(null)
  const pendingRef = useRef<number | null>(null)
  const frameRef = useRef(0)
  const [trackWidth, setTrackWidth] = useState(700)
  const [scrubbing, setScrubbing] = useState(false)
  const [draggingReveal, setDraggingReveal] = useState(false)

  const safeDuration = clampDuration(duration)
  const safeReveal = clampRevealEnd(revealEnd ?? Math.min(MOTION_SECONDS, safeDuration), safeDuration)
  const clampedTime = clampTime(time, safeDuration)
  const share = clampedTime / safeDuration
  const revealShare = safeReveal / safeDuration
  const holdShare = Math.max(0, 1 - revealShare)
  const ticks = rulerTicks(safeDuration, trackWidth)

  useEffect(() => () => cancelAnimationFrame(frameRef.current), [])

  useEffect(() => {
    const element = trackRef.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const update = (width: number) => {
      const inner = Math.max(1, Math.round(width - 2 * TRACK_INSET))
      setTrackWidth((previous) => (previous === inner ? previous : inner))
    }
    update(element.getBoundingClientRect().width)
    const observer = new ResizeObserver(([entry]) => update(entry.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  const timeAtClientX = (clientX: number) => {
    const rect = trackRef.current?.getBoundingClientRect()
    if (!rect) return clampedTime
    return timeAtPoint(clientX, rect.left + TRACK_INSET, rect.width - 2 * TRACK_INSET, safeDuration)
  }

  const sendMove = () => {
    frameRef.current = 0
    const seconds = pendingRef.current
    pendingRef.current = null
    if (seconds !== null) onScrub(seconds, 'move')
  }

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (pressRef.current !== null || revealPressRef.current !== null || !event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    pressRef.current = event.pointerId
    setScrubbing(true)
    onScrub(timeAtClientX(event.clientX), 'start')
  }

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (event.pointerId !== pressRef.current) return
    pendingRef.current = timeAtClientX(event.clientX)
    if (!frameRef.current) frameRef.current = requestAnimationFrame(sendMove)
  }

  const finishPress = (event: PointerEvent<HTMLDivElement>, seconds: number) => {
    if (event.pointerId !== pressRef.current) return
    pressRef.current = null
    setScrubbing(false)
    cancelAnimationFrame(frameRef.current)
    frameRef.current = 0
    pendingRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    onScrub(seconds, 'end')
  }

  const handleRevealPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (revealPressRef.current !== null || pressRef.current !== null || !event.isPrimary || event.button !== 0) return
    event.currentTarget.setPointerCapture(event.pointerId)
    revealPressRef.current = event.pointerId
    setDraggingReveal(true)
    onPrepare()
    onRevealEndChange?.(clampRevealEnd(timeAtClientX(event.clientX), safeDuration))
  }

  const handleRevealPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (event.pointerId !== revealPressRef.current) return
    onRevealEndChange?.(clampRevealEnd(timeAtClientX(event.clientX), safeDuration))
  }

  const finishRevealPress = (event: PointerEvent<HTMLDivElement>, clientX: number | null) => {
    event.stopPropagation()
    if (event.pointerId !== revealPressRef.current) return
    revealPressRef.current = null
    setDraggingReveal(false)
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    if (clientX !== null) onRevealEndChange?.(clampRevealEnd(timeAtClientX(clientX), safeDuration))
  }

  const handleTrackKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const step = event.shiftKey ? TIME_BIG_STEP : TIME_STEP
    let next: number
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = stepTime(clampedTime, step, safeDuration)
        break
      case 'ArrowLeft':
      case 'ArrowDown':
        next = stepTime(clampedTime, -step, safeDuration)
        break
      case 'PageUp':
        next = stepTime(clampedTime, TIME_BIG_STEP, safeDuration)
        break
      case 'PageDown':
        next = stepTime(clampedTime, -TIME_BIG_STEP, safeDuration)
        break
      case 'Home':
        next = 0
        break
      case 'End':
        next = safeDuration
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

  const handleRevealKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    const step = event.shiftKey ? REVEAL_BIG_STEP : REVEAL_STEP
    let next: number
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowUp':
        next = clampRevealEnd(safeReveal + step, safeDuration)
        break
      case 'ArrowLeft':
      case 'ArrowDown':
        next = clampRevealEnd(safeReveal - step, safeDuration)
        break
      case 'Home':
        next = Math.min(MIN_REVEAL, safeDuration)
        break
      case 'End':
        next = safeDuration
        break
      case ' ':
        event.preventDefault()
        event.stopPropagation()
        onToggle()
        return
      default:
        return
    }
    event.preventDefault()
    event.stopPropagation()
    onRevealEndChange?.(next)
  }

  return (
    <div className="tool-timeline" role="group" aria-label={TIMELINE_NAME} onPointerEnter={onPrepare} onFocus={onPrepare}>
      <div className="tool-timeline-controls">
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
        <button
          type="button"
          className="tool-timeline-loop"
          aria-label={LOOP_LABEL}
          aria-pressed={loop}
          onClick={() => onToggleLoop?.()}
        >
          <svg viewBox="0 0 14 14" aria-hidden="true">
            <path d="M9.8 2.2l1.9 1.9-1.9 1.9" />
            <path d="M2.3 6.5V5.7a1.6 1.6 0 0 1 1.6-1.6h7.6" />
            <path d="M4.2 11.8l-1.9-1.9 1.9-1.9" />
            <path d="M11.7 7.5v.8a1.6 1.6 0 0 1-1.6 1.6H2.5" />
          </svg>
        </button>
      </div>

      <div
        ref={trackRef}
        className="tool-timeline-track"
        role="slider"
        tabIndex={0}
        aria-label={TRACK_NAME}
        aria-valuemin={0}
        aria-valuemax={safeDuration}
        aria-valuenow={Math.round(clampedTime * 10) / 10}
        aria-valuetext={secondsLabel(clampedTime, safeDuration)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={(event) => finishPress(event, timeAtClientX(event.clientX))}
        onPointerCancel={(event) => finishPress(event, pendingRef.current ?? clampedTime)}
        onLostPointerCapture={(event) => finishPress(event, pendingRef.current ?? clampedTime)}
        onKeyDown={handleTrackKeyDown}
      >
        <div className="tool-timeline-ruler" aria-hidden="true">
          {ticks.map((tick) => (
            <span
              key={tick.time}
              className={`tool-timeline-tick tool-timeline-tick-${tick.kind}`}
              style={{ left: posAt(tick.share) }}
            >
              {tick.label && <span className={`tool-timeline-tick-label tool-timeline-tick-label-${tick.align}`}>{tick.label}</span>}
            </span>
          ))}
        </div>

        <div className="tool-timeline-lane">
          <div className="tool-timeline-grid" aria-hidden="true">
            {ticks
              .filter((tick) => tick.kind === 'major')
              .map((tick) => (
                <span key={tick.time} className="tool-timeline-grid-line" style={{ left: posAt(tick.share) }} />
              ))}
          </div>

          <div
            className="tool-timeline-reveal"
            data-full={holdShare <= 1e-6 || undefined}
            style={{ left: `${TRACK_INSET}px`, width: widthOf(revealShare) }}
          />
          {holdShare > 1e-6 && (
            <div className="tool-timeline-hold" style={{ left: posAt(revealShare), width: widthOf(holdShare) }} />
          )}

          <span className="tool-timeline-keyframe-start" aria-hidden="true" style={{ left: `${TRACK_INSET}px` }} />

          <div
            className="tool-timeline-keyframe-handle"
            role="slider"
            tabIndex={0}
            aria-label={REVEAL_NAME}
            aria-valuemin={Math.min(MIN_REVEAL, safeDuration)}
            aria-valuemax={safeDuration}
            aria-valuenow={safeReveal}
            aria-valuetext={secondsLabel(safeReveal, safeDuration)}
            data-dragging={draggingReveal || undefined}
            style={{ left: posAt(revealShare) }}
            onPointerDown={handleRevealPointerDown}
            onPointerMove={handleRevealPointerMove}
            onPointerUp={(event) => finishRevealPress(event, event.clientX)}
            onPointerCancel={(event) => finishRevealPress(event, null)}
            onLostPointerCapture={(event) => finishRevealPress(event, null)}
            onKeyDown={handleRevealKeyDown}
          >
            <span className="tool-timeline-keyframe-diamond" aria-hidden="true" />
            {draggingReveal && <span className="tool-timeline-tip">{formatDuration(safeReveal)}s</span>}
          </div>
        </div>

        <div className="tool-timeline-playhead" style={{ left: posAt(share) }}>
          {scrubbing && <span className="tool-timeline-tip">{clampedTime.toFixed(1)}s</span>}
          <svg className="tool-timeline-playhead-cap" viewBox="0 0 10 10" aria-hidden="true">
            <path d="M1.5 0.5h7a1 1 0 0 1 1 1v4.1a1 1 0 0 1-.33.74L5.6 9.5a.9.9 0 0 1-1.2 0L.83 6.34A1 1 0 0 1 .5 5.6V1.5a1 1 0 0 1 1-1z" />
          </svg>
          <span className="tool-timeline-playhead-stem" aria-hidden="true" />
        </div>
      </div>

      <div className="tool-timeline-end">
        <DurationField value={safeDuration} onChange={(seconds) => onDurationChange?.(seconds)} />
      </div>
    </div>
  )
}
