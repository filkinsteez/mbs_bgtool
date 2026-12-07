/** Normalized rectangle in frame units (0..1 from top-left). */
export interface NormalizedRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** Optional preview-only headline overlay drawn onto the MCP thumbnail canvas (never onto exported JPEGs). */
export interface HeadlineOverlay {
  readonly text: string
  readonly color: string
  readonly region: NormalizedRect
}

export interface PreviewRenderRequest {
  readonly query: string
  readonly maxLongSide?: number
  readonly supersample?: 1 | 2
  readonly dither?: boolean
  readonly label?: string
  readonly overlay?: HeadlineOverlay
  /** Also return clean top-down RGBA8 bytes of the background before any label/headline overlay. */
  readonly includeRgba?: boolean
  readonly quality?: number
}

export interface PreviewRenderResponse {
  readonly width: number
  readonly height: number
  readonly mimeType: 'image/jpeg'
  readonly imageBase64: string
  readonly rgbaBase64?: string
  readonly ms: number
}

export interface ProbeRenderRequest {
  readonly query: string
  readonly maxLongSide?: number
}

export interface ProbeRenderResponse {
  readonly width: number
  readonly height: number
  readonly rgbaBase64: string
  readonly ms: number
}

export interface ExportRenderRequest {
  readonly query: string
  /** Optional override (defaults to 1 in headless MCP exports to stay within serverless memory limits; 2 retries at 1 on failure). */
  readonly supersample?: 1 | 2
}

export interface ExportRenderResponse {
  readonly fileName: string
  readonly width: number
  readonly height: number
  readonly supersample: 1 | 2
  readonly retryReason?: string
  readonly jpegBase64: string
  readonly bytes: number
  readonly ms: number
}

export interface RendererInfo {
  readonly webglRenderer: string
  readonly maxTextureSize: number
  readonly hasFloatTargets: boolean
  readonly hasOffscreenCanvas: boolean
}

export interface McpRenderApi {
  info(): RendererInfo
  renderProbe(request: ProbeRenderRequest): ProbeRenderResponse
  renderPreview(request: PreviewRenderRequest): Promise<PreviewRenderResponse>
  renderExport(request: ExportRenderRequest): Promise<ExportRenderResponse>
}
