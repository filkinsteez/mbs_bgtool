import type { LightDrag } from './controls'
import { easedProgress, lineAt, MOTION_HOLD_SECONDS, MOTION_SECONDS } from './motion'
import { shareAt, type Pace } from './motionPace'
import { toQuery, type ToolState } from './state'

/**
 * The timeline under the preview (owner, 2026-11-30 and 2026-12-09): defaults to Export video's 5 s clip (4 s of growth
 * along the path, then 1 s holding the full path), and supports changing total duration and the reveal end keyframe.
 */
export const TIMELINE_SECONDS = MOTION_SECONDS + MOTION_HOLD_SECONDS
/** Bounds for user-edited timeline duration, in seconds. */
export const MIN_DURATION = 1
export const MAX_DURATION = 30
/** Shortest reveal segment allowed when dragging the end keyframe, in seconds. */
export const MIN_REVEAL = 0.5
/** Snap step for dragging or nudging the end keyframe, in seconds. */
export const REVEAL_STEP = 0.1
/** How far an arrow key moves the playhead, and with Shift or Page Up and Page Down. */
export const TIME_STEP = 0.1
export const TIME_BIG_STEP = 1

const roundTenth = (seconds: number) => Math.round(seconds * 10) / 10

export const clampTime = (seconds: number, duration: number = TIMELINE_SECONDS) =>
  Number.isFinite(seconds) ? Math.min(duration, Math.max(0, seconds)) : 0

/** Clamps a clip duration to MIN_DURATION..MAX_DURATION, rounded to 0.1 s. */
export function clampDuration(seconds: number): number {
  if (!Number.isFinite(seconds)) return TIMELINE_SECONDS
  return Math.min(MAX_DURATION, Math.max(MIN_DURATION, roundTenth(seconds)))
}

/**
 * Reads a duration from the inline numeric input: accepts whole numbers or one decimal place, strips spaces, commas,
 * and a trailing "s", clamps to MIN_DURATION..MAX_DURATION, and falls back to `current` when empty or not a number.
 */
export function readDuration(text: string, current: number): number {
  const typed = text.replace(/[\s,]/g, '').replace(/s$/i, '')
  const value = Number(typed)
  return typed === '' || !Number.isFinite(value) ? current : clampDuration(value)
}

/** Formats a duration for the inline numeric field: whole numbers without ".0", fractional values to one decimal. */
export function formatDuration(seconds: number): string {
  const rounded = roundTenth(seconds)
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1)
}

/** Clamps the reveal end time to [min(MIN_REVEAL, duration), duration], snapped to REVEAL_STEP. */
export function clampRevealEnd(seconds: number, duration: number = TIMELINE_SECONDS): number {
  const safeDuration = duration > 0 ? duration : TIMELINE_SECONDS
  const low = Math.min(MIN_REVEAL, safeDuration)
  if (!Number.isFinite(seconds)) return Math.min(MOTION_SECONDS, safeDuration)
  const snapped = Math.round(seconds / REVEAL_STEP) * REVEAL_STEP
  return Math.min(safeDuration, Math.max(low, Math.round(snapped * 1000) / 1000))
}

/** Scales `revealEnd` proportionally when total duration changes, preserving the reveal-to-duration ratio. */
export function scaleRevealEnd(revealEnd: number, fromDuration: number, toDuration: number): number {
  const safeFrom = fromDuration > 0 ? fromDuration : TIMELINE_SECONDS
  const ratio = Math.min(1, Math.max(0, revealEnd / safeFrom))
  return clampRevealEnd(roundTenth(ratio * toDuration), toDuration)
}

/** The share of the path the light's line covers at `seconds`: the start share at 0, eased and paced, all of it from `revealEnd` on. */
export function shareAtTime(pace: Pace, seconds: number, revealEnd: number = MOTION_SECONDS): number {
  return seconds >= revealEnd - 1e-9 ? 1 : shareAt(pace, easedProgress(Math.max(0, seconds), revealEnd))
}

/** The light's line at `seconds`: from the path's start, `shareAtTime` of the way along it, and the path itself from `revealEnd` on. */
export function lineAtTime(path: LightDrag, pace: Pace, seconds: number, revealEnd: number = MOTION_SECONDS): LightDrag {
  return lineAt(path, shareAtTime(pace, seconds, revealEnd))
}

/** Seconds to one decimal, rounded down, so the time reads the end only at the end: "1.2 s". */
export function secondsLabel(seconds: number, duration: number = TIMELINE_SECONDS): string {
  return `${(Math.floor(clampTime(seconds, duration) * 10 + 1e-6) / 10).toFixed(1)} s`
}

/** The time at a point on the track, given the track's left edge and width, all in CSS pixels. */
export function timeAtPoint(x: number, left: number, width: number, duration: number = TIMELINE_SECONDS): number {
  return clampTime(((x - left) / Math.max(width, 1)) * duration, duration)
}

/** One key step from `seconds`: to the next multiple of `step` up (a positive step) or down, so the time reads round. */
export function stepTime(seconds: number, step: number, duration: number = TIMELINE_SECONDS): number {
  const size = Math.abs(step)
  const marks = step > 0 ? Math.floor(seconds / size + 1e-6) + 1 : Math.ceil(seconds / size - 1e-6) - 1
  return clampTime(Math.round(marks * size * 1000) / 1000, duration)
}

export type TickKind = 'major' | 'medium' | 'fine'

export interface RulerTick {
  time: number
  /** Position along the track, 0 to 1. */
  share: number
  kind: TickKind
  /** Text shown on the ruler (e.g. "0s", "1s"), or null for unlabeled ticks. */
  label: string | null
  /** Horizontal alignment relative to the tick mark. */
  align: 'left' | 'center' | 'right'
}

const LABEL_STEPS = [1, 2, 5, 10] as const
/** Minimum CSS pixel spacing between two labeled ticks so numbers never overlap. */
const MIN_LABEL_PX = 48

/**
 * Generates ruler tick marks and second labels for `duration` seconds across `trackWidth` CSS pixels.
 * Keeps whole-second major ticks, adds sub-second ticks where space permits, and skips intermediate labels
 * neatly when narrow or long so labels never crowd.
 */
export function rulerTicks(duration: number, trackWidth = 700): RulerTick[] {
  const safeDuration = duration > 0 ? duration : TIMELINE_SECONDS
  const safeWidth = Math.max(trackWidth, 1)
  const pxPerSecond = safeWidth / safeDuration

  const majorStep = pxPerSecond >= 12 ? 1 : pxPerSecond >= 6 ? 2 : 5
  const labelStep = LABEL_STEPS.find((step) => step >= majorStep && step % majorStep === 0 && step * pxPerSecond >= MIN_LABEL_PX) ?? 10
  const minorStep = pxPerSecond >= 72 ? 0.25 : pxPerSecond >= 24 ? 0.5 : majorStep

  // Collect ticks on a quarter-second (0.25 s) integer grid to avoid floating-point drift.
  const units = Math.round(minorStep * 4)
  const totalQuarterSteps = Math.floor(safeDuration * 4 + 1e-6)
  const ticks: RulerTick[] = []
  let lastLabeledTime = -Infinity

  for (let q = 0; q <= totalQuarterSteps; q += units) {
    const time = q / 4
    const isMajor = q % (majorStep * 4) === 0
    const isHalf = q % 2 === 0
    const kind: TickKind = isMajor ? 'major' : isHalf ? 'medium' : 'fine'
    const atStart = q === 0
    const atEnd = Math.abs(time - safeDuration) < 1e-6
    const wantsLabel = atStart || (isMajor && q % (labelStep * 4) === 0)
    // Skip a penultimate label if it would crowd the end label.
    const crowdsEnd = !atEnd && !atStart && (safeDuration - time) * pxPerSecond < MIN_LABEL_PX * 0.72
    const showLabel = wantsLabel && !crowdsEnd
    if (showLabel) lastLabeledTime = time
    ticks.push({
      time,
      share: time / safeDuration,
      kind,
      label: showLabel ? `${formatDuration(time)}s` : null,
      align: atStart ? 'left' : atEnd ? 'right' : 'center',
    })
  }

  // Always include an end tick at `duration` (e.g. for fractional durations like 2.5 s or when duration isn't on the step grid).
  const last = ticks[ticks.length - 1]
  if (!last || Math.abs(last.time - safeDuration) > 1e-6) {
    const showEndLabel = (safeDuration - lastLabeledTime) * pxPerSecond >= MIN_LABEL_PX * 0.72
    ticks.push({
      time: safeDuration,
      share: 1,
      kind: 'major',
      label: showEndLabel ? `${formatDuration(safeDuration)}s` : null,
      align: 'right',
    })
  } else if (last.label === null && (safeDuration - lastLabeledTime) * pxPerSecond >= MIN_LABEL_PX * 0.72) {
    last.kind = 'major'
    last.label = `${formatDuration(safeDuration)}s`
    last.align = 'right'
  }

  return ticks
}

/**
 * What moves the playhead to the end when it changes: the link, with the path as its line. A change in the panel, a
 * drag, a double-click or a step through the history changes it. The timeline keeping the mood's default line as the
 * line, as if it had been dragged, doesn't, since the path stays the same.
 */
export function timelineKey(state: ToolState, path: LightDrag): string {
  return toQuery({ ...state, drag: path })
}
