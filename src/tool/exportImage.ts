import { exportPreset, type ControlValues, type ExportFormat, type ExportRequest, type FrameSize, type PackId, type Scene } from '@/light'
import { clampDrag } from './controls'

export interface ExportOutcome {
  fileName: string
  width: number
  height: number
  supersample: 1 | 2
  ms: number
  /** Why the 2x render failed, when it fell back to 1x. */
  retryReason?: string
}

/**
 * The control values an export's file name carries: the ones the user sets. Intensity, softness and the mood control
 * are fixed per mood, and with a line the mood control follows from the line.
 */
export type NamedControls = Pick<ControlValues, 'drag'> & {
  /** The color mix as the link writes it ("meta-blue:25,cyan:75"), when it isn't the pack's default. */
  mix?: string | null
}

/** Line ends are kept to 0.001 of the frame, so tenths of a percent tell any two lines apart. */
const framePercent = (value: number) => String(Math.round(value * 1000) / 10)

/**
 * File name parts for the controls, at the precision the URL keeps them: `mix-meta-blue25,cyan75` for a mix that isn't
 * the pack's default, and when the user dragged a line, `from20,80-to75,30` (its ends in percent of the frame's width
 * and height). None for the default mix and no line.
 */
export function controlNameParts(controls: NamedControls): string[] {
  const parts = controls.mix ? [`mix-${controls.mix.replaceAll(':', '')}`] : []
  const line = controls.drag ? clampDrag(controls.drag) : undefined
  if (line) parts.push(`from${line.from.map(framePercent).join(',')}`, `to${line.to.map(framePercent).join(',')}`)
  return parts
}

export function download(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

/**
 * The export's size and the name it gives the file: a format's size by the format (`16x9`, `iphone-16`), or a custom
 * size in pixels by its width and height (`1200x628`).
 */
export function exportRequest(format: ExportFormat | FrameSize): Pick<ExportRequest, 'aspect' | 'width' | 'height'> {
  return typeof format === 'string' ? { aspect: format } : { width: format.width, height: format.height }
}

/**
 * Renders the scene at the format's size (4K for a ratio, the screen's pixels for a device) or at a custom size, at 2x,
 * and downloads it; retries at 1x if 2x fails. The file name names the format (`16x9`, `iphone-16`) or the custom size
 * (`1200x628`) and, given the controls, their values.
 */
export async function exportImage(scene: Scene, pack: PackId, format: ExportFormat | FrameSize, controls?: NamedControls): Promise<ExportOutcome> {
  const preset = { id: 'tool', pack, scene }
  const nameParts = controls ? controlNameParts(controls) : []
  const size = exportRequest(format)
  const start = performance.now()
  let supersample: 1 | 2 = 2
  let retryReason: string | undefined
  let result
  try {
    result = await exportPreset(preset, { ...size, supersample: 2, nameParts })
  } catch (error) {
    retryReason = error instanceof Error ? error.message : String(error)
    supersample = 1
    result = await exportPreset(preset, { ...size, supersample: 1, nameParts })
  }
  download(result.blob, result.fileName)
  return { fileName: result.fileName, width: result.width, height: result.height, supersample, ms: performance.now() - start, retryReason }
}
