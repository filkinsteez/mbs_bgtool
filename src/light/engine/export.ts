import type { Preset, Scene } from '../scene'
import { filterFileTag } from './filters'
import { FORMAT_SIZES, type ExportFormat } from './frame'
import { LightRenderer, type RenderOptions } from './renderer'

export {
  DEVICE_FRAMES,
  EXPORT_ASPECTS,
  EXPORT_FORMATS,
  EXPORT_SIZES,
  FORMAT_SIZES,
  frameAspect,
  isDeviceFormat,
  type DeviceFormat,
  type DeviceFrame,
  type ExportAspect,
  type ExportFormat,
  type FrameSize,
} from './frame'

export interface ExportRequest {
  /** A format's size (a ratio at 4K, `16:9`, or a device, `iphone-16`), or give width and height. */
  aspect?: ExportFormat
  width?: number
  height?: number
  /** 2 by default, as the deck asks. */
  supersample?: RenderOptions['supersample']
  /** File name parts that follow the seed, such as control values (`i50`). */
  nameParts?: readonly string[]
}

export interface ExportResult {
  blob: Blob
  fileName: string
  width: number
  height: number
}

export function exportSize(request: ExportRequest): { width: number; height: number; label: string } {
  if (request.aspect) {
    const size = FORMAT_SIZES[request.aspect]
    return { ...size, label: request.aspect.replace(':', 'x') }
  }
  if (!request.width || !request.height) throw new Error('Export needs an aspect or a width and height.')
  return { width: Math.round(request.width), height: Math.round(request.height), label: `${Math.round(request.width)}x${Math.round(request.height)}` }
}

/**
 * JPEG quality of exports. Below 1 the browser's encoder drops the dither in dark gradients, which come back as 8 px
 * blocks and stepped bands once their contrast is raised (0.95 and 0.98 too); at 1 a 4K export is about 4 MB.
 */
export const JPEG_QUALITY = 1

/**
 * `<recipe>-<pack or reference id>-<aspect>-seed<seed>.jpg`. Name parts follow the seed, and a filter that is on
 * adds its name and strength last (`-i50-s50-h28-grain50`).
 */
export function exportFileName(
  preset: Pick<Preset, 'pack' | 'referenceId' | 'id'> & { scene: Pick<Scene, 'recipe' | 'seed'> & Partial<Pick<Scene, 'output'>> },
  sizeLabel: string,
  nameParts: readonly string[] = [],
): string {
  const source = preset.pack ?? preset.referenceId ?? preset.id
  const parts = nameParts.map((part) => `-${part}`).join('')
  return `${preset.scene.recipe}-${source}-${sizeLabel}-seed${preset.scene.seed}${parts}${filterFileTag(preset.scene.output)}.jpg`
}

/** Encodes top-down RGBA8 pixels as a JPEG. Every alpha must be 255: the opaque canvas drops it. */
export async function encodeJpeg(pixels: Uint8Array<ArrayBuffer>, width: number, height: number): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height)
  try {
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('2D canvas is not available for JPEG encoding.')
    const image = new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength), width, height)
    context.putImageData(image, 0, 0)
    return await canvas.convertToBlob({ type: 'image/jpeg', quality: JPEG_QUALITY })
  } finally {
    canvas.width = 0
    canvas.height = 0
  }
}

/**
 * Renders a preset on its own offscreen renderer (preview canvases stay
 * untouched) and returns a JPEG. Throws a LightEngineError when the context is
 * lost or the GPU runs out of memory, so a caller can retry at 1x.
 */
export async function exportPreset(preset: Preset, request: ExportRequest): Promise<ExportResult> {
  const { width, height, label } = exportSize(request)
  const renderer = new LightRenderer()
  try {
    renderer.render(preset.scene, { width, height, supersample: request.supersample ?? 2 })
    renderer.gpu.checkErrors()
    const pixels = renderer.readPixels()
    const blob = await encodeJpeg(pixels, width, height)
    return { blob, fileName: exportFileName(preset, label, request.nameParts), width, height }
  } finally {
    renderer.dispose()
  }
}
