import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterEach, describe, expect, it } from 'vitest'
import { GET as apiMcpGet, POST as apiMcpPost } from '@/app/api/mcp/route'
import { GET as mcpGet, POST as mcpPost } from '@/app/mcp/route'
import { escapeHtml, isBrowserHtmlRequest, mcpEndpointUrl, renderLandingPage } from './landingPage'

const ORIGIN = 'https://mbs-bgtool.vercel.app'
const ROUTES = [
  { path: '/mcp', GET: mcpGet, POST: mcpPost },
  { path: '/api/mcp', GET: apiMcpGet, POST: apiMcpPost },
] as const

let client: Client | undefined

afterEach(async () => {
  await client?.close()
  client = undefined
})

describe('MCP browser setup page', () => {
  it.each(ROUTES)('returns 200 HTML with the $path URL and Copy button for browser GET requests', async ({ path, GET }) => {
    const response = await GET(
      new Request(`${ORIGIN}${path}`, {
        headers: { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
      }),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(response.headers.get('vary')).toBe('Accept')

    const html = await response.text()
    expect(html).toContain('MBS Background Tool')
    expect(html).toContain('Copy and paste this address into your agent to get started.')
    expect(html).toContain(`<code id="mcp-url">${ORIGIN}${path}</code>`)
    expect(html).toContain('<button type="button" id="copy-button" class="copy-button">Copy</button>')
    expect(html).toContain('href="/"')
    expect(html).toContain('Open the background tool')
  })

  it.each(ROUTES)('uses x-forwarded-host and x-forwarded-proto for the displayed $path URL', async ({ path, GET }) => {
    const response = await GET(
      new Request(`http://127.0.0.1:3006${path}?ignored=1`, {
        headers: {
          accept: 'text/html',
          'x-forwarded-host': 'mbs-bgtool.vercel.app',
          'x-forwarded-proto': 'https',
        },
      }),
    )

    const html = await response.text()
    expect(html).toContain(`<code id="mcp-url">https://mbs-bgtool.vercel.app${path}</code>`)
  })

  it.each(ROUTES)('delegates non-browser GET requests on $path to mcp-handler instead of returning HTML', async ({ path, GET }) => {
    const headersList: HeadersInit[] = [
      { accept: 'text/event-stream' },
      { accept: 'application/json' },
      { accept: 'text/html, text/event-stream' },
      { accept: '*/*' },
      {},
    ]

    for (const headers of headersList) {
      const request = new Request(`${ORIGIN}${path}`, { headers })
      expect(isBrowserHtmlRequest(request)).toBe(false)

      const response = await GET(request)
      expect(response.headers.get('content-type')).not.toContain('text/html')

      const body = await response.json()
      expect(body).toMatchObject({ jsonrpc: '2.0', error: { code: -32000 } })
    }
  })

  it.each(ROUTES)('keeps POST tools/list working through mcp-handler on $path', async ({ path, POST }) => {
    client = new Client({ name: 'test', version: '1.0.0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${ORIGIN}${path}`), {
        fetch: (url, init) => POST(new Request(url, init)),
      }),
    )

    const { tools } = await client.listTools()
    expect(tools.map((tool) => tool.name)).toEqual(['get_background_options', 'preview_backgrounds', 'export_background'])
  })

  it('escapes unusual host strings safely for HTML', async () => {
    const host = `bad"><script>alert('x')&</script>.example`
    expect(escapeHtml(host)).toBe('bad&quot;&gt;&lt;script&gt;alert(&#39;x&#39;)&amp;&lt;/script&gt;.example')

    const request = new Request('http://localhost:3006/api/mcp', {
      headers: {
        accept: 'text/html',
        'x-forwarded-host': host,
        'x-forwarded-proto': 'https',
      },
    })
    expect(mcpEndpointUrl(request)).toBe(`https://${host}/api/mcp`)

    const html = await (await apiMcpGet(request)).text()
    expect(html).not.toContain(`<script>alert('x')`)
    expect(html).toContain(
      '<code id="mcp-url">https://bad&quot;&gt;&lt;script&gt;alert(&#39;x&#39;)&amp;&lt;/script&gt;.example/api/mcp</code>',
    )
    expect(renderLandingPage(`https://${host}/api/mcp`)).toBe(html)
  })
})
