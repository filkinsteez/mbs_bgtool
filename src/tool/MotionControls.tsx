import { useLayoutEffect, useRef, type MouseEvent } from 'react'
import type { VideoStatus } from './useMotion'

export const PLAY_LABEL = 'Play'
export const STOP_LABEL = 'Stop'
export const VIDEO_LABEL = 'Export video'
export const VIDEO_BUSY_LABEL = 'Exporting…'
export const VIDEO_FAILED_LABEL = "Couldn't export video"
export const CANCEL_LABEL = 'Cancel'

/** Play, under Shuffle: grows the line in the preview; Stop while it runs. */
export function PlayButton({ playing, onToggle }: { playing: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="dialkit-button" onClick={onToggle}>
      {playing ? STOP_LABEL : PLAY_LABEL}
    </button>
  )
}

/**
 * Export video, under Export: a button, and while the export runs a bar with its progress and Cancel beside it. When
 * the button or Cancel had the focus and goes as the other takes its place, the focus moves to the other, so the
 * keyboard stays on the row; focus elsewhere stays where it is.
 */
export function VideoExportRow({ status, progress, onExport, onCancel }: { status: VideoStatus; progress: number; onExport: () => void; onCancel: () => void }) {
  const buttonRef = useRef<HTMLButtonElement>(null)
  const cancelRef = useRef<HTMLButtonElement>(null)
  const restoreRef = useRef(false)
  const busy = status === 'busy'

  useLayoutEffect(() => {
    const restore = restoreRef.current
    restoreRef.current = false
    const lost = document.activeElement === null || document.activeElement === document.body
    if (restore && lost) (busy ? cancelRef : buttonRef).current?.focus()
  }, [busy])

  const press = (action: () => void) => (event: MouseEvent<HTMLButtonElement>) => {
    restoreRef.current = document.activeElement === event.currentTarget
    action()
  }

  if (busy) {
    const percent = Math.round(Math.min(1, Math.max(0, progress)) * 100)
    return (
      <div className="tool-progress-row">
        <div className="tool-progress" role="progressbar" aria-label="Exporting video" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <div className="tool-progress-fill" style={{ width: `${percent}%` }} />
          <span className="tool-progress-label">{VIDEO_BUSY_LABEL}</span>
          <span className="tool-progress-value">{percent}%</span>
        </div>
        <button
          ref={cancelRef}
          type="button"
          className="dialkit-button"
          onClick={press(onCancel)}
          onFocus={() => {
            restoreRef.current = true
          }}
          onBlur={() => {
            restoreRef.current = false
          }}
        >
          {CANCEL_LABEL}
        </button>
      </div>
    )
  }
  return (
    <button ref={buttonRef} type="button" className="dialkit-button" onClick={press(onExport)}>
      {status === 'failed' ? VIDEO_FAILED_LABEL : VIDEO_LABEL}
    </button>
  )
}
