import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { afterEach, describe, expect, it } from 'vitest'
import { GET, POST } from '@/app/api/mcp/route'
import { escapeHtml, isBrowserHtmlRequest, mcpEndpointUrl, renderLandingPage } from './landingPage'

const ORIGIN = 'https://mbs-bgtool.vercel.app'

let client: Client | undefined

afterEach(async () => {
  await client?.close()
  client = undefined
})

describe('MCP browser setup page', () => {
  it('returns 200 HTML with the MCP URL and Copy button for browser GET requests', async () => {
    const response = await GET(
      new Request(`${ORIGIN}/api/mcp`, {
        headers: { accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8' },
      }),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
    expect(response.headers.get('vary')).toBe('Accept')

    const html = await response.text()
    expect(html).toContain('MBS Background Tool')
    expect(html).toContain('Copy and paste this address into your agent to get started.')
    expect(html).toContain(`<code id="mcp-url">${ORIGIN}/api/mcp</code>`)
    expect(html).toContain('<button type="button" id="copy-button" class="copy-button">Copy</button>')
    expect(html).toContain('href="/"')
    expect(html).toContain('Open the background tool')
  })

  it('uses x-forwarded-host and x-forwarded-proto for the displayed URL', async () => {
    const response = await GET(
      new Request('http://127.0.0.1:3006/api/mcp?ignored=1', {
        headers: {
          accept: 'text/html',
          'x-forwarded-host': 'mbs-bgtool.vercel.app',
          'x-forwarded-proto': 'https',
        },
      }),
    )

    const html = await response.text()
    expect(html).toContain('<code id="mcp-url">https://mbs-bgtool.vercel.app/api/mcp</code>')
  })

  it('delegates non-browser GET requests to mcp-handler instead of returning HTML', async () => {
    const headersList: HeadersInit[] = [
      { accept: 'text/event-stream' },
      { accept: 'application/json' },
      { accept: 'text/html, text/event-stream' },
      { accept: '*/*' },
      {},
    ]

    for (const headers of headersList) {
      const request = new Request(`${ORIGIN}/api/mcp`, { headers })
      expect(isBrowserHtmlRequest(request)).toBe(false)

      const response = await GET(request)
      expect(response.headers.get('content-type')).not.toContain('text/html')

      const body = await response.json()
      expect(body).toMatchObject({ jsonrpc: '2.0', error: { code: -32000 } })
    }
  })

  it('keeps POST tools/list working through mcp-handler', async () => {
    client = new Client({ name: 'test', version: '1.0.0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${ORIGIN}/api/mcp`), {
        fetch: (url, init) => POST(new Request(url, init)),
      }),
    )

    const { tools } = await client.listTools()
    expect(tools.map((tool) => tool.name)).toEqual(['list_background_options', 'make_background_link', 'read_background_link'])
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

    const html = await (await GET(request)).text()
    expect(html).not.toContain(`<script>alert('x')`)
    expect(html).toContain(
      '<code id="mcp-url">https://bad&quot;&gt;&lt;script&gt;alert(&#39;x&#39;)&amp;&lt;/script&gt;.example/api/mcp</code>',
    )
    expect(renderLandingPage(`https://${host}/api/mcp`)).toBe(html)
  })
})
