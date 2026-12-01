import type { LightDrag } from './controls'
import { easedProgress, lineAt, MOTION_HOLD_SECONDS, MOTION_SECONDS } from './motion'
import { shareAt, type Pace } from './motionPace'
import { toQuery, type ToolState } from './state'

/**
 * The timeline under the preview (owner, 2026-11-30: "for motion i think we need a timeline and path"): as long as
 * Export video's clip, the light's line growing along the path for MOTION_SECONDS, then the whole path for
 * MOTION_HOLD_SECONDS.
 */
export const TIMELINE_SECONDS = MOTION_SECONDS + MOTION_HOLD_SECONDS
/** How far an arrow key moves the playhead, and with Shift or Page Up and Page Down. */
export const TIME_STEP = 0.1
export const TIME_BIG_STEP = 1

export const clampTime = (seconds: number) => (Number.isFinite(seconds) ? Math.min(TIMELINE_SECONDS, Math.max(0, seconds)) : 0)

/** The share of the path the light's line covers at `seconds`: the start share at 0, eased and paced, all of it from MOTION_SECONDS on. */
export function shareAtTime(pace: Pace, seconds: number): number {
  return seconds >= MOTION_SECONDS ? 1 : shareAt(pace, easedProgress(Math.max(0, seconds)))
}

/** The light's line at `seconds`: from the path's start, `shareAtTime` of the way along it, and the path itself from MOTION_SECONDS on. */
export function lineAtTime(path: LightDrag, pace: Pace, seconds: number): LightDrag {
  return lineAt(path, shareAtTime(pace, seconds))
}

/** Seconds to one decimal, rounded down, so the time reads the end only at the end: "1.2 s". */
export function secondsLabel(seconds: number): string {
  return `${(Math.floor(clampTime(seconds) * 10 + 1e-6) / 10).toFixed(1)} s`
}

/** The time beside the track: "1.2 s / 5.0 s". */
export const timeLabel = (seconds: number) => `${secondsLabel(seconds)} / ${secondsLabel(TIMELINE_SECONDS)}`

/** The time at a point on the track, given the track's left edge and width, all in CSS pixels. */
export function timeAtPoint(x: number, left: number, width: number): number {
  return clampTime(((x - left) / Math.max(width, 1)) * TIMELINE_SECONDS)
}

/** One key step from `seconds`: to the next multiple of `step` up (a positive step) or down, so the time reads round. */
export function stepTime(seconds: number, step: number): number {
  const size = Math.abs(step)
  const marks = step > 0 ? Math.floor(seconds / size + 1e-6) + 1 : Math.ceil(seconds / size - 1e-6) - 1
  return clampTime(Math.round(marks * size * 1000) / 1000)
}

/**
 * What moves the playhead to the end when it changes: the link, with the path as its line. A change in the panel, a
 * drag, a double-click or a step through the history changes it. The timeline keeping the mood's default line as the
 * line, as if it had been dragged, doesn't, since the path stays the same.
 */
export function timelineKey(state: ToolState, path: LightDrag): string {
  return toQuery({ ...state, drag: path })
}
