import { Client, StreamableHTTPClientTransport, type CallToolResult } from '@modelcontextprotocol/client'
import { createMcpHandler } from 'mcp-handler'
import { afterEach, describe, expect, it } from 'vitest'
import { RenderUnavailableError } from './renderer'
import { registerTools, SERVER_INFO, SERVER_INSTRUCTIONS, type McpRuntimeDeps } from './server'
import { StorageUnavailableError } from './storage'

const ORIGIN = 'https://mbs-bgtool.vercel.app'
const TINY_JPEG_B64 = Buffer.from([0xff, 0xd8, 0xff, 0xd9]).toString('base64')

let client: Client | undefined

function makeRgba(width: number, height: number, leftDark: boolean): Uint8Array {
  const data = new Uint8Array(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dark = leftDark ? x < width / 2 : x >= width / 2
      const val = dark ? 14 : 230
      const i = (y * width + x) * 4
      data[i] = val
      data[i + 1] = val
      data[i + 2] = dark ? 24 : 240
      data[i + 3] = 255
    }
  }
  return data
}

function fakeDeps(overrides: Partial<McpRuntimeDeps> = {}): McpRuntimeDeps {
  return {
    async renderProbe(_origin, request) {
      const portrait = request.query.includes('format=9x16')
      const width = portrait ? 144 : 256
      const height = portrait ? 256 : 144
      const leftDark = request.query.includes('seed=8') || request.query.includes('from=0.8') || request.query.includes('from=0.7')
      return { width, height, rgba: makeRgba(width, height, leftDark), ms: 5 }
    },
    async renderPreview(_origin, request) {
      const portrait = request.query.includes('format=9x16')
      const width = portrait ? 360 : 640
      const height = portrait ? 640 : 360
      return {
        width,
        height,
        mimeType: 'image/jpeg',
        imageBase64: TINY_JPEG_B64,
        ...(request.includeRgba ? { rgba: makeRgba(width, height, true) } : {}),
        ms: 10,
      }
    },
    async renderExport(_origin, request) {
      const portrait = request.query.includes('format=9x16')
      const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9])
      return {
        fileName: portrait ? 'contour.merged-atmospheric-9x16-seed8.jpg' : 'contour.merged-atmospheric-16x9-seed8.jpg',
        width: portrait ? 2160 : 3840,
        height: portrait ? 3840 : 2160,
        supersample: 2,
        jpeg,
        bytes: jpeg.length,
        ms: 42,
      }
    },
    async storeExport({ fileName }) {
      return { downloadUrl: `https://blob.vercel-storage.com/exports/${fileName}`, storage: 'vercel-blob' }
    },
    ...overrides,
  }
}

async function connect(deps: McpRuntimeDeps = fakeDeps()): Promise<Client> {
  const handler = createMcpHandler((server) => registerTools(server, deps), {
    serverInfo: SERVER_INFO,
    instructions: SERVER_INSTRUCTIONS,
  })
  client = new Client({ name: 'test', version: '1.0.0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL(`${ORIGIN}/mcp`), {
      fetch: (url, init) => handler(new Request(url, init)),
    }),
  )
  return client
}

const textOf = (result: CallToolResult) => result.content.map((part) => (part.type === 'text' ? part.text : '')).join('')

afterEach(async () => {
  await client?.close()
  client = undefined
})

describe('the upgraded /mcp server', () => {
  it('exposes the three tools with typed output schemas', async () => {
    const { tools } = await (await connect()).listTools()
    expect(tools.map((tool) => tool.name)).toEqual(['get_background_options', 'preview_backgrounds', 'export_background'])
    for (const tool of tools) {
      expect(tool.outputSchema).toBeDefined()
    }
  })

  it('returns approved options with designer-facing names from get_background_options', async () => {
    const result = await (await connect()).callTool({ name: 'get_background_options', arguments: {} })
    expect(result.isError).toBeFalsy()
    const data = result.structuredContent as { moods: { name: string }[]; packs: { name: string }[] }
    expect(data.moods.map((m) => m.name)).toEqual(['Sunrise', 'Contour', 'Rush'])
    expect(data.packs.map((p) => p.name)).toEqual(['Primary', 'Atmospheric', 'Elemental', 'Bold'])
  })

  it('generates three placement variations from a Share URL and preserves untouched settings on grain revision', async () => {
    const mcp = await connect()
    const sourceUrl = `${ORIGIN}/?mood=contour&look=merged&pack=atmospheric&seed=8&format=16x9&filter=grain&strength=0.6`

    const first = await mcp.callTool({
      name: 'preview_backgrounds',
      arguments: { sourceUrl, vary: 'placement', count: 3 },
    })
    expect(first.isError).toBeFalsy()
    expect(first.content.filter((part) => part.type === 'image')).toHaveLength(3)

    const firstData = first.structuredContent as {
      renderAvailable: boolean
      variants: Array<{ label: string; shareUrl: string; settings: { seed: number; line: unknown; strength: number } }>
    }
    expect(firstData.renderAvailable).toBe(true)
    expect(firstData.variants.map((v) => v.label)).toEqual(['A', 'B', 'C'])

    const variantB = firstData.variants[1]
    const revised = await mcp.callTool({
      name: 'preview_backgrounds',
      arguments: { sourceUrl: variantB.shareUrl, changes: { strength: 0.25 } },
    })
    expect(revised.isError).toBeFalsy()
    const revisedData = revised.structuredContent as {
      variants: Array<{
        shareUrl: string
        settings: { seed: number; line: unknown; strength: number; dimensions: { width: number; height: number } }
        changedSettings: Array<{ field: string; before: unknown; after: unknown }>
      }>
    }
    expect(revisedData.variants).toHaveLength(1)
    expect(revisedData.variants[0].changedSettings).toEqual([{ field: 'strength', before: 0.6, after: 0.25 }])
    expect(revisedData.variants[0].settings.seed).toBe(variantB.settings.seed)
    expect(revisedData.variants[0].settings.line).toEqual(variantB.settings.line)
    expect(revisedData.variants[0].settings.dimensions).toEqual({ width: 3840, height: 2160 })
  })

  it('runs art-direction contrast checks in 9:16 with preview-only headline overlays', async () => {
    let seenOverlay: unknown
    const mcp = await connect(
      fakeDeps({
        async renderPreview(_origin, request) {
          seenOverlay = request.overlay
          return {
            width: 360,
            height: 640,
            mimeType: 'image/jpeg',
            imageBase64: TINY_JPEG_B64,
            rgba: makeRgba(360, 640, true),
            ms: 8,
          }
        },
      }),
    )

    const result = await mcp.callTool({
      name: 'preview_backgrounds',
      arguments: {
        changes: { mood: 'Contour', pack: 'Atmospheric', format: '9:16' },
        artDirection: { region: 'left-third', textColor: 'white', headline: 'Build what comes next' },
        count: 3,
      },
    })
    expect(result.isError).toBeFalsy()
    expect(seenOverlay).toMatchObject({ text: 'Build what comes next', color: '#FFFFFF' })
    const data = result.structuredContent as {
      variants: Array<{
        shareUrl: string
        preview: { width: number; height: number; hasHeadlineOverlay: boolean }
        contrast: { regionLabel: string; passesAANormal: boolean }
      }>
    }
    expect(data.variants).toHaveLength(3)
    for (const v of data.variants) {
      expect(v.preview).toMatchObject({ width: 360, height: 640, hasHeadlineOverlay: true })
      expect(v.contrast.regionLabel).toBe('left-third')
      expect(v.contrast.passesAANormal).toBe(true)
      expect(v.shareUrl).not.toContain('headline')
    }
  })

  it('exports a clean full-resolution JPEG and returns downloadUrl, dimensions, filename, and editorUrl', async () => {
    const mcp = await connect()
    const shareUrl = `${ORIGIN}/?mood=contour&look=merged&pack=atmospheric&seed=8&format=9x16`
    const result = await mcp.callTool({ name: 'export_background', arguments: { shareUrl } })
    expect(result.isError).toBeFalsy()
    const data = result.structuredContent as {
      downloadUrl: string
      fileName: string
      width: number
      height: number
      editorUrl: string
      storage: string
    }
    expect(data.downloadUrl).toBe('https://blob.vercel-storage.com/exports/contour.merged-atmospheric-9x16-seed8.jpg')
    expect(data.fileName).toBe('contour.merged-atmospheric-9x16-seed8.jpg')
    expect(data.width).toBe(2160)
    expect(data.height).toBe(3840)
    expect(data.storage).toBe('vercel-blob')
    expect(data.editorUrl).toBe(shareUrl)
  })

  it('returns actionable errors for unsupported packs, wrong-origin Share URLs, and mood-specific controls', async () => {
    const mcp = await connect()

    const badPack = await mcp.callTool({ name: 'preview_backgrounds', arguments: { changes: { pack: 'neon' } } })
    expect(badPack.isError).toBe(true)
    expect(textOf(badPack)).toContain('Primary, Atmospheric, Elemental and Bold')

    const badMoodControl = await mcp.callTool({
      name: 'preview_backgrounds',
      arguments: { changes: { mood: 'Rush', option: 'Horizon' } },
    })
    expect(badMoodControl.isError).toBe(true)
    expect(textOf(badMoodControl)).toContain('Rush has no shape or position options')

    const badLightMode = await mcp.callTool({
      name: 'preview_backgrounds',
      arguments: { changes: { pack: 'Bold', lightMode: true } },
    })
    expect(badLightMode.isError).toBe(true)
    expect(textOf(badLightMode)).toContain('Primary (White ground) or Atmospheric (Ice ground)')

    const badOrigin = await mcp.callTool({
      name: 'export_background',
      arguments: { shareUrl: 'https://untrusted.example.com/?mood=contour&pack=bold&seed=8' },
    })
    expect(badOrigin.isError).toBe(true)
    expect(textOf(badOrigin)).toContain('not allowed')
  })

  it('distinguishes working Share-link generation from blocked server rendering or missing Blob storage', async () => {
    const mcpNoRender = await connect(
      fakeDeps({
        async renderPreview() {
          throw new RenderUnavailableError('EXT_color_buffer_float unavailable', 'WebGL2 + EXT_color_buffer_float')
        },
        async renderExport() {
          throw new RenderUnavailableError('EXT_color_buffer_float unavailable', 'WebGL2 + EXT_color_buffer_float')
        },
      }),
    )

    const preview = await mcpNoRender.callTool({
      name: 'preview_backgrounds',
      arguments: { changes: { mood: 'Contour', pack: 'Bold', seed: 8 } },
    })
    expect(preview.isError).toBeFalsy()
    const previewData = preview.structuredContent as { renderAvailable: boolean; renderNote?: string; variants: Array<{ shareUrl: string; preview?: unknown }> }
    expect(previewData.renderAvailable).toBe(false)
    expect(previewData.renderNote).toContain('WebGL2 + EXT_color_buffer_float')
    expect(previewData.variants[0].shareUrl).toContain('mood=contour')
    expect(previewData.variants[0].preview).toBeUndefined()

    const exp = await mcpNoRender.callTool({
      name: 'export_background',
      arguments: { shareUrl: `${ORIGIN}/?mood=contour&pack=bold&seed=8&format=16x9` },
    })
    expect(exp.isError).toBe(true)
    expect(textOf(exp)).toContain('WebGL2 + EXT_color_buffer_float')
    expect(textOf(exp)).toContain(`${ORIGIN}/?mood=contour&look=merged&pack=bold&seed=8&format=16x9`)
    await mcpNoRender.close()

    const mcpNoBlob = await connect(
      fakeDeps({
        async storeExport() {
          throw new StorageUnavailableError('BLOB_READ_WRITE_TOKEN missing', '@vercel/blob (BLOB_READ_WRITE_TOKEN)')
        },
      }),
    )
    const expNoBlob = await mcpNoBlob.callTool({
      name: 'export_background',
      arguments: { shareUrl: `${ORIGIN}/?mood=contour&pack=bold&seed=8&format=16x9` },
    })
    expect(expNoBlob.isError).toBe(true)
    expect(textOf(expNoBlob)).toContain('@vercel/blob (BLOB_READ_WRITE_TOKEN)')
  })
})
