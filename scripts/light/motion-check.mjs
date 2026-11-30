// Motion check (owner, 2026-11-25: Play and Export video). Drives the tool page in system Chrome (Playwright) and
// records, for each case: how Play runs (the wait for its pre-pass, the growth's length in time, the preview's frames a
// second, the line's length over time) and the preview's frames while it plays; then one Export video, its time and
// size, the MP4 read back (its boxes in Node; every sample decoded in the page with WebCodecs) and a strip of the
// decoded frames. Strips are set next to the clip strips of scripts/light/motion.mjs when --clips has them. The
// first case also gets screenshots of the page idle, playing and exporting, and its video's last frame is compared
// with the image Export of the same line. Then it checks that Stop, Shuffle and a drag stop Play, that Play without a
// line keeps the line it grew, and that Cancel saves nothing. It uses a running dev server and never starts one.
// Usage: node scripts/light/motion-check.mjs [--url http://localhost:3104] [--out artifacts/motion-ui]
//   [--clips ../../artifacts/motion] [--only sunrise,contour,rush] [--no-export]
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { chromium } from '@playwright/test'
import { list, parseArgs } from './lib/args.mjs'
import { ROOT } from './lib/harness.mjs'

/** The clip lines of scripts/light/motion.mjs --set first, 16:9 in Bold, so strips compare frame for frame. */
const CASES = [
  { name: 'sunrise', clip: 'sunrise-bold-rise', query: 'mood=sunset&pack=bold&seed=1&format=16x9&from=0.5,1.02&to=0.5,-0.15' },
  { name: 'contour', clip: 'contour-bold-rim', query: 'mood=contour&pack=bold&seed=4&format=16x9&from=0.2,0.6&to=0.9,0.55' },
  { name: 'rush', clip: 'rush-bold', query: 'mood=rush&pack=bold&seed=1&format=16x9&from=-0.05,0.75&to=1.05,0.3' },
]
const FPS = 30
const GROWTH_FRAMES = 120
/** The clip strips' frames: every 10th and the last of the growth. */
const STRIP_FRAMES = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 119]
const STRIP_WIDTH = 400
const BACKGROUND = '#161616'

const args = parseArgs()
const url = typeof args.url === 'string' ? args.url.replace(/\/$/, '') : 'http://localhost:3104'
const outDir = path.resolve(ROOT, typeof args.out === 'string' ? args.out : 'artifacts/motion-ui')
const clipsDir = typeof args.clips === 'string' ? path.resolve(args.clips) : null
const only = list(args.only)
const cases = CASES.filter((c) => !only.length || only.includes(c.name))
const exporting = args['no-export'] !== true
fs.mkdirSync(outDir, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const round = (x, digits = 3) => Math.round(x * 10 ** digits) / 10 ** digits

/** Records the preview's draws and the drawn line's ends and visibility, with page times. */
function instrument() {
  const state = { draws: [], lines: [] }
  window.__motion = state
  const watch = () => {
    const canvas = document.querySelector('.tool-frame canvas')
    const svg = document.querySelector('.tool-frame svg')
    const line = svg?.querySelector('line')
    if (!canvas || !line) {
      requestAnimationFrame(watch)
      return
    }
    new MutationObserver(() => state.draws.push({ t: performance.now(), scale: Number(canvas.dataset.scale), supersample: Number(canvas.dataset.supersample) })).observe(canvas, {
      attributes: true,
      attributeFilter: ['data-frame'],
    })
    const note = () =>
      state.lines.push({
        t: performance.now(),
        shown: getComputedStyle(svg).display !== 'none',
        ends: ['x1', 'y1', 'x2', 'y2'].map((name) => Number.parseFloat(line.getAttribute(name) ?? 'NaN') / 100),
      })
    new MutationObserver(note).observe(line, { attributes: true })
    new MutationObserver(note).observe(svg, { attributes: true, attributeFilter: ['style'] })
  }
  watch()
}

// --------------------------------------------------------------------------------------------------- the MP4 in Node

function boxesIn(buffer, start, end) {
  const found = []
  for (let at = start; at + 8 <= end; ) {
    let size = buffer.readUInt32BE(at)
    const type = buffer.toString('latin1', at + 4, at + 8)
    let header = 8
    if (size === 1) {
      size = Number(buffer.readBigUInt64BE(at + 8))
      header = 16
    } else if (size === 0) size = end - at
    found.push({ type, body: at + header, end: at + size })
    at += size
  }
  return found
}

function child(buffer, box, type, skip = 0) {
  const found = boxesIn(buffer, (box ? box.body : 0) + skip, box ? box.end : buffer.length).find((b) => b.type === type)
  if (!found) throw new Error(`The MP4 has no ${type} box`)
  return found
}

/** The MP4's top boxes, length, frame size, codec, key frames and every sample's bytes. */
function readMp4(buffer) {
  const top = boxesIn(buffer, 0, buffer.length).map((b) => b.type)
  const moov = child(buffer, null, 'moov')
  const mvhd = child(buffer, moov, 'mvhd')
  const v1 = buffer[mvhd.body] === 1
  const timescale = buffer.readUInt32BE(mvhd.body + (v1 ? 20 : 12))
  const duration = v1 ? Number(buffer.readBigUInt64BE(mvhd.body + 24)) : buffer.readUInt32BE(mvhd.body + 16)
  const trak = child(buffer, moov, 'trak')
  const tkhd = child(buffer, trak, 'tkhd')
  const stbl = child(buffer, child(buffer, child(buffer, trak, 'mdia'), 'minf'), 'stbl')
  const stsd = child(buffer, stbl, 'stsd')
  const avc1 = child(buffer, stsd, 'avc1', 8)
  const avcC = child(buffer, avc1, 'avcC', 78)
  const description = buffer.subarray(avcC.body, avcC.end)
  const stsz = child(buffer, stbl, 'stsz')
  const fixed = buffer.readUInt32BE(stsz.body + 4)
  const count = buffer.readUInt32BE(stsz.body + 8)
  const sizes = Array.from({ length: count }, (_, i) => fixed || buffer.readUInt32BE(stsz.body + 12 + 4 * i))
  const stss = child(buffer, stbl, 'stss')
  const keys = Array.from({ length: buffer.readUInt32BE(stss.body + 4) }, (_, i) => buffer.readUInt32BE(stss.body + 8 + 4 * i))
  const stsc = child(buffer, stbl, 'stsc')
  const runs = Array.from({ length: buffer.readUInt32BE(stsc.body + 4) }, (_, i) => ({ first: buffer.readUInt32BE(stsc.body + 8 + 12 * i), perChunk: buffer.readUInt32BE(stsc.body + 12 + 12 * i) }))
  const co = boxesIn(buffer, stbl.body, stbl.end).find((b) => b.type === 'stco' || b.type === 'co64')
  const chunks = Array.from({ length: buffer.readUInt32BE(co.body + 4) }, (_, i) => (co.type === 'stco' ? buffer.readUInt32BE(co.body + 8 + 4 * i) : Number(buffer.readBigUInt64BE(co.body + 8 + 8 * i))))
  const samples = []
  for (const [c, offset] of chunks.entries()) {
    const perChunk = runs.filter((run) => run.first <= c + 1).at(-1).perChunk
    let at = offset
    for (let s = 0; s < perChunk && samples.length < count; s++) {
      samples.push(buffer.subarray(at, at + sizes[samples.length]))
      at += sizes[samples.length - 1]
    }
  }
  const codec = `avc1.${[...description.subarray(1, 4)].map((b) => b.toString(16).padStart(2, '0')).join('')}`
  return {
    top,
    seconds: duration / timescale,
    width: buffer.readUInt32BE(tkhd.end - 8) / 65536,
    height: buffer.readUInt32BE(tkhd.end - 4) / 65536,
    codec,
    count,
    keys,
    description,
    samples,
  }
}

/** Decodes every sample in the page with WebCodecs; returns the number of frames out and JPEGs of the asked ones. */
function decodeInPage(page, mp4, wanted) {
  return page.evaluate(
    async ({ codec, width, height, description, samples, keys, wanted }) => {
      const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
      const canvas = new OffscreenCanvas(width, height)
      const context = canvas.getContext('2d')
      const pending = []
      let count = 0
      let failure = null
      const decoder = new VideoDecoder({
        output: (frame) => {
          count++
          const k = Math.round((frame.timestamp * 30) / 1e6)
          if (wanted.includes(k)) {
            context.drawImage(frame, 0, 0)
            pending.push(canvas.convertToBlob({ type: k === wanted[wanted.length - 1] ? 'image/png' : 'image/jpeg', quality: 0.9 }).then(async (blob) => ({ k, bytes: [...new Uint8Array(await blob.arrayBuffer())] })))
          }
          frame.close()
        },
        error: (error) => (failure = String(error)),
      })
      decoder.configure({ codec, codedWidth: width, codedHeight: height, description: fromBase64(description) })
      samples.forEach((sample, k) =>
        decoder.decode(new EncodedVideoChunk({ type: keys.includes(k + 1) ? 'key' : 'delta', timestamp: Math.round((k * 1e6) / 30), duration: 33333, data: fromBase64(sample) })),
      )
      await decoder.flush()
      decoder.close()
      return { count, failure, frames: await Promise.all(pending) }
    },
    { codec: mp4.codec, width: mp4.width, height: mp4.height, description: mp4.description.toString('base64'), samples: mp4.samples.map((s) => s.toString('base64')), keys: mp4.keys, wanted },
  )
}

// ---------------------------------------------------------------------------------------------------------- images

const escapeXml = (value) => String(value).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
const svgText = (width, height, lines, size = 13) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${lines
      .map((line, i) => `<text x="4" y="${16 + i * 18}" fill="${i ? '#c8c8c8' : '#e8e8e8'}" font-family="Helvetica, Arial, sans-serif" font-size="${size}">${escapeXml(line)}</text>`)
      .join('')}</svg>`,
  )

/** Panels in rows of 4: a caption over each picture, and a title above. */
async function strip(file, title, panels) {
  const meta = await sharp(panels[0].image).metadata()
  const height = Math.round((STRIP_WIDTH * meta.height) / meta.width)
  const columns = 4
  const caption = 20
  const gap = 8
  const titleHeight = 8 + title.length * 18
  const rows = Math.ceil(panels.length / columns)
  const width = columns * (STRIP_WIDTH + gap) - gap
  const total = titleHeight + rows * (caption + height + gap)
  const composites = [{ input: svgText(width, titleHeight, title), left: 0, top: 0 }]
  for (const [i, panel] of panels.entries()) {
    const left = (i % columns) * (STRIP_WIDTH + gap)
    const top = titleHeight + Math.floor(i / columns) * (caption + height + gap)
    composites.push({ input: svgText(STRIP_WIDTH, caption, [panel.caption], 12), left, top })
    composites.push({ input: await sharp(panel.image).resize(STRIP_WIDTH, height).toBuffer(), left, top: top + caption })
  }
  await sharp({ create: { width, height: total, channels: 3, background: BACKGROUND } }).composite(composites).jpeg({ quality: 85 }).toFile(file)
}

/** Two images one above the other at one width, each under a title. */
async function stack(file, parts) {
  const width = 1660
  const pieces = []
  for (const part of parts) {
    const image = await sharp(part.file).resize({ width }).toBuffer()
    pieces.push({ title: svgText(width, 26, [part.title], 15), image, height: (await sharp(image).metadata()).height })
  }
  const total = pieces.reduce((sum, p) => sum + 26 + p.height + 12, 0)
  const composites = []
  let top = 0
  for (const piece of pieces) {
    composites.push({ input: piece.title, left: 0, top })
    composites.push({ input: piece.image, left: 0, top: top + 26 })
    top += 26 + piece.height + 12
  }
  await sharp({ create: { width, height: total, channels: 3, background: BACKGROUND } }).composite(composites).jpeg({ quality: 85 }).toFile(file)
}

// --------------------------------------------------------------------------------------------------------- the page

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const report = { url, when: new Date().toISOString(), cases: [], checks: [] }
let failed = false
const check = (name, ok, detail) => {
  report.checks.push({ name, ok: Boolean(ok), detail })
  if (!ok) failed = true
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`)
}

try {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2, acceptDownloads: true })
  await context.addInitScript(instrument)
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  const settle = () => page.waitForFunction(() => document.querySelector('.tool-frame canvas')?.dataset.settled === 'true', null, { timeout: 180_000 })
  const open = async (query) => {
    await page.goto(`${url}/?${query}`, { waitUntil: 'load', timeout: 180_000 })
    await settle()
    await sleep(1500)
    await settle()
  }
  const now = () => page.evaluate(() => performance.now())
  const playLabel = () => page.evaluate(() => [...document.querySelectorAll('.tool-panel button')].find((b) => b.textContent === 'Play' || b.textContent === 'Stop')?.textContent ?? null)
  const query = () => page.evaluate(() => Object.fromEntries(new URLSearchParams(window.location.search)))
  const lineShown = () => page.evaluate(() => getComputedStyle(document.querySelector('.tool-frame svg')).display !== 'none')
  const waitForLabel = async (label, timeout = 15_000) => {
    const end = Date.now() + timeout
    while ((await playLabel()) !== label) {
      if (Date.now() > end) throw new Error(`Play's button never read ${label}`)
      await sleep(50)
    }
  }
  const resetRecord = () =>
    page.evaluate(() => {
      window.__motion.draws = []
      window.__motion.lines = []
    })

  /** Play without screenshots, for its timing: the wait for the pre-pass, the growth's length and the preview's frames. */
  const timePlay = async () => {
    await resetRecord()
    const clicked = await now()
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    await waitForLabel('Stop', 3000)
    await waitForLabel('Play', 20_000)
    await sleep(600)
    const { draws, lines } = await page.evaluate(() => window.__motion)
    const first = lines.find((l) => l.shown)
    const moving = lines.find((l) => l.shown && l.ends.some((v, i) => Math.abs(v - first.ends[i]) > 1e-6))
    const hidden = lines.find((l) => !l.shown && l.t > first.t)
    const during = draws.filter((d) => d.t >= moving.t && d.t <= hidden.t)
    const full = lines.filter((l) => l.shown).at(-1).ends
    const axis = Math.abs(full[2] - full[0]) >= Math.abs(full[3] - full[1]) ? 0 : 1
    const shareOf = (ends) => (ends[2 + axis] - ends[axis]) / (full[2 + axis] - full[axis])
    const shareAtTime = (seconds) => {
      const at = moving.t + seconds * 1000
      const before = lines.filter((l) => l.shown && l.t <= at).at(-1)
      return before ? shareOf(before.ends) : null
    }
    return {
      wait: round((moving.t - clicked) / 1000, 2),
      growth: round((hidden.t - moving.t) / 1000, 2),
      previewFps: round(during.length / ((hidden.t - moving.t) / 1000), 1),
      smallerFrames: during.filter((d) => d.scale < 1).length,
      frames: during.length,
      start: round(shareOf(first.ends), 3),
      at: Object.fromEntries([0.5, 1, 1.3, 2, 3, 3.5].map((s) => [`${s}s`, round(shareAtTime(s), 3)])),
    }
  }

  /** Play with screenshots of the preview, by the time since the line started growing. */
  const shootPlay = async (name, playingShot) => {
    await resetRecord()
    await page.getByRole('button', { name: 'Play', exact: true }).click()
    const frame = page.locator('.tool-frame')
    const shots = []
    let shotPlaying = !playingShot
    for (;;) {
      const before = await now()
      const image = await frame.screenshot({ type: 'jpeg', quality: 88, scale: 'css' })
      const after = await now()
      shots.push({ t: (before + after) / 2, image })
      const label = await playLabel()
      if (!shotPlaying && label === 'Stop' && shots.length > 12) {
        await page.screenshot({ path: path.join(outDir, playingShot), scale: 'css' })
        shotPlaying = true
      }
      if (label === 'Play') break
    }
    const { lines } = await page.evaluate(() => window.__motion)
    const first = lines.find((l) => l.shown)
    const moving = lines.find((l) => l.shown && l.ends.some((v, i) => Math.abs(v - first.ends[i]) > 1e-6)) ?? first
    const full = lines.filter((l) => l.shown).at(-1).ends
    const axis = Math.abs(full[2] - full[0]) >= Math.abs(full[3] - full[1]) ? 0 : 1
    const shareAt = (t) => {
      const before = lines.filter((l) => l.shown && l.t <= t).at(-1)
      return before ? (before.ends[2 + axis] - before.ends[axis]) / (full[2 + axis] - full[axis]) : 1
    }
    const panels = []
    for (const k of STRIP_FRAMES) {
      const at = moving.t + (k / FPS) * 1000
      const nearest = shots.reduce((best, shot) => (Math.abs(shot.t - at) < Math.abs(best.t - at) ? shot : best))
      panels.push({ image: nearest.image, caption: `${((nearest.t - moving.t) / 1000).toFixed(2)} s (frame ${k} at ${(k / FPS).toFixed(2)} s), line ${shareAt(nearest.t).toFixed(2)}` })
    }
    panels.push({ image: shots.at(-1).image, caption: 'after Play' })
    const file = path.join(outDir, `play-${name}-strip.jpg`)
    await strip(file, [`${name}: the preview while Play runs (screenshots, the line drawn as while dragging); time since the line started growing, and the line's length as a share of the full line`], panels)
    shots.forEach((shot, i) => {
      if (i % 3 === 0) fs.writeFileSync(path.join(outDir, `play-${name}-${String(i).padStart(3, '0')}.jpg`), shot.image)
    })
    return { file, shots: shots.length }
  }

  /** Export video: its progress, a screenshot while it runs, the download, and the MP4 read back. */
  const exportVideo = async (name, exportingShot) => {
    const download = page.waitForEvent('download', { timeout: 600_000 })
    const started = Date.now()
    await page.getByRole('button', { name: 'Export video', exact: true }).click()
    const progress = []
    let shot = !exportingShot
    for (;;) {
      const value = await page.evaluate(() => document.querySelector('.tool-progress')?.getAttribute('aria-valuenow') ?? null)
      progress.push([round((Date.now() - started) / 1000, 1), value === null ? null : Number(value)])
      if (!shot && value !== null && Number(value) >= 30) {
        await page.screenshot({ path: path.join(outDir, exportingShot), scale: 'css' })
        shot = true
      }
      if (value === null && progress.length > 2) break
      if (await page.getByRole('button', { name: "Couldn't export video" }).count()) throw new Error(`${name}: the export failed`)
      await sleep(250)
    }
    const file = await download
    const seconds = (Date.now() - started) / 1000
    const target = path.join(outDir, file.suggestedFilename())
    await file.saveAs(target)
    const buffer = fs.readFileSync(target)
    const mp4 = readMp4(buffer)
    const wanted = [...STRIP_FRAMES, GROWTH_FRAMES, 149]
    const decoded = await decodeInPage(page, mp4, wanted)
    const byFrame = new Map(decoded.frames.map((f) => [f.k, Buffer.from(f.bytes)]))
    const panels = wanted.map((k) => ({ image: byFrame.get(k), caption: `video frame ${k}, ${(k / FPS).toFixed(2)} s${k >= GROWTH_FRAMES ? ' (held)' : ''}` }))
    const stripFile = path.join(outDir, `video-${name}-strip.jpg`)
    await strip(stripFile, [`${name}: the exported MP4 decoded in Chrome with WebCodecs, every 10th frame of the growth, its last frame, and the hold`, `${file.suggestedFilename()}, ${mp4.width} x ${mp4.height}, ${(buffer.length / 1e6).toFixed(2)} MB, ${mp4.count} frames, ${mp4.seconds.toFixed(2)} s, ${mp4.codec}`], panels)
    const last = path.join(outDir, `video-${name}-frame-149.png`)
    fs.writeFileSync(last, byFrame.get(149))
    return {
      file: target,
      name: file.suggestedFilename(),
      seconds: round(seconds, 1),
      bytes: buffer.length,
      mp4: { top: mp4.top, seconds: round(mp4.seconds, 3), width: mp4.width, height: mp4.height, codec: mp4.codec, frames: mp4.count, keys: mp4.keys },
      decoded: { frames: decoded.count, failure: decoded.failure },
      progress,
      strip: stripFile,
      last,
    }
  }

  for (const [index, c] of cases.entries()) {
    await open(c.query)
    if (index === 0) await page.screenshot({ path: path.join(outDir, 'idle.png'), scale: 'css' })
    const timing = await timePlay()
    check(`${c.name}: Play keeps the link's line when it ends`, (await query()).from === new URLSearchParams(c.query).get('from'))
    console.log(`${c.name}: pre-pass ${timing.wait} s, growth ${timing.growth} s, ${timing.previewFps} preview frames a second (${timing.smallerFrames} of ${timing.frames} smaller), line at ${JSON.stringify(timing.at)}`)
    check(`${c.name}: the line grows for about 4 s`, timing.growth > 3.8 && timing.growth < 4.6, `${timing.growth} s`)
    check(`${c.name}: the growth starts at 5% of the line`, Math.abs(timing.start - 0.05) < 0.003, String(timing.start))
    await open(c.query)
    const play = await shootPlay(c.name, index === 0 ? 'playing.png' : null)
    const entry = { name: c.name, query: c.query, timing, play }
    if (exporting) {
      await open(c.query)
      const video = await exportVideo(c.name, index === 0 ? 'exporting.png' : null)
      console.log(`${c.name}: exported ${video.name} in ${video.seconds} s, ${(video.bytes / 1e6).toFixed(2)} MB, ${video.mp4.frames} frames, ${video.mp4.seconds} s, decoded ${video.decoded.frames}`)
      check(`${c.name}: the MP4 has 150 frames and lasts 5 s`, video.mp4.frames === 150 && Math.abs(video.mp4.seconds - 5) < 0.01, `${video.mp4.frames} frames, ${video.mp4.seconds} s`)
      check(`${c.name}: Chrome decodes all 150 frames`, video.decoded.frames === 150 && !video.decoded.failure, `${video.decoded.frames}${video.decoded.failure ? `, ${video.decoded.failure}` : ''}`)
      check(`${c.name}: the MP4 is 1920 x 1080`, video.mp4.width === 1920 && video.mp4.height === 1080)
      check(`${c.name}: the file is named like the image export`, /^(sunset|contour|rush)\.[a-z]+-bold-16x9-seed\d+-from[-\d.,]+-to[-\d.,]+\.mp4$/.test(video.name), video.name)
      entry.video = video
      if (index === 0) {
        // The video's held last frame against the image Export of the same state, at the video's size.
        const imageDownload = page.waitForEvent('download', { timeout: 120_000 })
        await page.getByRole('button', { name: 'Export', exact: true }).click()
        const image = await imageDownload
        const imageFile = path.join(outDir, image.suggestedFilename())
        await image.saveAs(imageFile)
        const still = await sharp(imageFile).resize(1920, 1080, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer()
        const frame = await sharp(video.last).removeAlpha().raw().toBuffer()
        const differences = new Float64Array(256)
        let total = 0
        for (let i = 0; i < still.length; i++) {
          const d = Math.abs(still[i] - frame[i])
          differences[d]++
          total += d
        }
        let seen = 0
        let p99 = 0
        for (let d = 0; d < 256; d++) {
          seen += differences[d]
          if (seen >= 0.99 * still.length) {
            p99 = d
            break
          }
        }
        entry.lastFrameVsImage = { image: imageFile, meanCodeValues: round(total / still.length, 2), p99CodeValues: p99 }
        await sharp(still, { raw: { width: 1920, height: 1080, channels: 3 } }).extract({ left: 1280, top: 0, width: 640, height: 360 }).resize(1280, 720, { kernel: 'nearest' }).png().toFile(path.join(outDir, `zoom-${c.name}-image.png`))
        await sharp(frame, { raw: { width: 1920, height: 1080, channels: 3 } }).extract({ left: 1280, top: 0, width: 640, height: 360 }).resize(1280, 720, { kernel: 'nearest' }).png().toFile(path.join(outDir, `zoom-${c.name}-video.png`))
        console.log(`${c.name}: the video's last frame differs from the image export by ${entry.lastFrameVsImage.meanCodeValues} code values on average (99th percentile ${p99})`)
      }
    }
    if (clipsDir && fs.existsSync(path.join(clipsDir, `${c.clip}-strip.jpg`))) {
      const parts = [
        { title: `Play in the tool: ${c.name}, ${c.query}`, file: play.file },
        ...(entry.video ? [{ title: `Export video from the tool, decoded`, file: entry.video.strip }] : []),
        { title: `The clip of scripts/light/motion.mjs (${c.clip})`, file: path.join(clipsDir, `${c.clip}-strip.jpg`) },
      ]
      entry.compare = path.join(outDir, `compare-${c.name}.jpg`)
      await stack(entry.compare, parts)
    }
    report.cases.push(entry)
  }

  // Stop, Shuffle and a drag stop Play; Play without a line keeps the line it grew; Cancel saves nothing.
  const base = 'mood=sunset&pack=bold&seed=1&format=16x9'
  await open(base)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await sleep(1500)
  await page.getByRole('button', { name: 'Stop', exact: true }).click()
  await sleep(300)
  check('Stop stops Play and hides the line, and the link has no line', (await playLabel()) === 'Play' && !(await lineShown()) && !(await query()).from)

  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await sleep(1500)
  const seedBefore = (await query()).seed
  await page.getByRole('button', { name: 'Shuffle', exact: true }).click()
  await sleep(500)
  check('Shuffle stops Play', (await playLabel()) === 'Play' && !(await lineShown()) && (await query()).seed !== seedBefore)

  await open(base)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await sleep(1500)
  const box = await page.locator('.tool-frame').boundingBox()
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.8)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5, { steps: 8 })
  const labelWhileDragging = await playLabel()
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.2, { steps: 8 })
  await page.mouse.up()
  await sleep(800)
  const dragged = await query()
  check('A drag stops Play and its line is kept', labelWhileDragging === 'Play' && dragged.from === '0.3,0.8' && dragged.to === '0.7,0.2', `${dragged.from} to ${dragged.to}`)

  await open(base)
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await waitForLabel('Stop', 3000)
  await waitForLabel('Play', 20_000)
  await sleep(800)
  const grown = await query()
  check('Play without a line keeps the line it grew', Boolean(grown.from && grown.to), `${grown.from} to ${grown.to}`)

  if (exporting) {
    await open(base)
    let downloads = 0
    page.on('download', () => downloads++)
    // From the keyboard: Enter on Export video, then Enter on Cancel, which has the focus by then.
    await page.getByRole('button', { name: 'Export video', exact: true }).focus()
    await page.keyboard.press('Enter')
    await page.waitForSelector('.tool-progress', { timeout: 10_000 })
    const focusedWhileBusy = await page.evaluate(() => document.activeElement?.textContent ?? null)
    await sleep(1500)
    const before = await page.evaluate(() => Number(document.querySelector('.tool-progress')?.getAttribute('aria-valuenow')))
    await page.keyboard.press('Enter')
    await sleep(1000)
    const focusedAfter = await page.evaluate(() => document.activeElement?.textContent ?? null)
    const rowBack = await page.evaluate(() => [...document.querySelectorAll('.tool-panel button')].some((b) => b.textContent === 'Export video'))
    await sleep(3000)
    check('Cancel stops the export, brings the button back and saves nothing', rowBack && downloads === 0, `stopped at ${before}%`)
    check('The keyboard stays on the row: Cancel takes the focus, then Export video again', focusedWhileBusy === 'Cancel' && focusedAfter === 'Export video', `${focusedWhileBusy}, then ${focusedAfter}`)
  }
  check('No errors on the page', errors.length === 0, errors.join(' | '))
} finally {
  await browser.close()
}

fs.writeFileSync(path.join(outDir, 'report.json'), JSON.stringify(report, (key, value) => (key === 'image' ? undefined : value), 1))
const lines = [
  `# Motion check, ${report.when}`,
  '',
  `${url}, headless system Chrome, 1440 x 900 at 2x.`,
  '',
  ...report.cases.flatMap((c) => [
    `## ${c.name}`,
    '',
    `- Link: \`?${c.query}\``,
    `- Play: the pre-pass took ${c.timing.wait} s, the line grew for ${c.timing.growth} s, at ${c.timing.previewFps} preview frames a second (${c.timing.smallerFrames} of ${c.timing.frames} drawn smaller while moving). The line's length as a share of the full line: ${Object.entries(c.timing.at)
      .map(([s, v]) => `${v} at ${s}`)
      .join(', ')}.`,
    `- Preview frames: \`${path.basename(c.play.file)}\` (${c.play.shots} screenshots).`,
    ...(c.video
      ? [
          `- Export video: \`${c.video.name}\`, ${c.video.seconds} s, ${(c.video.bytes / 1e6).toFixed(2)} MB; ${c.video.mp4.width} x ${c.video.mp4.height}, ${c.video.mp4.frames} frames, ${c.video.mp4.seconds} s, ${c.video.mp4.codec}, key frames ${c.video.mp4.keys.join(', ')}; Chrome decoded ${c.video.decoded.frames} frames. Strip: \`${path.basename(c.video.strip)}\`.`,
        ]
      : []),
    ...(c.lastFrameVsImage
      ? [`- The video's held last frame against the image Export of the same state at 1920 x 1080: ${c.lastFrameVsImage.meanCodeValues} code values apart on average, 99th percentile ${c.lastFrameVsImage.p99CodeValues}. Crops: \`zoom-${c.name}-image.png\`, \`zoom-${c.name}-video.png\`.`]
      : []),
    ...(c.compare ? [`- Next to the clip: \`${path.basename(c.compare)}\`.`] : []),
    '',
  ]),
  '## Checks',
  '',
  ...report.checks.map((c) => `- ${c.ok ? 'ok' : 'FAIL'}: ${c.name}${c.detail ? ` (${c.detail})` : ''}`),
  '',
]
fs.writeFileSync(path.join(outDir, 'summary.md'), lines.join('\n'))
console.log(`summary: ${path.relative(process.cwd(), path.join(outDir, 'summary.md'))}`)
process.exit(failed ? 1 : 0)
