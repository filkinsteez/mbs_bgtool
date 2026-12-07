import { describe, expect, it } from 'vitest'
import { filterSparticuzArgs, RenderUnavailableError, withTimeout } from './renderer'

describe('filterSparticuzArgs', () => {
  it('strips headless and feature flags that conflict with Playwright while keeping SwiftShader flags', () => {
    const input = [
      '--ash-no-nudges',
      '--disk-cache-size=33554432',
      '--no-default-browser-check',
      '--disable-features=AudioServiceOutOfProcess,IsolateOrigins,site-per-process',
      '--enable-features=SharedArrayBuffer',
      '--ignore-gpu-blocklist',
      '--in-process-gpu',
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--disable-site-isolation-trials',
      "--headless='shell'",
      '--no-sandbox',
      '--no-zygote',
      '--use-angle=swiftshader',
    ]

    const filtered = filterSparticuzArgs(input)

    expect(filtered.some((arg) => arg.startsWith('--headless'))).toBe(false)
    expect(filtered.some((arg) => arg.startsWith('--disable-features='))).toBe(false)
    expect(filtered.some((arg) => arg.startsWith('--enable-features='))).toBe(false)
    expect(filtered).not.toContain('--no-sandbox')
    expect(filtered).not.toContain('--no-default-browser-check')
    expect(filtered).toContain('--use-gl=angle')
    expect(filtered).toContain('--use-angle=swiftshader')
    expect(filtered).toContain('--enable-unsafe-swiftshader')
    expect(filtered).toContain('--ignore-gpu-blocklist')
    expect(filtered).toContain('--in-process-gpu')
    expect(filtered).toContain('--disable-site-isolation-trials')
    expect(filtered.filter((arg) => arg === '--use-angle=swiftshader')).toHaveLength(1)
  })
})

describe('withTimeout', () => {
  it('resolves when the promise finishes within the deadline', async () => {
    const value = await withTimeout(Promise.resolve('ok'), 200, 'test render', 'SwiftShader')
    expect(value).toBe('ok')
  })

  it('rejects with RenderUnavailableError when the deadline expires', async () => {
    const never = new Promise<string>(() => {})
    await expect(withTimeout(never, 50, 'Headless preview render', 'headless Chromium + WebGL2/SwiftShader')).rejects.toMatchObject({
      name: 'RenderUnavailableError',
      dependency: 'headless Chromium + WebGL2/SwiftShader',
      message: 'Headless preview render timed out after 50ms',
    })
    await expect(withTimeout(never, 50, 'Headless preview render', 'headless Chromium + WebGL2/SwiftShader')).rejects.toBeInstanceOf(
      RenderUnavailableError,
    )
  })
})
