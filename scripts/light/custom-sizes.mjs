// Custom sizes: draws each mood as the tool draws it (color stage on, default mix, default view) at exact export sizes,
// with the frame's own aspect as the tool gives it (`RenderOptions.aspect`), to see how the moods hold up at the
// Format list's Custom sizes.
//
//   node scripts/light/custom-sizes.mjs [--set audit | ratios] [--out <dir>] [--keep-frames]
//
// --set picks the frames: `audit` (the default) draws Sunrise, Contour and Rush at seeds 1 and 2 in Bold and
// Atmospheric at 3840x480 and 480x3840 (8:1, past the limit), 3840x960 and 960x3840 (4:1, the limit) and 1200x628;
// `ratios` draws every mood at seed 1 in Bold from 2:1 to 60:1, wide and tall, and at the smallest sizes, to find the
// longest ratio that still draws well. Output: one sheet per size (`<size>.jpg`) and summary.md with each frame's
// render time; --keep-frames also keeps each render as a JPEG at its full size.
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { ROOT, startHarness } from './lib/harness.mjs'

const SUPERSAMPLE = 2
const MOODS = ['sunset', 'contour', 'rush']
const MOOD_NAME = { sunset: 'Sunrise', contour: 'Contour', rush: 'Rush' }
const PACK_NAME = { primary: 'Primary', bold: 'Bold', elemental: 'Elemental', atmospheric: 'Atmospheric' }

const size = (width, height) => ({ width, height, name: `${width}x${height}` })

function auditFrames() {
  const frames = []
  for (const frame of [size(3840, 480), size(480, 3840), size(3840, 960), size(960, 3840), size(1200, 628)]) {
    for (const mood of MOODS) for (const pack of ['bold', 'atmospheric']) for (const seed of [1, 2]) frames.push({ ...frame, mood, pack, seed })
  }
  return frames
}

function ratioFrames() {
  const frames = []
  const sides = [1920, 960, 768, 640, 480, 384, 256, 128, 64]
  for (const short of sides) {
    for (const frame of [size(3840, short), size(short, 3840)]) for (const mood of MOODS) frames.push({ ...frame, mood, pack: 'bold', seed: 1 })
  }
  for (const frame of [size(64, 64), size(256, 64), size(64, 256)]) for (const mood of MOODS) frames.push({ ...frame, mood, pack: 'bold', seed: 1 })
  return frames
}

const FRAME_SETS = { audit: auditFrames, ratios: ratioFrames }

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument ${argv[i]}`)
    const key = argv[i].slice(2)
    if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) args[key] = argv[++i]
    else args[key] = true
  }
  return args
}

const ratioText = ({ width, height }) => {
  const ratio = Math.max(width, height) / Math.min(width, height)
  const shown = Number.isInteger(ratio) ? String(ratio) : ratio.toFixed(2)
  return width >= height ? `${shown}:1` : `1:${shown}`
}

const frameName = (f) => `${MOOD_NAME[f.mood]} ${PACK_NAME[f.pack]} s${f.seed}`
const frameId = (f) => `${f.name}-${f.mood}-${f.pack}-s${f.seed}`

async function renderFrames(frames) {
  const harness = await startHarness()
  const out = new Map()
  try {
    const tool = await harness.ssr('/src/tool/controls.ts')
    const filters = await harness.ssr('/src/tool/filterControl.ts')
    const state = await harness.ssr('/src/tool/state.ts')
    const { getPack } = await harness.ssr('/src/light/color/packs.ts')
    const stage = await harness.ssr('/src/light/color/stage.ts')
    const mixes = await harness.ssr('/src/light/color/mix.ts')
    const design = getPack(stage.COLOR_DESIGN_PACK)
    for (const f of frames) {
      const id = frameId(f)
      try {
        const look = state.MOOD_LOOKS[f.mood]
        const aspect = f.width / f.height
        const pack = getPack(f.pack)
        const controls = tool.toolControls(look, design, f.seed, aspect)
        const built = stage.withColorMix(tool.buildScene(look, design, f.seed, controls, aspect), pack, mixes.defaultMix(pack))
        const scene = filters.withFilter(built, { filter: 'none', strength: 0.5 })
        const image = await harness.render({ scene, width: f.width, height: f.height, aspect, supersample: SUPERSAMPLE })
        const rgb = await sharp(image.data, { raw: { width: f.width, height: f.height, channels: 4 } }).removeAlpha().raw().toBuffer()
        out.set(id, { rgb, width: f.width, height: f.height, ms: image.ms })
        console.log(`${id}: ${Math.round(image.ms)} ms`)
      } catch (error) {
        out.set(id, { error: String(error.message ?? error).split('\n')[0] })
        console.log(`${id}: did not render: ${out.get(id).error}`)
      }
    }
  } finally {
    await harness.close()
  }
  return out
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)
const txt = (x, y, s, fontSize = 12, fill = '#ccc', weight = 'normal') =>
  `<text x="${x}" y="${y}" font-family="Helvetica" font-size="${fontSize}" font-weight="${weight}" fill="${fill}">${esc(s)}</text>`

const SHEET_WIDTH = 1240
const PAD = 10
const GAP = 8
const LABEL_HEIGHT = 34

/** The box a frame is drawn in on the sheet and how many go in a row: wide frames fill the row, tall ones stand side by side. */
function layout({ width, height }) {
  const ratio = width / height
  if (ratio >= 3) return { w: SHEET_WIDTH - 2 * PAD, h: Math.round((SHEET_WIDTH - 2 * PAD) / ratio), columns: 1 }
  if (ratio <= 1 / 3) {
    const h = 640
    return { w: Math.max(4, Math.round(h * ratio)), h, columns: 12 }
  }
  const w = Math.floor((SHEET_WIDTH - 2 * PAD - 2 * GAP) / 3)
  return ratio >= 1 ? { w, h: Math.round(w / ratio), columns: 3 } : { w: Math.round(360 * ratio), h: 360, columns: 6 }
}

async function composeSheet(title, frames, renders, file) {
  const parts = []
  let top = PAD
  parts.push({ input: svg(SHEET_WIDTH, 24, txt(PAD, 18, title, 16, '#fff', 'bold')), left: 0, top })
  top += 30
  const { w, h, columns } = layout(frames[0])
  const cellWidth = columns === 1 ? w : Math.max(w, 88)
  for (let i = 0; i < frames.length; i += columns) {
    const row = frames.slice(i, i + columns)
    for (const [k, f] of row.entries()) {
      const left = PAD + k * (cellWidth + GAP)
      const r = renders.get(frameId(f))
      const second = r.error ? 'did not render' : `${Math.round(r.ms)} ms`
      parts.push({ input: svg(cellWidth, LABEL_HEIGHT, txt(0, 13, frameName(f), 11, '#fff', 'bold') + txt(0, 28, second, 10, r.error ? '#f99' : '#aaa')), left, top })
      if (r.error) {
        parts.push({ input: svg(cellWidth, Math.max(h, 40), `<rect width="${cellWidth}" height="${Math.max(h, 40)}" fill="#3a1d1d"/>${txt(6, 18, r.error.slice(0, 60), 10, '#f99')}`), left, top: top + LABEL_HEIGHT })
        continue
      }
      const picture = await sharp(r.rgb, { raw: { width: r.width, height: r.height, channels: 3 } }).resize(w, h, { kernel: 'lanczos3' }).png().toBuffer()
      parts.push({ input: picture, left, top: top + LABEL_HEIGHT })
    }
    top += LABEL_HEIGHT + Math.max(h, 40) + GAP + 4
  }
  await sharp({ create: { width: SHEET_WIDTH, height: top + PAD, channels: 3, background: '#161616' } }).composite(parts).jpeg({ quality: 88 }).toFile(file)
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  const setName = typeof args.set === 'string' ? args.set : 'audit'
  if (!FRAME_SETS[setName]) throw new Error(`unknown --set ${setName}; use ${Object.keys(FRAME_SETS).join(' or ')}`)
  const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '')
  const out = path.resolve(typeof args.out === 'string' ? args.out : path.join(ROOT, 'artifacts', 'custom-sizes', `${setName}-${stamp}`))
  fs.mkdirSync(out, { recursive: true })
  const frames = FRAME_SETS[setName]()
  const started = Date.now()
  const renders = await renderFrames(frames)
  const sizes = [...new Set(frames.map((f) => f.name))]
  for (const name of sizes) {
    const group = frames.filter((f) => f.name === name)
    await composeSheet(`${name} (${ratioText(group[0])}), default mix and default view, as the tool draws and exports it`, group, renders, path.join(out, `${name}.jpg`))
  }
  if (args['keep-frames']) {
    fs.mkdirSync(path.join(out, 'frames'), { recursive: true })
    for (const f of frames) {
      const r = renders.get(frameId(f))
      if (!r.error) await sharp(r.rgb, { raw: { width: r.width, height: r.height, channels: 3 } }).jpeg({ quality: 92 }).toFile(path.join(out, 'frames', `${frameId(f)}.jpg`))
    }
  }
  const seconds = Math.round((Date.now() - started) / 1000)
  const summary = [
    `# Custom sizes: ${setName}`,
    '',
    `${new Date().toISOString()}. ${frames.length} frames at their exact export size with the frame's own aspect, supersample ${SUPERSAMPLE}, color stage on, default mix and default view, in ${seconds} s. Sheets: ${sizes.map((name) => `\`${name}.jpg\``).join(', ')}.`,
    '',
    '| Size | Ratio | Frame | Render |',
    '| --- | --- | --- | --- |',
    ...frames.map((f) => {
      const r = renders.get(frameId(f))
      return `| ${f.name} | ${ratioText(f)} | ${frameName(f)} | ${r.error ? `did not render: ${r.error}` : `${Math.round(r.ms)} ms`} |`
    }),
    '',
  ]
  fs.writeFileSync(path.join(out, 'summary.md'), summary.join('\n'))
  console.log(`${frames.length} frames in ${seconds} s; sheets and summary in ${path.relative(process.cwd(), out) || '.'}`)
}

await main()
