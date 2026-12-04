import { Client, StreamableHTTPClientTransport, type CallToolResult } from '@modelcontextprotocol/client'
import { afterEach, describe, expect, it } from 'vitest'
import { POST } from '@/app/api/mcp/route'
import { readLink } from './links'

const ORIGIN = 'https://backgrounds.example.com'

let client: Client | undefined

/** A client of the route's handler, with no server in between. */
async function connect(): Promise<Client> {
  client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(new StreamableHTTPClientTransport(new URL(`${ORIGIN}/api/mcp`), { fetch: (url, init) => POST(new Request(url, init)) }))
  return client
}

const textOf = (result: CallToolResult) => result.content.map((part) => (part.type === 'text' ? part.text : '')).join('')

afterEach(async () => {
  await client?.close()
  client = undefined
})

describe('the MCP route', () => {
  it('lists the three tools', async () => {
    const { tools } = await (await connect()).listTools()
    expect(tools.map((tool) => tool.name)).toEqual(['list_background_options', 'make_background_link', 'read_background_link'])
  })

  it('makes a link to the tool page on the host the request came to, and lists what it shows', async () => {
    const result = await (await connect()).callTool({ name: 'make_background_link', arguments: { mood: 'contour', option: 'Horizon', pack: 'bold' } })
    expect(result.isError).toBeFalsy()
    const [link, blank, ...summary] = textOf(result).split('\n')
    expect(link).toBe(`${ORIGIN}/?mood=contour&look=merged&pack=bold&seed=8&format=16x9`)
    expect(readLink(link).seed).toBe(8)
    expect(blank).toBe('')
    expect(summary[0]).toBe('Mood: Contour, Shape Horizon')
  })

  it('lists what it changed from the request', async () => {
    const result = await (await connect()).callTool({ name: 'make_background_link', arguments: { mix: { 'Meta Blue': 95, Cyan: 5 }, seed: 2 } })
    expect(textOf(result)).toContain('\n\nChanged from the request:\n- Meta Blue was lowered to 90%, the most one color can have.')
  })

  it("answers a request it can't make into a link with what to change", async () => {
    const result = await (await connect()).callTool({ name: 'make_background_link', arguments: { mix: { 'Meta Blue': 100 } } })
    expect(result.isError).toBe(true)
    expect(textOf(result)).toBe('The mix needs at least 2 colors above 0%: one color can have at most 90% of the picture.')
  })

  it('refuses values outside the input schema', async () => {
    const result = await (await connect()).callTool({ name: 'make_background_link', arguments: { seed: 500 } })
    expect(result.isError).toBe(true)
    expect(textOf(result)).toContain('seed: Too big')
  })

  it('reads a link back as the tool writes it', async () => {
    const result = await (await connect()).callTool({ name: 'read_background_link', arguments: { link: 'https://elsewhere.example.com/?pack=elemental&seed=7&mood=rush' } })
    expect(textOf(result).split('\n')[0]).toBe(`${ORIGIN}/?mood=rush&look=split&pack=elemental&seed=7&format=16x9`)
  })

  it('lists the options', async () => {
    const result = await (await connect()).callTool({ name: 'list_background_options', arguments: {} })
    expect(textOf(result)).toContain('- bold: Bold. Meta Blue #0064E0 55%, Cyan #1FCDF0 15%, Yellow #FFD61E 15%, Orange-red #FF4F00 15%. No light mode.')
  })
})
