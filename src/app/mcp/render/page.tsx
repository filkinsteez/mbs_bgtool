'use client'

import { useEffect } from 'react'
import { encodeJpeg, exportFileName, exportSize, LightRenderer, type Scene } from '@/light'
import type { ExportRenderRequest, ExportRenderResponse, HeadlineOverlay, McpRenderApi, PreviewRenderRequest, PreviewRenderResponse, ProbeRenderRequest, ProbeRenderResponse, RendererInfo } from '@/mcp/renderTypes'
import { controlNameParts, exportRequest } from '@/tool/exportImage'
import { customMix, drawnMix, frameSize, isLight, parseQuery, sceneLook, type ToolState } from '@/tool/state'
import { picksAspect, toolScene, type ScenePicks } from '@/tool/toolScene'

/** Smaller GPU texture pool budget for headless software rendering (browser tool defaults to 256 MB). */
const HEADLESS_POOL_BYTES = 64 * 1024 * 1024
/** Bounds per-tile RGBA16F memory during 4K headless exports (1024x1024x8 = 8 MB vs 33 MB at 2048). */
const HEADLESS_EXPORT_TILE_SIZE = 1024

declare global {
  interface Window {
    mcpRender?: McpRenderApi
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunks: string[] = []
  for (let i = 0; i < bytes.length; i += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 0x8000)))
  }
  return btoa(chunks.join(''))
}

function buildStateScene(query: string): { state: ToolState; picks: ScenePicks; scene: Scene } {
  const clean = query.startsWith('?') ? query.slice(1) : query
  const state = parseQuery(new URLSearchParams(clean))
  const frame = frameSize(state)
  const picks: ScenePicks = {
    look: sceneLook(state),
    pack: state.pack,
    seed: state.seed,
    frame: { width: frame.width, height: frame.height },
    filter: state.filter,
    strength: state.strength,
    asymmetrical: state.asymmetrical,
    shares: [...drawnMix(state).shares],
    ground: isLight(state) ? 1 : 0,
  }
  return { state, picks, scene: toolScene(picks, state.drag) }
}

function scaledDimensions(frameWidth: number, frameHeight: number, maxLongSide: number): { width: number; height: number } {
  const scale = Math.min(1, maxLongSide / Math.max(frameWidth, frameHeight))
  return {
    width: Math.max(16, Math.round(frameWidth * scale)),
    height: Math.max(16, Math.round(frameHeight * scale)),
  }
}

function resolvedFontFamily(): string {
  const bodyFont = getComputedStyle(document.body).fontFamily
  return bodyFont && bodyFont.trim().length > 0 ? bodyFont : 'system-ui, -apple-system, sans-serif'
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
  const paragraphs = text.replace(/\r\n/g, '\n').split('\n')
  const lines: string[] = []
  for (const paragraph of paragraphs) {
    const words = paragraph.trim().split(/\s+/).filter(Boolean)
    if (words.length === 0) continue
    let current = ''
    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word
      if (ctx.measureText(candidate).width <= maxWidth || !current) {
        current = candidate
      } else {
        lines.push(current)
        current = word
        if (lines.length >= maxLines) return lines
      }
    }
    if (current) lines.push(current)
    if (lines.length >= maxLines) return lines.slice(0, maxLines)
  }
  return lines.slice(0, maxLines)
}

function drawHeadline(ctx: CanvasRenderingContext2D, width: number, height: number, overlay: HeadlineOverlay): void {
  const { region, text, color } = overlay
  const padX = Math.max(10, Math.round(width * 0.035))
  const padY = Math.max(10, Math.round(height * 0.04))
  const boxX = Math.round(region.x * width) + padX
  const boxY = Math.round(region.y * height) + padY
  const boxW = Math.max(40, Math.round(region.width * width) - padX * 2)
  const boxH = Math.max(32, Math.round(region.height * height) - padY * 2)

  const family = resolvedFontFamily()
  const shortSide = Math.min(width, height)
  let fontSize = Math.max(14, Math.round(shortSide * 0.085))
  let lines: string[] = []

  // Fit headline inside the requested region by stepping font size down when needed.
  for (let step = 0; step < 8; step++) {
    ctx.font = `600 ${fontSize}px ${family}`
    lines = wrapLines(ctx, text, boxW, 6)
    const lineHeight = fontSize * 1.16
    const totalHeight = lines.length * lineHeight
    const widest = Math.max(0, ...lines.map((line) => ctx.measureText(line).width))
    if (totalHeight <= boxH && widest <= boxW + 2) break
    fontSize = Math.max(12, Math.round(fontSize * 0.86))
  }

  const lineHeight = fontSize * 1.16
  const totalHeight = lines.length * lineHeight
  const centerX = region.x + region.width / 2
  const align: CanvasTextAlign = centerX < 0.4 ? 'left' : centerX > 0.6 ? 'right' : 'center'
  const textX = align === 'left' ? boxX : align === 'right' ? boxX + boxW : boxX + boxW / 2
  const centerY = region.y + region.height / 2
  const startY =
    centerY < 0.35
      ? boxY
      : centerY > 0.65
        ? Math.max(boxY, boxY + boxH - totalHeight)
        : boxY + Math.max(0, (boxH - totalHeight) / 2)

  ctx.save()
  ctx.font = `600 ${fontSize}px ${family}`
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.textBaseline = 'top'
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], textX, startY + i * lineHeight, boxW)
  }
  ctx.restore()
}

function drawBadge(ctx: CanvasRenderingContext2D, width: number, height: number, label: string, overlay?: HeadlineOverlay): void {
  const family = resolvedFontFamily()
  const margin = Math.max(10, Math.round(Math.min(width, height) * 0.03))
  const size = Math.max(24, Math.round(Math.min(width, height) * 0.07))
  // Keep badge out of the top-left if the headline region occupies the top-left corner.
  const placeRight = Boolean(overlay && overlay.region.x < 0.25 && overlay.region.y < 0.25)
  const x = placeRight ? width - margin - size : margin
  const y = margin

  ctx.save()
  ctx.fillStyle = 'rgba(13, 14, 16, 0.78)'
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)'
  ctx.lineWidth = 1
  const radius = Math.round(size * 0.22)
  ctx.beginPath()
  ctx.roundRect(x, y, size, size, radius)
  ctx.fill()
  ctx.stroke()

  ctx.font = `600 ${Math.round(size * 0.56)}px ${family}`
  ctx.fillStyle = '#FFFFFF'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, x + size / 2, y + size / 2 + 0.5)
  ctx.restore()
}

export default function McpRenderPage() {
  useEffect(() => {
    let renderer: LightRenderer | null = null
    try {
      const canvas = document.createElement('canvas')
      renderer = new LightRenderer(canvas, { maxPoolBytes: HEADLESS_POOL_BYTES, maxPoolRenders: 1 })
      const gl = renderer.gpu.gl
      const debug = gl.getExtension('WEBGL_debug_renderer_info')
      const rendererInfo: RendererInfo = {
        webglRenderer: debug ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL)) : String(gl.getParameter(gl.RENDERER)),
        maxTextureSize: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)),
        hasFloatTargets: Boolean(gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float')),
        hasOffscreenCanvas: typeof OffscreenCanvas !== 'undefined',
      }

      const activeRenderer = renderer

      const api: McpRenderApi = {
        info() {
          return rendererInfo
        },

        renderProbe(request: ProbeRenderRequest): ProbeRenderResponse {
          const start = performance.now()
          const { picks, scene } = buildStateScene(request.query)
          const { width, height } = scaledDimensions(picks.frame.width, picks.frame.height, request.maxLongSide ?? 280)
          activeRenderer.render(scene, {
            width,
            height,
            aspect: picksAspect(picks),
            supersample: 1,
            dither: false,
          })
          const pixels = activeRenderer.readPixels()
          return {
            width,
            height,
            rgbaBase64: bytesToBase64(pixels),
            ms: performance.now() - start,
          }
        },

        async renderPreview(request: PreviewRenderRequest): Promise<PreviewRenderResponse> {
          const start = performance.now()
          const { picks, scene } = buildStateScene(request.query)
          const { width, height } = scaledDimensions(picks.frame.width, picks.frame.height, request.maxLongSide ?? 640)
          activeRenderer.render(scene, {
            width,
            height,
            aspect: picksAspect(picks),
            supersample: request.supersample ?? 1,
            dither: request.dither ?? true,
          })
          const pixels = activeRenderer.readPixels()

          if (request.overlay || request.label) {
            await document.fonts.ready
          }

          const outCanvas = document.createElement('canvas')
          outCanvas.width = width
          outCanvas.height = height
          let jpegBytes: Uint8Array
          try {
            const ctx = outCanvas.getContext('2d', { alpha: false })
            if (!ctx) throw new Error('2D canvas is not available for preview encoding.')
            const imageData = new ImageData(new Uint8ClampedArray(pixels.buffer, pixels.byteOffset, pixels.byteLength), width, height)
            ctx.putImageData(imageData, 0, 0)

            if (request.overlay) drawHeadline(ctx, width, height, request.overlay)
            if (request.label) drawBadge(ctx, width, height, request.label, request.overlay)

            const blob = await new Promise<Blob>((resolve, reject) => {
              outCanvas.toBlob((result) => (result ? resolve(result) : reject(new Error('Preview JPEG encoding failed.'))), 'image/jpeg', request.quality ?? 0.86)
            })
            jpegBytes = new Uint8Array(await blob.arrayBuffer())
          } finally {
            outCanvas.width = 0
            outCanvas.height = 0
          }
          return {
            width,
            height,
            mimeType: 'image/jpeg',
            imageBase64: bytesToBase64(jpegBytes),
            ...(request.includeRgba ? { rgbaBase64: bytesToBase64(pixels) } : {}),
            ms: performance.now() - start,
          }
        },

        async renderExport(request: ExportRenderRequest): Promise<ExportRenderResponse> {
          const start = performance.now()
          const { state, picks, scene } = buildStateScene(request.query)
          const preset = { id: 'tool', pack: state.pack, scene }
          const nameParts = controlNameParts({ drag: state.drag, mix: customMix(state) })
          const size = exportRequest(state.format === 'custom' ? picks.frame : state.format)
          const { width, height, label } = exportSize(size)
          const fileName = exportFileName(preset, label, nameParts)

          // Reuse the single activeRenderer WebGL2 context and default to 1x supersample for headless MCP exports so
          // 4K renders stay within serverless memory limits without compiling a second WebGL context.
          let supersample: 1 | 2 = request.supersample ?? 1
          let retryReason: string | undefined
          const renderAt = (factor: 1 | 2) => {
            activeRenderer.render(scene, {
              width,
              height,
              aspect: picksAspect(picks),
              supersample: factor,
              tileSize: HEADLESS_EXPORT_TILE_SIZE,
            })
            activeRenderer.gpu.checkErrors()
            return activeRenderer.readPixels()
          }

          let pixels: Uint8Array<ArrayBuffer>
          try {
            pixels = renderAt(supersample)
          } catch (error) {
            if (supersample === 1) throw error
            retryReason = error instanceof Error ? error.message : String(error)
            supersample = 1
            pixels = renderAt(1)
          } finally {
            // Free the 4K RGBA8 output target and pooled tiles before JPEG encoding allocates its 2D canvas.
            activeRenderer.releaseOutput()
          }

          const blob = await encodeJpeg(pixels, width, height)
          const jpegBytes = new Uint8Array(await blob.arrayBuffer())
          return {
            fileName,
            width,
            height,
            supersample,
            ...(retryReason ? { retryReason } : {}),
            jpegBase64: bytesToBase64(jpegBytes),
            bytes: jpegBytes.byteLength,
            ms: performance.now() - start,
          }
        },
      }

      window.mcpRender = api
      document.documentElement.dataset.mcpRender = 'ready'
    } catch (error) {
      document.documentElement.dataset.mcpRender = 'error'
      document.documentElement.dataset.mcpRenderError = error instanceof Error ? error.message : String(error)
    }

    return () => {
      delete window.mcpRender
      renderer?.dispose()
      renderer = null
    }
  }, [])

  return <main style={{ padding: 16, fontFamily: 'var(--font-optimistic), system-ui, sans-serif' }}>MBS MCP Renderer</main>
}
