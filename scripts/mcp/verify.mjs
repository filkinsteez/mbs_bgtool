/**
 * End-to-end verification of the /mcp Streamable HTTP endpoint against a real Next.js server using the official
 * `@modelcontextprotocol/client` SDK and headless Chrome.
 *
 * Usage:
 *   npm run build && node scripts/mcp/verify.mjs
 *   MCP_URL=http://127.0.0.1:3000/mcp node scripts/mcp/verify.mjs   # target an already-running server
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { chromium } from 'playwright-core'
import sharp from 'sharp'

const ROOT = process.cwd()
const OUT_DIR = path.join(ROOT, 'artifacts', 'mcp-verify')
const PORT = Number(process.env.MCP_VERIFY_PORT ?? 3198)
const EXTERNAL_URL = process.env.MCP_URL
const ORIGIN = EXTERNAL_URL ? new URL(EXTERNAL_URL).origin : `http://127.0.0.1:${PORT}`
const MCP_URL = EXTERNAL_URL ?? `${ORIGIN}/mcp`

async function waitForServer(url) {
  for (let i = 0; i < 60; i++) {
    try {
      const response = await fetch(url)
      if (response.ok) return
    } catch {
      // Wait for boot.
    }
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  throw new Error(`Timed out waiting for ${url}`)
}

async function meanAbsDiff(bufA, bufB) {
  const a = await sharp(bufA).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  const b = await sharp(bufB).resize(a.info.width, a.info.height).ensureAlpha().raw().toBuffer({ resolveWithObject: true })
  let sum = 0
  let max = 0
  const n = a.info.width * a.info.height * 3
  for (let i = 0; i < a.data.length; i += 4) {
    for (let c = 0; c < 3; c++) {
      const d = Math.abs(a.data[i + c] - b.data[i + c])
      sum += d
      if (d > max) max = d
    }
  }
  return { mean: Number((sum / n).toFixed(3)), max, width: a.info.width, height: a.info.height }
}

async function exportFromBrowserEditor(editorUrl) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true })
    const page = await context.newPage()
    await page.goto(editorUrl, { waitUntil: 'networkidle' })
    await page.waitForTimeout(2000)
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }),
      page.locator('button', { hasText: /^Export$/ }).click(),
    ])
    const downloadPath = await download.path()
    assert.ok(downloadPath, 'Browser editor did not produce a downloaded file')
    const bytes = await readFile(downloadPath)
    const fileName = download.suggestedFilename()
    await context.close()
    return { bytes, fileName }
  } finally {
    await browser.close()
  }
}

const textOf = (result) => result.content.filter((part) => part.type === 'text').map((part) => part.text).join('\n')

await mkdir(OUT_DIR, { recursive: true })

let serverProc = null
if (!EXTERNAL_URL) {
  serverProc = spawn('npx', ['next', 'start', '-p', String(PORT), '-H', '127.0.0.1'], {
    cwd: ROOT,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  serverProc.stderr.on('data', (chunk) => {
    const line = String(chunk).trim()
    if (line) process.stderr.write(`[next] ${line}\n`)
  })
  await waitForServer(`${ORIGIN}/mcp/render`)
}

const client = new Client({ name: 'mbs-mcp-verify', version: '1.0.0' })
try {
  await client.connect(new StreamableHTTPClientTransport(new URL(MCP_URL)))

  // 0. Check tools/list and get_background_options
  const { tools } = await client.listTools()
  assert.deepEqual(
    tools.map((t) => t.name),
    ['get_background_options', 'preview_backgrounds', 'export_background'],
  )
  const optsRes = await client.callTool({ name: 'get_background_options', arguments: {} })
  assert.ok(!optsRes.isError, 'get_background_options failed')
  const opts = optsRes.structuredContent
  assert.deepEqual(
    opts.moods.map((m) => m.name),
    ['Sunrise', 'Contour', 'Rush'],
  )
  console.log('1. get_background_options OK:', opts.packs.map((p) => p.name).join(', '))

  // 1. Open an existing Share URL and generate three placement variations (A, B, C)
  const sourceUrl = `${ORIGIN}/?mood=contour&look=merged&pack=atmospheric&mix=meta-blue:50,steel:20,slate:20,near-black:10&seed=14&format=16x9&filter=grain&strength=0.6`
  const threeRes = await client.callTool({
    name: 'preview_backgrounds',
    arguments: { sourceUrl, vary: 'placement', count: 3 },
  })
  assert.ok(!threeRes.isError, `preview_backgrounds failed: ${textOf(threeRes)}`)
  const threeImages = threeRes.content.filter((part) => part.type === 'image')
  assert.equal(threeImages.length, 3, 'Expected 3 thumbnail images')
  const three = threeRes.structuredContent
  assert.equal(three.renderAvailable, true, `Rendering unavailable: ${three.renderNote ?? 'unknown'}`)
  assert.deepEqual(
    three.variants.map((v) => v.label),
    ['A', 'B', 'C'],
  )
  for (let i = 0; i < threeImages.length; i++) {
    await writeFile(path.join(OUT_DIR, `step1-placement-${three.variants[i].label}.jpg`), Buffer.from(threeImages[i].data, 'base64'))
  }
  console.log('2. 3 placement variations OK:', three.variants.map((v) => `${v.label}:${JSON.stringify(v.settings.line)}`).join(' | '))

  // 2. Select B and reduce only its grain; compare before and after settings
  const variantB = three.variants[1]
  const revRes = await client.callTool({
    name: 'preview_backgrounds',
    arguments: { sourceUrl: variantB.shareUrl, changes: { strength: 0.2 } },
  })
  assert.ok(!revRes.isError, `Grain revision failed: ${textOf(revRes)}`)
  const rev = revRes.structuredContent
  assert.equal(rev.variants.length, 1)
  const revisedB = rev.variants[0]
  assert.deepEqual(revisedB.changedSettings, [{ field: 'strength', before: 0.6, after: 0.2 }])
  assert.equal(revisedB.settings.seed, variantB.settings.seed)
  assert.deepEqual(revisedB.settings.mix, variantB.settings.mix)
  assert.deepEqual(revisedB.settings.line, variantB.settings.line)
  assert.deepEqual(revisedB.settings.dimensions, variantB.settings.dimensions)
  const revImage = revRes.content.find((part) => part.type === 'image')
  if (revImage) await writeFile(path.join(OUT_DIR, 'step2-revised-B.jpg'), Buffer.from(revImage.data, 'base64'))
  console.log('3. Grain-only revision on B OK:', JSON.stringify(revisedB.changedSettings))

  // 3. Export B, download JPEG, reopen editorUrl in browser editor, and compare compositions
  const expBRes = await client.callTool({
    name: 'export_background',
    arguments: { shareUrl: revisedB.shareUrl },
  })
  assert.ok(!expBRes.isError, `export_background failed: ${textOf(expBRes)}`)
  const expB = expBRes.structuredContent
  assert.equal(expB.width, 3840)
  assert.equal(expB.height, 2160)
  const dlB = await fetch(expB.downloadUrl)
  assert.equal(dlB.status, 200, `Download failed with HTTP ${dlB.status}`)
  const mcpJpegB = Buffer.from(await dlB.arrayBuffer())
  const metaB = await sharp(mcpJpegB).metadata()
  assert.equal(metaB.width, 3840)
  assert.equal(metaB.height, 2160)
  await writeFile(path.join(OUT_DIR, `step3-export-B-mcp.jpg`), mcpJpegB)
  await sharp(mcpJpegB).resize({ width: 800 }).jpeg({ quality: 88 }).toFile(path.join(OUT_DIR, 'step3-export-B-mcp-small.jpg'))

  const editorB = await exportFromBrowserEditor(expB.editorUrl)
  assert.equal(editorB.fileName, expB.fileName, 'Export filename should match browser editor')
  const diffB = await meanAbsDiff(editorB.bytes, mcpJpegB)
  assert.ok(diffB.mean <= 2.5, `MCP export diverged from browser editor: mean diff ${diffB.mean}`)
  console.log('4. 16:9 export vs browser editor OK:', expB.fileName, JSON.stringify(diffB))

  // 4. Repeat in 9:16 with Atmospheric / Contour, white type on left-third, and headline copy
  const portraitRes = await client.callTool({
    name: 'preview_backgrounds',
    arguments: {
      changes: { mood: 'Contour', pack: 'Atmospheric', format: '9:16' },
      artDirection: { region: 'left-third', textColor: 'white', headline: 'Build what comes next', minContrast: 4.5 },
      count: 3,
    },
  })
  assert.ok(!portraitRes.isError, `9:16 art-direction preview failed: ${textOf(portraitRes)}`)
  const portraitImages = portraitRes.content.filter((part) => part.type === 'image')
  assert.equal(portraitImages.length, 3)
  const portrait = portraitRes.structuredContent
  for (let i = 0; i < portraitImages.length; i++) {
    const v = portrait.variants[i]
    assert.equal(v.settings.dimensions.width, 2160)
    assert.equal(v.settings.dimensions.height, 3840)
    assert.equal(v.preview.hasHeadlineOverlay, true)
    assert.equal(v.contrast.regionLabel, 'left-third')
    assert.ok(v.contrast.p10Contrast >= 4.5, `Expected p10Contrast >= 4.5 in left-third, got ${v.contrast.p10Contrast}`)
    assert.ok(!v.shareUrl.includes('headline'), 'Headline must not leak into Share URL')
    await writeFile(path.join(OUT_DIR, `step4-9x16-preview-${v.label}.jpg`), Buffer.from(portraitImages[i].data, 'base64'))
  }
  console.log(
    '5. 9:16 art direction + headline preview OK:',
    portrait.variants.map((v) => `${v.label}: p10=${v.contrast.p10Contrast}:1, seed=${v.settings.seed}`).join(' | '),
  )

  // Export top 9:16 candidate and confirm exported JPEG is clean and matches browser editor
  const topPortrait = portrait.variants[0]
  const exp916Res = await client.callTool({
    name: 'export_background',
    arguments: { shareUrl: topPortrait.shareUrl },
  })
  assert.ok(!exp916Res.isError, `9:16 export failed: ${textOf(exp916Res)}`)
  const exp916 = exp916Res.structuredContent
  assert.equal(exp916.width, 2160)
  assert.equal(exp916.height, 3840)
  const dl916 = await fetch(exp916.downloadUrl)
  assert.equal(dl916.status, 200)
  const mcpJpeg916 = Buffer.from(await dl916.arrayBuffer())
  await sharp(mcpJpeg916).resize({ height: 800 }).jpeg({ quality: 88 }).toFile(path.join(OUT_DIR, 'step4-9x16-export-clean-small.jpg'))
  const editor916 = await exportFromBrowserEditor(exp916.editorUrl)
  const diff916 = await meanAbsDiff(editor916.bytes, mcpJpeg916)
  assert.ok(diff916.mean <= 2.5, `9:16 export diverged from browser editor (check clean background): mean diff ${diff916.mean}`)
  console.log('6. 9:16 clean export vs browser editor OK:', exp916.fileName, JSON.stringify(diff916))

  // 5. Try an unsupported pack and mood-specific controls; verify errors explain what works
  const badPack = await client.callTool({ name: 'preview_backgrounds', arguments: { changes: { pack: 'neon' } } })
  assert.equal(badPack.isError, true)
  assert.match(textOf(badPack), /Primary.*Bold.*Elemental.*Atmospheric/)

  const badMoodCtrl = await client.callTool({ name: 'preview_backgrounds', arguments: { changes: { mood: 'Rush', option: 'Horizon' } } })
  assert.equal(badMoodCtrl.isError, true)
  assert.match(textOf(badMoodCtrl), /Rush has no shape or position options/)

  const badLightMode = await client.callTool({ name: 'preview_backgrounds', arguments: { changes: { pack: 'Bold', lightMode: true } } })
  assert.equal(badLightMode.isError, true)
  assert.match(textOf(badLightMode), /Primary.*Atmospheric/)

  console.log('7. Actionable validation errors OK')
  console.log(`\nAll checks passed. Visual artifacts saved in ${path.relative(ROOT, OUT_DIR)}/`)
} finally {
  await client.close().catch(() => undefined)
  if (serverProc) {
    serverProc.kill('SIGTERM')
  }
}
