// Light hex evaluation: renders real tool scenes through the WebGL harness and checks whether
// the actual rendered pixels hit every active pack swatch's exact hex code.
//
// Usage:
//   npm run eval:hex
//   node scripts/light/hex-eval.mjs [--mood sunrise,contour,rush] [--pack primary,atmospheric,elemental,bold]
//     [--mode dark|light|both] [--seeds 1,2,3,4] [--format 16:9] [--mix default|meta-blue:50,near-black:50]
//     [--threshold 0.045] [--size 360] [--out dir] [--json [file]] [--no-sheet] [--no-fail]

import fs from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { list, parseArgs } from './lib/args.mjs'
import { ROOT, startHarness } from './lib/harness.mjs'
import {
  activeSwatchesForMix,
  buildEvalCases,
  DEFAULT_FORMAT,
  DEFAULT_RENDER_LONG,
  DEFAULT_THRESHOLD,
  formatMarkdownSummary,
  formatTerminalReport,
  measureFrameHexHits,
  parseFormatSpec,
  parseModes,
  parseMoods,
  parsePacks,
  parseSeeds,
  renderDimensions,
  resolveMixSpec,
  seedDisplay,
  summarizeFrames,
} from './lib/hex-eval.mjs'

const USAGE = `Usage: node scripts/light/hex-eval.mjs [options]

Checks whether actual rendered pixels hit every active pack color's exact hex code.

Options:
  --mood <list>       Moods/looks: sunrise, contour, rush (default: all three)
  --pack <list>       Packs: primary, atmospheric, elemental, bold (default: all four)
  --mode <mode>       dark | light | both (default: both; light runs on primary & atmospheric)
  --seeds <list>      Seed list or ranges, e.g. 1-4 or 1,8,12,27 (default: mood defaults)
  --format <id>       Aspect or device format, e.g. 16:9, 9:16, 1:1, iphone-16 (default: ${DEFAULT_FORMAT})
  --mix <spec>        Color mix: default, blue-off, even, half, cyan:0.6, or meta-blue:50,near-black:50
  --threshold <num>   Max p0.1% Oklab dE for PASS (default: ${DEFAULT_THRESHOLD})
  --size <px>         Render long edge in px (default: ${DEFAULT_RENDER_LONG})
  --out <dir>         Output directory for summary.md, report.json, sheet.jpg (default: artifacts/hex-eval)
  --json [file]       Print JSON report to stdout (or also write to file when path given)
  --no-sheet          Skip generating sheet.jpg
  --no-fail           Always exit 0 even when swatches miss
  --help              Show this help`

const escapeXml = (s) =>
  String(s).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])

/** Renders the visual swatch-proof contact sheet (sheet.jpg) with side-by-side Target vs. Actual chips. */
async function writeContactSheet(summary, frameBuffers, outFile) {
  const { meta, totals, groups } = summary
  const CARD_W = 412
  const CARD_PAD = 8
  const THUMB_W = CARD_W - CARD_PAD * 2
  const THUMB_MAX_H = 236
  const GAP = 14
  const PAD = 18
  const BANNER_H = 60
  const SECTION_H = 30
  const CARD_HEADER_H = 26
  const SWATCH_HEADER_H = 18
  const SWATCH_ROW_H = 25

  const maxPerGroup = Math.max(1, ...groups.map((g) => g.frames.length))
  const cols = Math.min(4, Math.max(2, maxPerGroup))
  const sheetW = PAD * 2 + cols * CARD_W + (cols - 1) * GAP

  const aspect = meta.renderSize.width / meta.renderSize.height
  let thumbW = THUMB_W
  let thumbH = Math.round(thumbW / aspect)
  if (thumbH > THUMB_MAX_H) {
    thumbH = THUMB_MAX_H
    thumbW = Math.round(thumbH * aspect)
  }
  const thumbOffsetX = Math.floor((THUMB_W - thumbW) / 2)

  // First pass: lay out sections and cards to compute exact sheet height.
  const layout = []
  let y = PAD + BANNER_H

  for (const group of groups) {
    layout.push({ kind: 'section', group, y })
    y += SECTION_H
    const swatchCount = Math.max(1, ...group.frames.map((f) => f.swatches.length))
    const cardH = CARD_HEADER_H + thumbH + 8 + SWATCH_HEADER_H + swatchCount * SWATCH_ROW_H + 8

    for (let idx = 0; idx < group.frames.length; idx++) {
      const col = idx % cols
      const row = Math.floor(idx / cols)
      const cardX = PAD + col * (CARD_W + GAP)
      const cardY = y + row * (cardH + GAP)
      layout.push({ kind: 'card', frame: group.frames[idx], x: cardX, y: cardY, w: CARD_W, h: cardH })
    }
    const rows = Math.ceil(group.frames.length / cols)
    y += rows * (cardH + GAP) + 8
  }

  const sheetH = y + PAD
  const composites = []

  const overallColor = totals.pass ? '#34d399' : '#f87171'
  const bannerSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${sheetW - PAD * 2}" height="${BANNER_H}">
    <text x="0" y="22" font-family="Helvetica, Arial, sans-serif" font-size="18" font-weight="700" fill="#f3f4f6">Hex Eval — <tspan fill="${overallColor}">${totals.pass ? 'PASS' : 'FAIL'}</tspan> (${totals.passedFrames}/${totals.totalFrames} frames, ${totals.passedSwatches}/${totals.totalSwatches} swatches)</text>
    <text x="0" y="43" font-family="Helvetica, Arial, sans-serif" font-size="12" fill="#9ca3af">Format ${escapeXml(meta.format)} (${meta.renderSize.width}x${meta.renderSize.height} @ 2x) · Mix: ${escapeXml(meta.mix)} · Pass rule: p0.1% Oklab dE &lt;= ${meta.threshold.toFixed(3)} · Swatch chips: Target (left) vs. Actual p0.1% (right)</text>
  </svg>`
  composites.push({ input: Buffer.from(bannerSvg), left: PAD, top: PAD })

  for (const item of layout) {
    if (item.kind === 'section') {
      const { group } = item
      const modeLabel = group.mode === 'light' ? 'Light' : 'Dark'
      const statusColor = group.pass ? '#34d399' : '#f87171'
      const statusText = `${group.passedFrames}/${group.totalFrames} ${group.pass ? 'PASS' : 'FAIL'}`
      const w = sheetW - PAD * 2
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${SECTION_H}">
        <line x1="0" y1="24" x2="${w}" y2="24" stroke="#2a2d35" stroke-width="1"/>
        <text x="0" y="18" font-family="Helvetica, Arial, sans-serif" font-size="14" font-weight="700" fill="#e5e7eb">${escapeXml(`${group.moodName} · ${group.packName} (${modeLabel})`)}</text>
        <text x="${w}" y="18" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="13" font-weight="700" fill="${statusColor}">${escapeXml(statusText)}</text>
      </svg>`
      composites.push({ input: Buffer.from(svg), left: PAD, top: item.y })
      continue
    }

    const { frame, x, y: cardY, w, h } = item
    const border = frame.pass ? '#2d323c' : '#991b1b'
    const badgeColor = frame.pass ? '#34d399' : '#f87171'
    const badgeText = frame.pass ? `PASS · max ${frame.worstDeltaE.toFixed(3)}` : `FAIL · max ${frame.worstDeltaE.toFixed(3)}`
    const title = seedDisplay(frame.seed, frame.seedLabel)
    const tableTop = CARD_HEADER_H + thumbH + 8

    const swatchRows = frame.swatches
      .map((s, i) => {
        const ry = tableTop + SWATCH_HEADER_H + i * SWATCH_ROW_H
        const rowColor = s.pass ? '#d1d5db' : '#fca5a5'
        const statusCol = s.pass ? '#34d399' : '#f87171'
        const statusTxt = s.pass ? 'PASS' : 'FAIL'
        const nameShort = s.name.length > 11 ? `${s.name.slice(0, 10)}.` : s.name
        return `
          <rect x="${CARD_PAD}" y="${ry + 2}" width="30" height="19" rx="2" fill="${s.hex}" stroke="#52525b" stroke-width="0.8"/>
          <rect x="${CARD_PAD + 31}" y="${ry + 2}" width="30" height="19" rx="2" fill="${s.p01Hex}" stroke="#52525b" stroke-width="0.8"/>
          <text x="${CARD_PAD + 70}" y="${ry + 15}" font-family="Helvetica, Arial, sans-serif" font-size="10.5" fill="${rowColor}">${escapeXml(nameShort)}</text>
          <text x="${CARD_PAD + 144}" y="${ry + 15}" font-family="Menlo, Monaco, monospace" font-size="9.5" fill="#9ca3af">${escapeXml(s.hex)}→${escapeXml(s.p01Hex)}</text>
          <text x="${w - CARD_PAD - 38}" y="${ry + 15}" text-anchor="end" font-family="Menlo, Monaco, monospace" font-size="9.5" fill="${rowColor}">${s.minDeltaE.toFixed(3)}/${s.p01DeltaE.toFixed(3)}</text>
          <text x="${w - CARD_PAD}" y="${ry + 15}" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="9.5" font-weight="700" fill="${statusCol}">${statusTxt}</text>
        `
      })
      .join('')

    const cardSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
      <rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="6" fill="#1b1d22" stroke="${border}" stroke-width="1"/>
      <text x="${CARD_PAD}" y="18" font-family="Helvetica, Arial, sans-serif" font-size="12" font-weight="700" fill="#f3f4f6">${escapeXml(title)}</text>
      <text x="${w - CARD_PAD}" y="18" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="11" font-weight="700" fill="${badgeColor}">${escapeXml(badgeText)}</text>
      <rect x="${CARD_PAD}" y="${CARD_HEADER_H}" width="${THUMB_W}" height="${thumbH}" fill="#0d0e11"/>
      <text x="${CARD_PAD + 15}" y="${tableTop + 11}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="8.5" fill="#6b7280">TGT</text>
      <text x="${CARD_PAD + 46}" y="${tableTop + 11}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="8.5" fill="#6b7280">ACT</text>
      <text x="${CARD_PAD + 70}" y="${tableTop + 11}" font-family="Helvetica, Arial, sans-serif" font-size="8.5" fill="#6b7280">SWATCH</text>
      <text x="${CARD_PAD + 144}" y="${tableTop + 11}" font-family="Helvetica, Arial, sans-serif" font-size="8.5" fill="#6b7280">TARGET → ACTUAL</text>
      <text x="${w - CARD_PAD - 38}" y="${tableTop + 11}" text-anchor="end" font-family="Helvetica, Arial, sans-serif" font-size="8.5" fill="#6b7280">min/p0.1 dE</text>
      ${swatchRows}
    </svg>`

    composites.push({ input: Buffer.from(cardSvg), left: x, top: cardY })

    const thumbPng = await sharp(frameBuffers.get(frame.id), {
      raw: { width: meta.renderSize.width, height: meta.renderSize.height, channels: 4 },
    })
      .resize(thumbW, thumbH, { fit: 'fill' })
      .png()
      .toBuffer()
    composites.push({ input: thumbPng, left: x + CARD_PAD + thumbOffsetX, top: cardY + CARD_HEADER_H })
  }

  await sharp({
    create: { width: sheetW, height: sheetH, channels: 3, background: '#121316' },
  })
    .composite(composites)
    .jpeg({ quality: 88 })
    .toFile(outFile)
}

async function main() {
  const args = parseArgs()
  if (args.help) {
    console.log(USAGE)
    return
  }

  const moods = parseMoods(list(args.mood))
  const packs = parsePacks(list(args.pack ?? args.packs))
  const modes = parseModes(args.mode)
  const seedsOverride = parseSeeds(list(args.seeds ?? args.seed))
  const mixSpec = typeof args.mix === 'string' ? args.mix : 'default'
  const threshold = args.threshold !== undefined && args.threshold !== true ? Number(args.threshold) : DEFAULT_THRESHOLD
  if (!Number.isFinite(threshold) || threshold <= 0) throw new Error(`Invalid --threshold "${args.threshold}". Expected positive number.`)
  const longEdge = args.size !== undefined && args.size !== true ? Number(args.size) : DEFAULT_RENDER_LONG
  if (!Number.isFinite(longEdge) || longEdge < 32) throw new Error(`Invalid --size "${args.size}". Expected pixels >= 32.`)

  const outDir = path.resolve(typeof args.out === 'string' ? args.out : path.join(ROOT, 'artifacts', 'hex-eval'))
  const wantJsonStdout = args.json === true
  const extraJsonPath = typeof args.json === 'string' ? path.resolve(args.json) : null
  const skipSheet = args['no-sheet'] === true
  const noFail = args['no-fail'] === true

  const started = Date.now()
  const harness = await startHarness()
  const frameBuffers = new Map()

  try {
    const packsMod = await harness.ssr('/src/light/color/packs.ts')
    const mixMod = await harness.ssr('/src/light/color/mix.ts')
    const lightModeMod = await harness.ssr('/src/light/color/lightMode.ts')
    const frameMod = await harness.ssr('/src/light/engine/frame.ts')
    const toolSceneMod = await harness.ssr('/src/tool/toolScene.ts')
    const filterMod = await harness.ssr('/src/tool/filterControl.ts')

    const format = parseFormatSpec(args.format, frameMod.FORMAT_SIZES)
    const aspect = frameMod.frameAspect(format.width, format.height)
    const renderSize = renderDimensions(aspect, longEdge)

    const cases = buildEvalCases({
      moods,
      packs,
      modes,
      seedsOverride,
      hasLightMode: (packId) => lightModeMod.hasLightMode(packsMod.getPack(packId)),
    })

    const frames = []
    for (const c of cases) {
      const pack = packsMod.getPack(c.packId)
      const lightMode = c.mode === 'light'
      const mix = resolveMixSpec(pack, mixSpec, lightMode, mixMod, lightModeMod)
      const ordered = packsMod.hueOrder(pack)
      const swatches = activeSwatchesForMix(pack, mix, ordered)

      const scene = toolSceneMod.toolScene({
        look: c.mood,
        pack: c.packId,
        seed: c.seed,
        frame: { width: format.width, height: format.height },
        ...filterMod.DEFAULT_FILTER,
        shares: mix.shares,
        ground: lightMode ? 1 : 0,
      })

      const rendered = await harness.render({
        scene,
        width: renderSize.width,
        height: renderSize.height,
        aspect,
        supersample: 2,
      })

      const metrics = measureFrameHexHits(rendered.data, rendered.width, rendered.height, swatches, {
        channels: 4,
        threshold,
      })

      const id = `${c.mood.replace('.', '-')}-${c.packId}-${c.mode}-s${c.seed}`
      if (!skipSheet) frameBuffers.set(id, rendered.data)

      frames.push({
        id,
        mood: c.mood,
        pack: c.packId,
        packName: pack.name,
        mode: c.mode,
        seed: c.seed,
        seedLabel: c.seedLabel,
        renderMs: Math.round(rendered.ms),
        ...metrics,
      })
    }

    const elapsedSeconds = (Date.now() - started) / 1000
    const summary = summarizeFrames(frames, {
      format: format.id,
      exportSize: { width: format.width, height: format.height },
      renderSize,
      mix: mixSpec,
      threshold,
      elapsedSeconds: Math.round(elapsedSeconds * 10) / 10,
      generatedAt: new Date().toISOString(),
    })

    await fs.mkdir(outDir, { recursive: true })
    const reportJson = JSON.stringify(summary, null, 2)
    await fs.writeFile(path.join(outDir, 'report.json'), `${reportJson}\n`)
    await fs.writeFile(path.join(outDir, 'summary.md'), formatMarkdownSummary(summary))
    if (extraJsonPath) {
      await fs.mkdir(path.dirname(extraJsonPath), { recursive: true })
      await fs.writeFile(extraJsonPath, `${reportJson}\n`)
    }
    if (!skipSheet) {
      await writeContactSheet(summary, frameBuffers, path.join(outDir, 'sheet.jpg'))
    }

    if (wantJsonStdout) {
      console.log(reportJson)
    } else {
      console.log(formatTerminalReport(summary))
      const written = skipSheet ? 'summary.md, report.json' : 'summary.md, report.json, sheet.jpg'
      console.log(`Output: ${outDir} (${written})`)
    }

    if (!summary.totals.pass && !noFail) {
      process.exitCode = 1
    }
  } finally {
    await harness.close()
  }
}

await main()
