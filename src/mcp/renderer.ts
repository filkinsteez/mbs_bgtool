import type { Browser, BrowserContext, BrowserType, Page } from 'playwright-core'
import type {
  ExportRenderRequest,
  ExportRenderResponse,
  PreviewRenderRequest,
  PreviewRenderResponse,
  ProbeRenderRequest,
  ProbeRenderResponse,
  RendererInfo,
} from './renderTypes'

const DEFAULT_EXECUTABLE_TIMEOUT_MS = 45_000
const DEFAULT_LAUNCH_TIMEOUT_MS = 30_000
const DEFAULT_RENDER_TIMEOUT_MS = 45_000
const DEFAULT_EXPORT_TIMEOUT_MS = 60_000
const CLOSE_TIMEOUT_MS = 5_000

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

function envTimeoutMs(name: string, fallback: number): number {
  const raw = process.env[name]
  if (!raw) return fallback
  const parsed = Number(raw)
  return Number.isFinite(parsed) && parsed >= 50 ? Math.round(parsed) : fallback
}

/**
 * Strips Chromium flags from `@sparticuz/chromium` that conflict with or overwrite Playwright's own launch flags
 * (notably `--headless`, `--disable-features=...`, and `--enable-features=...`, where Chromium only honors the last
 * occurrence).
 */
export function filterSparticuzArgs(args: readonly string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const arg of args) {
    if (
      arg.startsWith('--headless') ||
      arg.startsWith('--disable-features=') ||
      arg.startsWith('--enable-features=') ||
      arg === '--no-sandbox' ||
      arg === '--no-default-browser-check'
    ) {
      continue
    }
    if (seen.has(arg)) continue
    seen.add(arg)
    out.push(arg)
  }
  return out
}

export async function withTimeout<T>(promise: Promise<T>, ms: number, label: string, dependency: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          reject(new RenderUnavailableError(`${label} timed out after ${ms}ms`, dependency))
        }, ms)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

async function closeWithLimit(work: Promise<unknown>, limitMs: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      work.catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, limitMs)
      }),
    ])
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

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

  let chromium: BrowserType
  try {
    ;({ chromium } = await import('playwright-core'))
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error)
    throw new RenderUnavailableError(`Failed to load playwright-core on this runtime: ${detail}`, 'playwright-core')
  }

  const launchTimeout = envTimeoutMs('MCP_LAUNCH_TIMEOUT_MS', DEFAULT_LAUNCH_TIMEOUT_MS)
  const useSwiftShader = process.env.MCP_USE_SWIFTSHADER === '1'
  const swiftShaderArgs = ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist']

  if (process.env.MCP_CHROME_PATH) {
    return chromium.launch({
      executablePath: process.env.MCP_CHROME_PATH,
      headless: true,
      timeout: launchTimeout,
      args: useSwiftShader ? swiftShaderArgs : [],
    })
  }

  const useSparticuz = process.env.VERCEL === '1' || process.env.AWS_LAMBDA_FUNCTION_NAME !== undefined || (process.platform === 'linux' && process.env.MCP_USE_SYSTEM_CHROME !== '1')
  if (useSparticuz) {
    try {
      const sparticuz = (await import('@sparticuz/chromium')).default
      sparticuz.setGraphicsMode = true
      const executablePath = await withTimeout(
        sparticuz.executablePath(),
        envTimeoutMs('MCP_EXECUTABLE_TIMEOUT_MS', DEFAULT_EXECUTABLE_TIMEOUT_MS),
        'Extracting headless Chromium binary',
        '@sparticuz/chromium',
      )
      const filteredArgs = filterSparticuzArgs(sparticuz.args)
      return await chromium.launch({
        executablePath,
        headless: true,
        timeout: launchTimeout,
        args: filteredArgs,
      })
    } catch (error) {
      if (error instanceof RenderUnavailableError) throw error
      const detail = error instanceof Error ? error.message : String(error)
      throw new RenderUnavailableError(`Headless Chromium failed to start on this server runtime: ${detail}`, '@sparticuz/chromium + WebGL2/SwiftShader')
    }
  }

  try {
    return await chromium.launch({
      channel: 'chrome',
      headless: true,
      timeout: launchTimeout,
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
    await closeWithLimit(context.close(), 1_000)
    await closeWithLimit(browser.close(), CLOSE_TIMEOUT_MS)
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
  await closeWithLimit(current.context.close(), 1_000)
  await closeWithLimit(current.browser.close(), CLOSE_TIMEOUT_MS)
}

async function runWithTimeout<TResult>(label: string, timeoutMs: number, work: () => Promise<TResult>): Promise<TResult> {
  try {
    return await withTimeout(work(), timeoutMs, label, 'headless Chromium + WebGL2/SwiftShader')
  } catch (error) {
    await closeRendererInternal()
    if (error instanceof RenderUnavailableError) throw error
    const detail = error instanceof Error ? error.message : String(error)
    throw new RenderUnavailableError(`${label} failed: ${detail}`, 'headless Chromium + WebGL2/SwiftShader')
  }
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
    const timeoutMs = envTimeoutMs('MCP_RENDER_TIMEOUT_MS', DEFAULT_RENDER_TIMEOUT_MS)
    const raw: ProbeRenderResponse = await runWithTimeout('Headless probe render', timeoutMs, () =>
      active.page.evaluate((req) => {
        if (!window.mcpRender) throw new Error('window.mcpRender is not ready.')
        return window.mcpRender.renderProbe(req)
      }, request),
    )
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
    const timeoutMs = envTimeoutMs('MCP_RENDER_TIMEOUT_MS', DEFAULT_RENDER_TIMEOUT_MS)
    const raw: PreviewRenderResponse = await runWithTimeout('Headless preview render', timeoutMs, () =>
      active.page.evaluate((req) => {
        if (!window.mcpRender) throw new Error('window.mcpRender is not ready.')
        return window.mcpRender.renderPreview(req)
      }, request),
    )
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
    const timeoutMs = envTimeoutMs('MCP_EXPORT_TIMEOUT_MS', envTimeoutMs('MCP_RENDER_TIMEOUT_MS', DEFAULT_EXPORT_TIMEOUT_MS))
    const raw: ExportRenderResponse = await runWithTimeout('Headless export render', timeoutMs, () =>
      active.page.evaluate((req) => {
        if (!window.mcpRender) throw new Error('window.mcpRender is not ready.')
        return window.mcpRender.renderExport(req)
      }, request),
    )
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
