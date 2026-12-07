import type { Browser, BrowserContext, Page } from 'playwright-core'
import type {
  ExportRenderRequest,
  ExportRenderResponse,
  PreviewRenderRequest,
  PreviewRenderResponse,
  ProbeRenderRequest,
  ProbeRenderResponse,
  RendererInfo,
} from './renderTypes'

export class RenderUnavailableError extends Error {
  readonly dependency: string

  constructor(message: string, dependency: string) {
    super(message)
    this.name = 'RenderUnavailableError'
    this.dependency = dependency
  }
}

export interface RenderedPreview {
  readonly width: number
  readonly height: number
  readonly mimeType: 'image/jpeg'
  readonly imageBase64: string
  readonly rgba?: Uint8Array
  readonly ms: number
}

export interface RenderedProbe {
  readonly width: number
  readonly height: number
  readonly rgba: Uint8Array
  readonly ms: number
}

export interface RenderedExport {
  readonly fileName: string
  readonly width: number
  readonly height: number
  readonly supersample: 1 | 2
  readonly retryReason?: string
  readonly jpeg: Buffer
  readonly bytes: number
  readonly ms: number
}

interface RenderSession {
  browser: Browser
  context: BrowserContext
  page: Page
  origin: string
  info: RendererInfo
}

let session: RenderSession | null = null
let queue: Promise<unknown> = Promise.resolve()
let cleanupRegistered = false

function registerShutdownCleanup(): void {
  if (cleanupRegistered) return
  cleanupRegistered = true
  const closeQuietly = () => {
    void closeRenderer()
  }
  process.once('SIGTERM', closeQuietly)
  process.once('SIGINT', closeQuietly)
  process.once('beforeExit', closeQuietly)
}

function serialize<T>(work: () => Promise<T>): Promise<T> {
  const next = queue.then(work, work)
  queue = next.then(
    () => undefined,
    () => undefined,
  )
  return next
}

async function launchBrowser(): Promise<Browser> {
  if (process.env.MCP_RENDER_DISABLED === '1') {
    throw new RenderUnavailableError('Server rendering is disabled by MCP_RENDER_DISABLED=1.', 'MCP_RENDER_DISABLED')
  }

  let chromium: typeof import('playwright-core')['chromium']
  try {
    ;({ chromium } = await import('playwright-core'))
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RenderUnavailableError(`Failed to load playwright-core on this runtime: ${detail}`, 'playwright-core')
  }

  const useSwiftShader = process.env.MCP_USE_SWIFTSHADER === '1'
  const swiftShaderArgs = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']

  if (process.env.MCP_CHROME_PATH) {
    return chromium.launch({
      executablePath: process.env.MCP_CHROME_PATH,
      headless: true,
      args: useSwiftShader ? swiftShaderArgs : [],
    })
  }

  const useSparticuz = process.env.VERCEL === '1' || process.env.AWS_LAMBDA_FUNCTION_NAME !== undefined || (process.platform === 'linux' && process.env.MCP_USE_SYSTEM_CHROME !== '1')
  if (useSparticuz) {
    try {
      const sparticuz = (await import('@sparticuz/chromium')).default
      sparticuz.setGraphicsMode = true
      const executablePath = await sparticuz.executablePath()
      const filteredArgs = sparticuz.args.filter((arg) => !arg.startsWith('--headless'))
      return await chromium.launch({
        executablePath,
        headless: true,
        args: filteredArgs,
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error)
      throw new RenderUnavailableError(`Headless Chromium failed to start on this server runtime: ${detail}`, '@sparticuz/chromium + WebGL2/SwiftShader')
    }
  }

  try {
    return await chromium.launch({
      channel: 'chrome',
      headless: true,
      args: useSwiftShader ? swiftShaderArgs : [],
    })
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RenderUnavailableError(`Local headless Chrome failed to start: ${detail}`, 'system Chrome + WebGL2')
  }
}

async function openRenderPage(origin: string): Promise<RenderSession> {
  registerShutdownCleanup()
  const browser = await launchBrowser()
  const headers: Record<string, string> = {}
  if (process.env.VERCEL_AUTOMATION_BYPASS_SECRET) {
    headers['x-vercel-protection-bypass'] = process.env.VERCEL_AUTOMATION_BYPASS_SECRET
  }

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    extraHTTPHeaders: headers,
  })
  const page = await context.newPage()
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))

  const renderUrl = `${origin.replace(/\/$/, '')}/mcp/render`
  try {
    const response = await page.goto(renderUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 })
    if (!response || response.status() >= 400) {
      throw new RenderUnavailableError(
        `Could not load ${renderUrl} (HTTP ${response ? response.status() : 'no response'}). If this is a protected Vercel preview, set VERCEL_AUTOMATION_BYPASS_SECRET.`,
        'loopback /mcp/render page',
      )
    }

    await page.waitForFunction(() => document.documentElement.dataset.mcpRender === 'ready' || document.documentElement.dataset.mcpRender === 'error', undefined, {
      timeout: 30_000,
    })

    const status = await page.evaluate(() => ({
      state: document.documentElement.dataset.mcpRender,
      error: document.documentElement.dataset.mcpRenderError,
    }))
    if (status.state !== 'ready') {
      const reason = status.error ?? pageErrors.join('; ') ?? 'WebGL2 renderer failed to initialize.'
      throw new RenderUnavailableError(reason, 'WebGL2 + EXT_color_buffer_float + OffscreenCanvas')
    }

    const info = await page.evaluate(() => {
      if (!window.mcpRender) throw new Error('window.mcpRender missing after ready state.')
      return window.mcpRender.info()
    })
    return { browser, context, page, origin, info }
  } catch (error) {
    await context.close().catch(() => undefined)
    await browser.close().catch(() => undefined)
    if (error instanceof RenderUnavailableError) throw error
    const detail = error instanceof Error ? error.message : String(error)
    throw new RenderUnavailableError(`Failed to initialize MCP renderer at ${renderUrl}: ${detail}`, 'headless Chromium + /mcp/render')
  }
}

async function ensureSession(origin: string): Promise<RenderSession> {
  const targetOrigin = process.env.MCP_RENDER_ORIGIN || origin
  if (session && session.origin === targetOrigin && session.browser.isConnected() && !session.page.isClosed()) {
    return session
  }
  await closeRendererInternal()
  session = await openRenderPage(targetOrigin)
  return session
}

async function closeRendererInternal(): Promise<void> {
  const current = session
  session = null
  if (!current) return
  await current.context.close().catch(() => undefined)
  await current.browser.close().catch(() => undefined)
}

export function closeRenderer(): Promise<void> {
  return serialize(() => closeRendererInternal())
}

export function getRendererInfo(origin: string): Promise<RendererInfo> {
  return serialize(async () => {
    const active = await ensureSession(origin)
    return active.info
  })
}

export function renderProbe(origin: string, request: ProbeRenderRequest): Promise<RenderedProbe> {
  return serialize(async () => {
    const active = await ensureSession(origin)
    const raw: ProbeRenderResponse = await active.page.evaluate((req) => {
      if (!window.mcpRender) throw new Error('window.mcpRender is not ready.')
      return window.mcpRender.renderProbe(req)
    }, request)
    return {
      width: raw.width,
      height: raw.height,
      rgba: Buffer.from(raw.rgbaBase64, 'base64'),
      ms: raw.ms,
    }
  })
}

export function renderPreview(origin: string, request: PreviewRenderRequest): Promise<RenderedPreview> {
  return serialize(async () => {
    const active = await ensureSession(origin)
    const raw: PreviewRenderResponse = await active.page.evaluate((req) => {
      if (!window.mcpRender) throw new Error('window.mcpRender is not ready.')
      return window.mcpRender.renderPreview(req)
    }, request)
    return {
      width: raw.width,
      height: raw.height,
      mimeType: raw.mimeType,
      imageBase64: raw.imageBase64,
      ...(raw.rgbaBase64 ? { rgba: Buffer.from(raw.rgbaBase64, 'base64') } : {}),
      ms: raw.ms,
    }
  })
}

export function renderExport(origin: string, request: ExportRenderRequest): Promise<RenderedExport> {
  return serialize(async () => {
    const active = await ensureSession(origin)
    const raw: ExportRenderResponse = await active.page.evaluate((req) => {
      if (!window.mcpRender) throw new Error('window.mcpRender is not ready.')
      return window.mcpRender.renderExport(req)
    }, request)
    return {
      fileName: raw.fileName,
      width: raw.width,
      height: raw.height,
      supersample: raw.supersample,
      ...(raw.retryReason ? { retryReason: raw.retryReason } : {}),
      jpeg: Buffer.from(raw.jpegBase64, 'base64'),
      bytes: raw.bytes,
      ms: raw.ms,
    }
  })
}
