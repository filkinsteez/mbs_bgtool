// Motion check (owner, 2026-11-30: the timeline and the path; 2026-11-25: Export video). Drives the tool page in system
// Chrome (Playwright) on a running dev server and never starts one. For each case it times the timeline's Play (the
// wait for the pre-pass, how long the playhead runs and how long the light's line grows, the preview's frames a
// second, and the line's length along the path over time, read from the ring the preview draws on the path), then puts
// the playhead at 0, 1, 2, 3, 4 and 5 s from the keyboard and takes the preview with the timeline at each
// (`4-frames-<case>.jpg`), then exports the video and reads the MP4 back (its boxes in Node; every sample decoded in
// the page with WebCodecs) with a strip of the decoded frames. Strips are set next to the clip strips of
// scripts/light/motion.mjs when --clips has them. The first case also writes `1-timeline-idle.png`,
// `2-scrubbing-with-path.png`, `3-playing.png` and `exporting.png`, checks that the preview draws fast frames while the
// playhead is dragged and a settled frame after the release, and compares the video's held last frame with the image
// Export of the same line. Then it checks the timeline's rules: no Play row under Shuffle; without a line the timeline
// keeps the mood's default line as the line and draws it as the path; Pause keeps the time and Play goes on from it;
// Play at the end starts from 0; the keys; a new drag puts the playhead at the end with the new path; Shuffle and a new
// pack put it at the end and keep the path; Cmd+Z and a new mood put it at the end; Cancel on Export video saves nothing.
// Usage: node scripts/light/motion-check.mjs [--url http://localhost:3104] [--out artifacts/motion-timeline]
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
/** Where the frames strip puts the playhead, in seconds. */
const POSITIONS = [0, 1, 2, 3, 4, 5]
const TIMELINE_SECONDS = 5
const STRIP_WIDTH = 400
const BACKGROUND = '#161616'

const args = parseArgs()
const url = typeof args.url === 'string' ? args.url.replace(/\/$/, '') : 'http://localhost:3104'
const outDir = path.resolve(ROOT, typeof args.out === 'string' ? args.out : 'artifacts/motion-timeline')
const clipsDir = typeof args.clips === 'string' ? path.resolve(args.clips) : null
const only = list(args.only)
const cases = CASES.filter((c) => !only.length || only.includes(c.name))
const exporting = args['no-export'] !== true
fs.mkdirSync(outDir, { recursive: true })

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const round = (x, digits = 3) => Math.round(x * 10 ** digits) / 10 ** digits

/**
 * Records, with page times, the preview's draws, and the path, the ring on it and the playhead's time at every change
 * of the drawn path or the timeline.
 */
function instrument() {
  const state = { draws: [], marks: [] }
  window.__motion = state
  const watch = () => {
    const canvas = document.querySelector('.tool-frame canvas')
    const svg = document.querySelector('.tool-frame svg')
    const track = document.querySelector('.tool-timeline-track')
    if (!canvas || !svg || !track) {
      requestAnimationFrame(watch)
      return
    }
    new MutationObserver(() => state.draws.push({ t: performance.now(), scale: Number(canvas.dataset.scale), supersample: Number(canvas.dataset.supersample) })).observe(canvas, {
      attributes: true,
      attributeFilter: ['data-frame'],
    })
    const at = (element, name) => Number.parseFloat(element?.getAttribute(name) ?? 'NaN') / 100
    const note = () => {
      const line = svg.querySelectorAll('line')[1]
      const ring = svg.querySelectorAll('circle.tool-path-end')[1]
      state.marks.push({
        t: performance.now(),
        shown: getComputedStyle(svg).display !== 'none',
        path: ['x1', 'y1', 'x2', 'y2'].map((name) => at(line, name)),
        ring: ring ? [at(ring, 'cx'), at(ring, 'cy')] : null,
        time: Number(track.getAttribute('aria-valuenow')),
      })
    }
    new MutationObserver(note).observe(svg, { attributes: true, childList: true, subtree: true })
    new MutationObserver(note).observe(track, { attributes: true, attributeFilter: ['aria-valuenow'] })
  }
  watch()
}

/** The light's line as a share of the path: where the ring sits on the path's line. */
function shareOf(mark) {
  const [x1, y1, x2, y2] = mark.path
  const [x, y] = mark.ring
  const dx = x2 - x1
  const dy = y2 - y1
  return ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy)
}

const hasRing = (mark) => mark.shown && mark.ring !== null && mark.path.every(Number.isFinite)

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

/** Panels in rows of `columns`: a caption over each picture, and a title above. */
async function strip(file, title, panels, columns = 4) {
  const meta = await sharp(panels[0].image).metadata()
  const height = Math.round((STRIP_WIDTH * meta.height) / meta.width)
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

/** Images one above the other at one width, each under a title. */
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
  const query = () => page.evaluate(() => Object.fromEntries(new URLSearchParams(window.location.search)))
  const track = page.locator('.tool-timeline-track')
  /** The play button's name: "Play" or "Pause". */
  const playName = () => page.locator('.tool-timeline-play').getAttribute('aria-label')
  /** The playhead's time to a tenth of a second, and the time beside the track. */
  const timeNow = async () => Number(await track.getAttribute('aria-valuenow'))
  const timeText = () => page.locator('.tool-timeline-time').textContent()
  /** The path the preview draws now, the ring on it, and whether it shows. */
  const pathNow = () =>
    page.evaluate(() => {
      const svg = document.querySelector('.tool-frame svg')
      const line = svg.querySelectorAll('line')[1]
      const ring = svg.querySelectorAll('circle.tool-path-end')[1]
      const at = (element, name) => Number.parseFloat(element?.getAttribute(name) ?? 'NaN') / 100
      return {
        shown: getComputedStyle(svg).display !== 'none',
        path: ['x1', 'y1', 'x2', 'y2'].map((name) => at(line, name)),
        ring: ring ? [at(ring, 'cx'), at(ring, 'cy')] : null,
      }
    })
  const waitFor = async (test, what, timeout = 15_000) => {
    const end = Date.now() + timeout
    while (!(await test())) {
      if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`)
      await sleep(40)
    }
  }
  const waitForPlayName = (name, timeout) => waitFor(async () => (await playName()) === name, `the play button to read ${name}`, timeout)
  const pressPlay = () => page.getByRole('button', { name: 'Play', exact: true }).click()
  const pressPause = () => page.getByRole('button', { name: 'Pause', exact: true }).click()
  /** Puts the playhead at whole seconds from the keyboard: Home, then Shift+Right once a second. Waits for the link, which follows 200 ms after a change. */
  const putPlayhead = async (seconds) => {
    await track.focus()
    await page.keyboard.press('Home')
    for (let s = 0; s < seconds; s++) await page.keyboard.press('Shift+ArrowRight')
    await sleep(400)
  }
  const resetRecord = () =>
    page.evaluate(() => {
      window.__motion.draws = []
      window.__motion.marks = []
    })

  /** Play from the end without screenshots, for its timing. */
  const timePlay = async () => {
    await resetRecord()
    const clicked = await now()
    await pressPlay()
    await waitForPlayName('Pause', 3000)
    await waitForPlayName('Play', 20_000)
    await sleep(600)
    const { draws, marks } = await page.evaluate(() => window.__motion)
    const ringed = marks.filter(hasRing)
    const first = ringed[0]
    const moving = ringed.find((m) => Math.abs(shareOf(m) - shareOf(first)) > 1e-6)
    const ended = marks.find((m) => !m.shown && m.t > moving.t)
    const full = ringed.find((m) => m.t > moving.t && shareOf(m) >= 0.9999)
    // Counted over the growth: in the hold the picture stands still, and the preview draws its settled frame once.
    const during = draws.filter((d) => d.t >= moving.t && d.t <= full.t)
    const shareAtTime = (seconds) => {
      const before = ringed.filter((m) => m.t <= moving.t + seconds * 1000).at(-1)
      return before ? round(shareOf(before), 3) : null
    }
    return {
      wait: round((moving.t - clicked) / 1000, 2),
      run: round((ended.t - moving.t) / 1000, 2),
      growth: round((full.t - moving.t) / 1000, 2),
      previewFps: round(during.length / ((full.t - moving.t) / 1000), 1),
      smallerFrames: during.filter((d) => d.scale < 1).length,
      frames: during.length,
      start: round(shareOf(first), 3),
      endTime: await timeText(),
      pathAfter: (await pathNow()).shown,
      at: Object.fromEntries([0.5, 1, 1.3, 2, 3, 3.5, 4.5].map((s) => [`${s}s`, shareAtTime(s)])),
    }
  }

  /** The preview with the timeline, the playhead put at each of POSITIONS from the keyboard. */
  const shootPositions = async (name) => {
    const panels = []
    const shares = []
    for (const seconds of POSITIONS) {
      await track.focus()
      if (seconds === 0) await page.keyboard.press('Home')
      else if (seconds === TIMELINE_SECONDS) await page.keyboard.press('End')
      else await page.keyboard.press('Shift+ArrowRight')
      await sleep(200)
      await settle()
      const mark = await pathNow()
      const share = mark.shown && mark.ring ? shareOf(mark) : null
      shares.push(share === null ? null : round(share, 3))
      const image = await page.locator('.tool-stage-column').screenshot({ type: 'jpeg', quality: 90, scale: 'css' })
      panels.push({ image, caption: `${await timeText()}: ${share === null ? 'at the end, the picture as drawn, no path' : `the light's line at ${share.toFixed(2)} of the path`}` })
    }
    const file = path.join(outDir, `4-frames-${name}.jpg`)
    await strip(file, [`${name}: the preview and the timeline, the playhead put at 0 to 5 s from the keyboard (Home, then Shift+Right, then End); the path and its ring show while the playhead is before the end`], panels, 3)
    return { file, shares }
  }

  /** Drags the playhead from 30% to 36% of the track, takes the page while the button is still down, then lets go. */
  const shootScrub = async (shot) => {
    await resetRecord()
    const box = await track.boundingBox()
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + box.width * 0.3, y)
    await sleep(800)
    const pressed = await now()
    await page.mouse.down()
    for (let i = 1; i <= 12; i++) {
      await page.mouse.move(box.x + box.width * (0.3 + i * 0.005), y)
      await sleep(16)
    }
    const beforeShot = await now()
    await page.screenshot({ path: path.join(outDir, shot), scale: 'css' })
    const held = await pathNow()
    const released = await now()
    await page.mouse.up()
    await sleep(200)
    await settle()
    const settledFrame = await page.evaluate(() => {
      const canvas = document.querySelector('.tool-frame canvas')
      return { scale: Number(canvas.dataset.scale), supersample: Number(canvas.dataset.supersample) }
    })
    const { draws } = await page.evaluate(() => window.__motion)
    const scrubbing = draws.filter((d) => d.t >= pressed && d.t <= beforeShot)
    return {
      frames: scrubbing.length,
      fast: scrubbing.filter((d) => d.supersample === 1).length,
      smaller: scrubbing.filter((d) => d.scale < 1).length,
      settledAfter: draws.some((d) => d.t > released && d.supersample === 2),
      settledFrame,
      held,
      time: await timeText(),
    }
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
    if (index === 0) {
      await page.screenshot({ path: path.join(outDir, '1-timeline-idle.png'), scale: 'css' })
      check('Idle at the end: the time reads 5.0 s / 5.0 s and no path shows', (await timeText()) === '5.0 s / 5.0 s' && !(await pathNow()).shown, await timeText())
    }
    const timing = await timePlay()
    check(`${c.name}: Play from the end runs the playhead for about 5 s`, timing.run > 4.8 && timing.run < 5.6, `${timing.run} s`)
    check(`${c.name}: the light's line grows along the path for about 4 s`, timing.growth > 3.8 && timing.growth < 4.6, `${timing.growth} s`)
    check(`${c.name}: the line starts at 5% of the path`, Math.abs(timing.start - 0.05) < 0.003, String(timing.start))
    check(`${c.name}: at the end the path hides and the time reads 5.0 s`, !timing.pathAfter && timing.endTime === '5.0 s / 5.0 s', timing.endTime)
    check(`${c.name}: the link keeps its line`, (await query()).from === new URLSearchParams(c.query).get('from'))
    console.log(`${c.name}: pre-pass ${timing.wait} s, playhead ${timing.run} s, growth ${timing.growth} s, ${timing.previewFps} preview frames a second (${timing.smallerFrames} of ${timing.frames} smaller), line at ${JSON.stringify(timing.at)}`)
    const entry = { name: c.name, query: c.query, timing }
    if (index === 0) {
      entry.scrub = await shootScrub('2-scrubbing-with-path.png')
      check(
        'Dragging the playhead shows that moment with the path drawn, in fast frames, and the release settles to full quality',
        entry.scrub.held.shown && entry.scrub.held.ring && entry.scrub.frames > 0 && entry.scrub.fast === entry.scrub.frames && entry.scrub.settledAfter && entry.scrub.settledFrame.supersample === 2 && entry.scrub.settledFrame.scale === 1,
        `${entry.scrub.fast} of ${entry.scrub.frames} frames fast (${entry.scrub.smaller} smaller) while dragging, then a ${entry.scrub.settledFrame.supersample}x frame; ${entry.scrub.time}`,
      )
      await open(c.query)
      await pressPlay()
      await waitFor(async () => (await timeNow()) >= 1.5, 'the playhead to pass 1.5 s')
      await page.screenshot({ path: path.join(outDir, '3-playing.png'), scale: 'css' })
      await pressPause()
    }
    await open(c.query)
    entry.positions = await shootPositions(c.name)
    const [atStart, ...rest] = entry.positions.shares
    check(
      `${c.name}: the playhead at 0 to 5 s gives the line at 5% of the path, longer at each second, the whole path at 4 s, and the picture as drawn at 5 s`,
      Math.abs(atStart - 0.05) < 0.003 && rest.slice(0, 4).every((s, i) => s > (i ? rest[i - 1] : atStart)) && Math.abs(rest[3] - 1) < 1e-3 && rest[4] === null,
      entry.positions.shares.join(', '),
    )
    if (exporting) {
      await open(c.query)
      const video = await exportVideo(c.name, index === 0 ? 'exporting.png' : null)
      console.log(`${c.name}: exported ${video.name} in ${video.seconds} s, ${(video.bytes / 1e6).toFixed(2)} MB, ${video.mp4.frames} frames, ${video.mp4.seconds} s, decoded ${video.decoded.frames}`)
      check(`${c.name}: the MP4 has 150 frames and lasts 5 s, as long as the timeline`, video.mp4.frames === 150 && Math.abs(video.mp4.seconds - TIMELINE_SECONDS) < 0.01, `${video.mp4.frames} frames, ${video.mp4.seconds} s`)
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
        check("The video's held last frame matches the image Export", entry.lastFrameVsImage.meanCodeValues < 2 && p99 <= 4, `${entry.lastFrameVsImage.meanCodeValues} code values apart on average, 99th percentile ${p99}`)
      }
    }
    if (clipsDir && fs.existsSync(path.join(clipsDir, `${c.clip}-strip.jpg`))) {
      const parts = [
        { title: `The timeline in the tool: ${c.name}, ${c.query}`, file: entry.positions.file },
        ...(entry.video ? [{ title: `Export video from the tool, decoded`, file: entry.video.strip }] : []),
        { title: `The clip of scripts/light/motion.mjs (${c.clip})`, file: path.join(clipsDir, `${c.clip}-strip.jpg`) },
      ]
      entry.compare = path.join(outDir, `compare-${c.name}.jpg`)
      await stack(entry.compare, parts)
    }
    report.cases.push(entry)
  }

  // The timeline's rules, in Sunrise with no line to start with.
  const base = 'mood=sunset&pack=bold&seed=1&format=16x9'
  await open(base)
  check('There is no Play row under Shuffle', (await page.locator('.tool-panel button').filter({ hasText: /^(Play|Stop)$/ }).count()) === 0)

  await putPlayhead(0)
  const kept = await query()
  const drawnPath = await pathNow()
  const keptLine = kept.from && kept.to ? [...kept.from.split(','), ...kept.to.split(',')].map(Number) : null
  check(
    "Without a line, the timeline keeps the mood's default line as the line and draws it as the path",
    keptLine && drawnPath.shown && drawnPath.path.every((v, i) => Math.abs(v - keptLine[i]) < 1e-6),
    `${kept.from} to ${kept.to}`,
  )
  check("Home puts the playhead at 0 s, where the light's line is 5% of the path", (await timeText()) === '0.0 s / 5.0 s' && Math.abs(shareOf(drawnPath) - 0.05) < 0.003, `${await timeText()}, ${round(shareOf(drawnPath), 3)}`)
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('ArrowRight')
  await sleep(150)
  const afterKeys = await timeText()
  await page.keyboard.press('End')
  await sleep(250)
  check('Shift+Right steps 1 s, Right 0.1 s, and End goes to the end, where the path hides', afterKeys === '1.1 s / 5.0 s' && (await timeText()) === '5.0 s / 5.0 s' && !(await pathNow()).shown, afterKeys)

  await pressPlay()
  await sleep(250)
  const early = await timeNow()
  await waitFor(async () => (await timeNow()) >= 1.5, 'the playhead to pass 1.5 s')
  await pressPause()
  const paused = await timeNow()
  await sleep(800)
  const stillPaused = await timeNow()
  check('Play at the end starts from 0 s', early < 0.5, `${early} s a quarter second after Play`)
  check('Pause keeps the time and the path', stillPaused === paused && (await pathNow()).shown && (await playName()) === 'Play', `${paused} s, then ${stillPaused} s`)
  await pressPlay()
  await sleep(700)
  const resumed = await timeNow()
  await pressPause()
  check('Play after Pause goes on from the paused time', resumed > paused + 0.3 && resumed < paused + 1.3, `${paused} s, then ${resumed} s`)
  await track.focus()
  await page.keyboard.press('Space')
  await sleep(300)
  const spacePlays = (await playName()) === 'Pause'
  await page.keyboard.press('Space')
  await sleep(100)
  check('Space on the track plays and pauses', spacePlays && (await playName()) === 'Play')

  await putPlayhead(2)
  const frame = await page.locator('.tool-frame').boundingBox()
  await page.mouse.move(frame.x + frame.width * 0.3, frame.y + frame.height * 0.8)
  await page.mouse.down()
  await page.mouse.move(frame.x + frame.width * 0.5, frame.y + frame.height * 0.5, { steps: 8 })
  const whileDragging = await timeText()
  await page.mouse.move(frame.x + frame.width * 0.7, frame.y + frame.height * 0.2, { steps: 8 })
  await page.mouse.up()
  await sleep(800)
  const dragged = await query()
  check(
    'A new drag on the preview puts the playhead at the end, and the drawn line is the new path',
    whileDragging === '5.0 s / 5.0 s' && (await timeText()) === '5.0 s / 5.0 s' && !(await pathNow()).shown && dragged.from === '0.3,0.8' && dragged.to === '0.7,0.2',
    `${whileDragging}; ${dragged.from} to ${dragged.to}`,
  )
  await putPlayhead(1)
  const newPath = await pathNow()
  check('The timeline then draws the new line as the path', newPath.shown && [0.3, 0.8, 0.7, 0.2].every((v, i) => Math.abs(newPath.path[i] - v) < 1e-6), newPath.path.join(', '))

  await putPlayhead(2)
  const seedBefore = (await query()).seed
  await page.getByRole('button', { name: 'Shuffle', exact: true }).click()
  await sleep(600)
  const shuffled = await query()
  check(
    'Shuffle puts the playhead at the end and keeps the path',
    (await timeText()) === '5.0 s / 5.0 s' && shuffled.seed !== seedBefore && shuffled.from === '0.3,0.8' && shuffled.to === '0.7,0.2',
    `seed ${seedBefore} to ${shuffled.seed}; ${shuffled.from} to ${shuffled.to}`,
  )

  await putPlayhead(2)
  await page.getByRole('radio', { name: 'Elemental', exact: true }).click()
  await sleep(600)
  const packed = await query()
  check(
    'A new pack puts the playhead at the end and keeps the path',
    (await timeText()) === '5.0 s / 5.0 s' && packed.pack === 'elemental' && packed.from === '0.3,0.8' && packed.to === '0.7,0.2',
    `${packed.pack}; ${packed.from} to ${packed.to}`,
  )

  await putPlayhead(2)
  await page.keyboard.press('ControlOrMeta+z')
  await sleep(600)
  check('A step back through the history (Cmd+Z) puts the playhead at the end', (await timeText()) === '5.0 s / 5.0 s' && (await query()).pack === 'bold', `${await timeText()}, ${(await query()).pack}`)

  await putPlayhead(2)
  await page.getByRole('radio', { name: 'Contour', exact: true }).click()
  await sleep(600)
  const moved = await query()
  check(
    "A new mood puts the playhead at the end; a mood change still clears a dragged line, as before, so the path is the new mood's default line",
    (await timeText()) === '5.0 s / 5.0 s' && moved.mood === 'contour' && !moved.from,
    `${moved.mood}; line ${moved.from ? `${moved.from} to ${moved.to}` : 'cleared'}`,
  )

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
    `- Play from the end: the pre-pass took ${c.timing.wait} s, the playhead ran for ${c.timing.run} s and the light's line grew for ${c.timing.growth} s, at ${c.timing.previewFps} preview frames a second while it grew (${c.timing.smallerFrames} of ${c.timing.frames} drawn smaller while moving). The line's length as a share of the path: ${Object.entries(c.timing.at)
      .map(([s, v]) => `${v} at ${s}`)
      .join(', ')}.`,
    `- The playhead at ${POSITIONS.map((s) => `${s} s`).join(', ')}: the line at ${c.positions.shares.map((s) => (s === null ? 'the end, no path' : s)).join(', ')}. Strip: \`${path.basename(c.positions.file)}\`.`,
    ...(c.scrub
      ? [`- Dragging the playhead: ${c.scrub.fast} of ${c.scrub.frames} preview frames fast (1x), ${c.scrub.smaller} of them smaller; after the release a ${c.scrub.settledFrame.supersample}x frame at full size. Screenshot: \`2-scrubbing-with-path.png\`.`]
      : []),
    ...(c.video
      ? [
          `- Export video: \`${c.video.name}\`, ${c.video.seconds} s, ${(c.video.bytes / 1e6).toFixed(2)} MB; ${c.video.mp4.width} x ${c.video.mp4.height}, ${c.video.mp4.frames} frames, ${c.video.mp4.seconds} s, ${c.video.mp4.codec}, key frames ${c.video.mp4.keys.join(', ')}; Chrome decoded ${c.video.decoded.frames} frames. Strip: \`${path.basename(c.video.strip)}\`.`,
        ]
      : []),
    ...(c.lastFrameVsImage
      ? [`- The video's held last frame against the image Export of the same state at 1920 x 1080: ${c.lastFrameVsImage.meanCodeValues} code values apart on average, 99th percentile ${c.lastFrameVsImage.p99CodeValues}.`]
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
