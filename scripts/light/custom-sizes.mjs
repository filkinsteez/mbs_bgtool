// Custom sizes: draws each mood as the tool draws and exports it (color stage on, default mix, default view) at exact
// custom sizes, with the aspect the export has (`frameAspect` of the size, given as `RenderOptions.aspect`), to see how
// the moods hold up at the Format list's Custom size and past its ratio limit.
//
//   node scripts/light/custom-sizes.mjs [--set audit | ratios | filters] [--sizes 1200x628,...] [--out <dir>] [--keep-frames]
//
// --sizes draws the audit's moods, packs and seeds at the sizes given instead. --set picks the frames:
//   audit (the default): Sunrise, Contour and Rush at seeds 1 and 2 in Bold and Atmospheric at the sizes at the limits
//     (3840x960, 960x3840, 256x64, 64x256, 64x64), at 1200x628, and at 5 to 1 (3840x768, 768x3840), past the limit;
//   ratios: every mood at seed 1 in Bold from 2:1 to 60:1, wide and tall, and at the smallest sizes, to find the
//     longest ratio that still draws well;
//   filters: every mood at seed 1 in Bold with Pixel at Density 0.5 and 1 and with Grain at 0.5, at 3840x960,
//     960x3840 and 256x64.
// Output: one sheet per size (`<size>.jpg`) and summary.md with each frame's render time; --keep-frames also keeps each
// render as a JPEG at its full size.
import fs from 'node:fs'
import path from 'node:path'
import sharp from 'sharp'
import { ROOT, startHarness } from './lib/harness.mjs'

const SUPERSAMPLE = 2
const MOODS = ['sunset', 'contour', 'rush']
const MOOD_NAME = { sunset: 'Sunrise', contour: 'Contour', rush: 'Rush' }
const PACK_NAME = { primary: 'Primary', bold: 'Bold', elemental: 'Elemental', atmospheric: 'Atmospheric' }
const NO_FILTER = { filter: 'none', strength: 0.5 }

const size = (width, height) => ({ width, height, name: `${width}x${height}` })

const AUDIT_SIZES = [size(3840, 960), size(960, 3840), size(256, 64), size(64, 256), size(64, 64), size(1200, 628), size(3840, 768), size(768, 3840)]

/** Every mood at seeds 1 and 2 in Bold and Atmospheric at each size. */
function auditFrames(sizes = AUDIT_SIZES) {
  const frames = []
  for (const frame of sizes) {
    for (const mood of MOODS) for (const pack of ['bold', 'atmospheric']) for (const seed of [1, 2]) frames.push({ ...frame, mood, pack, seed, filter: NO_FILTER })
  }
  return frames
}

function ratioFrames() {
  const frames = []
  const sides = [1920, 960, 768, 640, 480, 384, 256, 128, 64]
  for (const short of sides) {
    for (const frame of [size(3840, short), size(short, 3840)]) for (const mood of MOODS) frames.push({ ...frame, mood, pack: 'bold', seed: 1, filter: NO_FILTER })
  }
  for (const frame of [size(64, 64), size(256, 64), size(64, 256)]) for (const mood of MOODS) frames.push({ ...frame, mood, pack: 'bold', seed: 1, filter: NO_FILTER })
  return frames
}

function filterFrames() {
  const frames = []
  const filters = [
    { filter: 'pixel', strength: 0.5 },
    { filter: 'pixel', strength: 1 },
    { filter: 'grain', strength: 0.5 },
  ]
  for (const frame of [size(3840, 960), size(960, 3840), size(256, 64)]) {
    for (const mood of MOODS) for (const filter of filters) frames.push({ ...frame, mood, pack: 'bold', seed: 1, filter })
  }
  return frames
}

const FRAME_SETS = { audit: auditFrames, ratios: ratioFrames, filters: filterFrames }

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

const ratioOf = ({ width, height }) => Math.max(width, height) / Math.min(width, height)
const ratioText = (frame) => {
  const ratio = ratioOf(frame)
  const shown = Number.isInteger(ratio) ? String(ratio) : ratio.toFixed(2)
  return frame.width >= frame.height ? `${shown}:1` : `1:${shown}`
}

const filterName = ({ filter, strength }) => (filter === 'none' ? '' : ` ${filter === 'pixel' ? 'Pixel' : 'Grain'} ${strength}`)
const frameName = (f) => `${MOOD_NAME[f.mood]} ${PACK_NAME[f.pack]} s${f.seed}${filterName(f.filter)}`
const frameId = (f) => `${f.name}-${f.mood}-${f.pack}-s${f.seed}${f.filter.filter === 'none' ? '' : `-${f.filter.filter}${f.filter.strength * 100}`}`

async function renderFrames(frames) {
  const harness = await startHarness()
  const out = new Map()
  let ratioMax = Infinity
  try {
    const tool = await harness.ssr('/src/tool/controls.ts')
    const filters = await harness.ssr('/src/tool/filterControl.ts')
    const state = await harness.ssr('/src/tool/state.ts')
    const { frameAspect } = await harness.ssr('/src/light/engine/frame.ts')
    ;({ RATIO_MAX: ratioMax } = await harness.ssr('/src/tool/customSize.ts'))
    const { getPack } = await harness.ssr('/src/light/color/packs.ts')
    const stage = await harness.ssr('/src/light/color/stage.ts')
    const mixes = await harness.ssr('/src/light/color/mix.ts')
    const design = getPack(stage.COLOR_DESIGN_PACK)
    for (const f of frames) {
      const id = frameId(f)
      try {
        const look = state.MOOD_LOOKS[f.mood]
        const aspect = frameAspect(f.width, f.height)
        const pack = getPack(f.pack)
        const controls = tool.toolControls(look, design, f.seed, aspect)
        const built = stage.withColorMix(tool.buildScene(look, design, f.seed, controls, aspect), pack, mixes.defaultMix(pack))
        const scene = filters.withFilter(built, { ...f.filter, asymmetrical: true })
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
  return { renders: out, ratioMax }
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)
const txt = (x, y, s, fontSize = 12, fill = '#ccc', weight = 'normal') =>
  `<text x="${x}" y="${y}" font-family="Helvetica" font-size="${fontSize}" font-weight="${weight}" fill="${fill}">${esc(s)}</text>`

const SHEET_WIDTH = 1240
const PAD = 10
const GAP = 8
const LABEL_HEIGHT = 34

/**
 * The box a frame is drawn in on the sheet, the width of its cell (at least the width of its label) and how many cells
 * go in a row: wide frames fill the row, tall ones stand side by side, as many as fit.
 */
function layout({ width, height }) {
  const ratio = width / height
  const row = SHEET_WIDTH - 2 * PAD
  const fitting = (cell) => Math.max(1, Math.floor((row + GAP) / (cell + GAP)))
  if (ratio >= 3) return { w: row, h: Math.round(row / ratio), cell: row, columns: 1 }
  if (ratio >= 1) {
    const w = Math.floor((row - 2 * GAP) / 3)
    return { w, h: Math.round(w / ratio), cell: w, columns: 3 }
  }
  const h = ratio <= 1 / 3 ? 640 : 360
  const w = Math.max(4, Math.round(h * ratio))
  const cell = Math.max(w, 110)
  return { w, h, cell, columns: fitting(cell) }
}

async function composeSheet(title, frames, renders, file) {
  const parts = []
  let top = PAD
  parts.push({ input: svg(SHEET_WIDTH, 24, txt(PAD, 18, title, 16, '#fff', 'bold')), left: 0, top })
  top += 30
  const { w, h, cell: cellWidth, columns } = layout(frames[0])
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
  const sizesArg = typeof args.sizes === 'string' ? args.sizes.split(',').map((text) => /^(\d+)x(\d+)$/.exec(text.trim())) : null
  if (sizesArg?.some((match) => !match)) throw new Error(`--sizes takes sizes like 1200x628,2160x3840, got ${args.sizes}`)
  const setName = sizesArg ? 'sizes' : typeof args.set === 'string' ? args.set : 'audit'
  if (!sizesArg && !FRAME_SETS[setName]) throw new Error(`unknown --set ${setName}; use ${Object.keys(FRAME_SETS).join(', ')}`)
  const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '')
  const out = path.resolve(typeof args.out === 'string' ? args.out : path.join(ROOT, 'artifacts', 'custom-sizes', `${setName}-${stamp}`))
  fs.mkdirSync(out, { recursive: true })
  const frames = sizesArg ? auditFrames(sizesArg.map((match) => size(Number(match[1]), Number(match[2])))) : FRAME_SETS[setName]()
  const started = Date.now()
  const { renders, ratioMax } = await renderFrames(frames)
  const sizes = [...new Set(frames.map((f) => f.name))]
  const limitText = (frame) => (ratioOf(frame) > ratioMax ? `, past the ${ratioMax}:1 limit` : '')
  for (const name of sizes) {
    const group = frames.filter((f) => f.name === name)
    await composeSheet(`${name} (${ratioText(group[0])}${limitText(group[0])}), default mix and default view, as the tool draws and exports it`, group, renders, path.join(out, `${name}.jpg`))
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
    `${new Date().toISOString()}. ${frames.length} frames at their exact export size with the aspect the export has, supersample ${SUPERSAMPLE}, color stage on, default mix and default view, in ${seconds} s. Sheets: ${sizes.map((name) => `\`${name}.jpg\``).join(', ')}.`,
    '',
    '| Size | Ratio | Frame | Render |',
    '| --- | --- | --- | --- |',
    ...frames.map((f) => {
      const r = renders.get(frameId(f))
      return `| ${f.name} | ${ratioText(f)}${limitText(f)} | ${frameName(f)} | ${r.error ? `did not render: ${r.error}` : `${Math.round(r.ms)} ms`} |`
    }),
    '',
  ]
  fs.writeFileSync(path.join(out, 'summary.md'), summary.join('\n'))
  console.log(`${frames.length} frames in ${seconds} s; sheets and summary in ${path.relative(process.cwd(), out) || '.'}`)
}

await main()
