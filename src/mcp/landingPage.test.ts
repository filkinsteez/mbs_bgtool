import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterEach, describe, expect, it } from 'vitest'
import { GET as apiMcpGet } from '@/app/api/mcp/route'
import { GET as mcpGet, POST as mcpPost } from '@/app/mcp/route'
import { renderMcpLandingHtml, wantsHtmlLandingPage } from './landingPage'

const ORIGIN = 'https://mbs-bgtool.vercel.app'
const BROWSER_ACCEPT = 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'

let client: Client | undefined

afterEach(async () => {
  await client?.close()
  client = undefined
})

describe('wantsHtmlLandingPage', () => {
  it('returns true for browser GET requests asking for text/html', () => {
    expect(wantsHtmlLandingPage(new Request(`${ORIGIN}/mcp`, { headers: { accept: BROWSER_ACCEPT } }))).toBe(true)
    expect(wantsHtmlLandingPage(new Request(`${ORIGIN}/mcp`, { headers: { accept: 'text/html' } }))).toBe(true)
    expect(wantsHtmlLandingPage(new Request(`${ORIGIN}/mcp`, { headers: { accept: 'TEXT/HTML; charset=utf-8' } }))).toBe(true)
  })

  it('returns false for MCP clients, JSON requests, curl defaults, and non-GET methods', () => {
    expect(wantsHtmlLandingPage(new Request(`${ORIGIN}/mcp`))).toBe(false)
    expect(wantsHtmlLandingPage(new Request(`${ORIGIN}/mcp`, { headers: { accept: '*/*' } }))).toBe(false)
    expect(wantsHtmlLandingPage(new Request(`${ORIGIN}/mcp`, { headers: { accept: 'text/event-stream' } }))).toBe(false)
    expect(wantsHtmlLandingPage(new Request(`${ORIGIN}/mcp`, { headers: { accept: 'application/json' } }))).toBe(false)
    expect(
      wantsHtmlLandingPage(new Request(`${ORIGIN}/mcp`, { headers: { accept: 'application/json, text/event-stream' } })),
    ).toBe(false)
    expect(
      wantsHtmlLandingPage(new Request(`${ORIGIN}/mcp`, { headers: { accept: 'text/html, text/event-stream' } })),
    ).toBe(false)
    expect(
      wantsHtmlLandingPage(new Request(`${ORIGIN}/mcp`, { headers: { accept: 'application/json, text/html' } })),
    ).toBe(false)
    expect(
      wantsHtmlLandingPage(new Request(`${ORIGIN}/mcp`, { method: 'POST', headers: { accept: BROWSER_ACCEPT } })),
    ).toBe(false)
  })
})

describe('renderMcpLandingHtml', () => {
  it('renders the endpoint URL, Cursor setup JSON, all three tools, and home link', () => {
    const html = renderMcpLandingHtml(`${ORIGIN}/`)
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toContain('MBS Background Tool — MCP Server')
    expect(html).toContain(`${ORIGIN}/mcp`)
    expect(html).toContain('~/.cursor/mcp.json')
    expect(html).toContain('mbs-backgrounds')
    expect(html).toContain('get_background_options')
    expect(html).toContain('preview_backgrounds')
    expect(html).toContain('export_background')
    expect(html).toContain(`href="${ORIGIN}/"`)
  })

  it('escapes HTML special characters in origin to prevent XSS', () => {
    const hostile = 'https://evil.example/"><script>alert(1)</script>&\'test'
    const html = renderMcpLandingHtml(hostile)
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
    expect(html).toContain('&amp;&#39;test')
    expect(html).toContain('href="/"')

    const jsOrigin = renderMcpLandingHtml('javascript:alert(1)')
    expect(jsOrigin).not.toContain('href="javascript:')
    expect(jsOrigin).toContain('href="/"')
  })
})

describe('/mcp and /api/mcp route handlers', () => {
  it('returns the HTML landing page for browser GET requests to /mcp and /api/mcp', async () => {
    const response = await mcpGet(
      new Request(`${ORIGIN}/mcp`, {
        headers: { accept: BROWSER_ACCEPT },
      }),
    )
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(response.headers.get('cache-control')).toBe('no-store')
    const html = await response.text()
    expect(html).toContain(`${ORIGIN}/mcp`)
    expect(html).toContain('get_background_options')
    expect(html).toContain('preview_backgrounds')
    expect(html).toContain('export_background')

    const aliasResponse = await apiMcpGet(
      new Request(`${ORIGIN}/api/mcp`, {
        headers: {
          accept: BROWSER_ACCEPT,
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'preview.example.com',
        },
      }),
    )
    expect(aliasResponse.status).toBe(200)
    expect(aliasResponse.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(await aliasResponse.text()).toContain('https://preview.example.com/mcp')
  })

  it('escapes hostile forwarded host headers in GET /mcp HTML output', async () => {
    const response = await mcpGet(
      new Request('http://127.0.0.1:3000/mcp', {
        headers: {
          accept: BROWSER_ACCEPT,
          'x-forwarded-proto': 'https',
          'x-forwarded-host': 'evil.example"><script>alert(1)</script>',
        },
      }),
    )
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).not.toContain('<script>alert(1)</script>')
  })

  it('delegates non-HTML GET /mcp requests to mcp-handler (HTTP 405 JSON-RPC)', async () => {
    const acceptHeaders: Array<string | undefined> = [
      'text/event-stream',
      'application/json',
      'application/json, text/event-stream',
      '*/*',
      undefined,
    ]

    for (const accept of acceptHeaders) {
      const headers = accept ? { accept } : undefined
      const response = await mcpGet(new Request(`${ORIGIN}/mcp`, { headers }))
      expect(response.status).toBe(405)
      expect(response.headers.get('content-type')).toContain('application/json')
      const body = (await response.json()) as { jsonrpc?: string; error?: { code: number; message: string } }
      expect(body.jsonrpc).toBe('2.0')
      expect(body.error?.code).toBe(-32000)
    }
  })

  it('still completes MCP initialize and tools/list over POST /mcp', async () => {
    client = new Client({ name: 'route-test', version: '1.0.0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
        fetch: (url, init) => {
          const request = new Request(url, init)
          return request.method === 'POST' ? mcpPost(request) : mcpGet(request)
        },
      }),
    )

    const { tools } = await client.listTools()
    expect(tools.map((tool) => tool.name)).toEqual([
      'get_background_options',
      'preview_backgrounds',
      'export_background',
    ])
  })
})
