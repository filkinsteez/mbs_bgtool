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

/** Export video, under Export: a button, and while the export runs a bar with its progress and Cancel beside it. */
export function VideoExportRow({ status, progress, onExport, onCancel }: { status: VideoStatus; progress: number; onExport: () => void; onCancel: () => void }) {
  if (status === 'busy') {
    const percent = Math.round(Math.min(1, Math.max(0, progress)) * 100)
    return (
      <div className="tool-progress-row">
        <div className="tool-progress" role="progressbar" aria-label="Exporting video" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <div className="tool-progress-fill" style={{ width: `${percent}%` }} />
          <span className="tool-progress-label">{VIDEO_BUSY_LABEL}</span>
          <span className="tool-progress-value">{percent}%</span>
        </div>
        <button type="button" className="dialkit-button" onClick={onCancel}>
          {CANCEL_LABEL}
        </button>
      </div>
    )
  }
  return (
    <button type="button" className="dialkit-button" onClick={onExport}>
      {status === 'failed' ? VIDEO_FAILED_LABEL : VIDEO_LABEL}
    </button>
  )
}
