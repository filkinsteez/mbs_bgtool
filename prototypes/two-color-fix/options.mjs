// Side-by-side pictures of the no-white styles (src/light/color/stageNoWhite.ts) on two-color mixes: today and each
// style in a row, one sheet per mix and mood, with a line of measures under each picture.
//   node prototypes/two-color-fix/options.mjs [--rows key,key] [--styles 0,1,2,3] [--long 640] [--name round1]
//     [--seeds 1] [--labels today,a,b,c] [--owner <dir>]
// --owner writes the owner's sheets instead: plain titles and captions (OWNER_LABEL), no measures, one file per row
// named options-<row>.jpg in <dir>.
import fs from 'node:fs'
import path from 'node:path'
import { LIN, oklab } from '../../scripts/light/lib/banding.mjs'
import { OUT, renderFrames, savePng } from './lib/render.mjs'
import { sheet } from './lib/sheet.mjs'

export const ROWS = [
  { key: 'blue-and-dark-blue-sunrise', pack: 'primary', mix: { 'Meta Blue': 0.5, 'Near-black': 0.5 }, mood: 'sunset', title: 'Primary: Meta Blue and Near-black, Sunrise' },
  { key: 'blue-and-dark-blue-contour', pack: 'primary', mix: { 'Meta Blue': 0.5, 'Near-black': 0.5 }, mood: 'contour', title: 'Primary: Meta Blue and Near-black, Contour' },
  { key: 'blue-and-dark-blue-rush', pack: 'primary', mix: { 'Meta Blue': 0.5, 'Near-black': 0.5 }, mood: 'rush', title: 'Primary: Meta Blue and Near-black, Rush' },
  { key: 'blue-and-plum-sunrise', pack: 'elemental', mix: { 'Meta Blue': 0.5, Plum: 0.5 }, mood: 'sunset', title: 'Elemental: Meta Blue and Plum, Sunrise' },
  { key: 'blue-and-plum-contour', pack: 'elemental', mix: { 'Meta Blue': 0.5, Plum: 0.5 }, mood: 'contour', title: 'Elemental: Meta Blue and Plum, Contour' },
  { key: 'blue-and-plum-rush', pack: 'elemental', mix: { 'Meta Blue': 0.5, Plum: 0.5 }, mood: 'rush', title: 'Elemental: Meta Blue and Plum, Rush' },
  { key: 'slate-and-near-black-sunrise', pack: 'atmospheric', mix: { Slate: 0.5, 'Near-black': 0.5 }, mood: 'sunset', title: 'Atmospheric: Slate and Near-black, Sunrise' },
  { key: 'forest-lime-off-sunrise', pack: 'elemental', mix: { 'Meta Blue': 0.7, Tan: 0.1, Forest: 0.1, Plum: 0.1 }, mood: 'sunset', title: 'Elemental with Lime off, Sunrise' },
  { key: 'rush-white-off', pack: 'primary', mix: { 'Meta Blue': 0.65, 'Near-black': 0.35 }, mood: 'rush', title: 'Primary with White off, Rush' },
]

const STYLE_LABEL = { 0: 'today', 1: 'less light', 2: 'each color its own light, wide blend', 3: 'less light, wide blend', 4: 'dark colors a little darker, wide blend' }
/** The owner's captions, by style; {dark} is the row's dark color. */
const OWNER_LABEL = {
  0: 'Today',
  1: 'Option 1: light blue instead of white',
  3: 'Option 2: as 1, with a longer blend between the colors',
  4: 'Option 3: as 2, with {dark} kept a little darker',
}
const OWNER_TITLE = {
  'blue-and-dark-blue-sunrise': 'Primary: Meta Blue and Near-black at 50% each, White off. Sunrise, seed 1',
  'blue-and-dark-blue-contour': 'Primary: Meta Blue and Near-black at 50% each, White off. Contour, seed 1',
  'blue-and-dark-blue-rush': 'Primary: Meta Blue and Near-black at 50% each, White off. Rush, seed 1',
  'blue-and-plum-sunrise': 'Elemental: Meta Blue and Plum at 50% each, the other colors off. Sunrise, seed 1',
  'forest-lime-off-sunrise': 'Elemental with Lime off (Meta Blue 70%, Tan, Forest and Plum 10% each). Sunrise, seed 1',
}
const OWNER_DARK = { 'blue-and-plum-sunrise': 'Plum', 'forest-lime-off-sunrise': 'Forest' }

const arg = (name, fallback = null) => {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : fallback
}
const list = (name, fallback) => (arg(name) ? arg(name).split(',') : fallback)
const rows = arg('rows') ? ROWS.filter((r) => arg('rows').split(',').includes(r.key)) : ROWS.slice(0, 4)
const styles = list('styles', ['0', '1', '2', '3']).map(Number)
const labels = list('labels', styles.map((s) => STYLE_LABEL[s] ?? `style ${s}`))
const seeds = list('seeds', ['1']).map(Number)
const long = Number(arg('long', 640))
const name = arg('name', 'round')
const dir = path.join(OUT, name)

/** Measures of a frame: the 99th percentile Oklab L, the share of near-white pixels, and the brightest 5%'s chroma. */
function measure({ rgb, width, height }) {
  const n = width * height
  const Ls = new Float32Array(n)
  const Cs = new Float32Array(n)
  let white = 0
  for (let i = 0; i < n; i++) {
    const [L, a, b] = oklab([LIN[rgb[3 * i]], LIN[rgb[3 * i + 1]], LIN[rgb[3 * i + 2]]])
    Ls[i] = L
    Cs[i] = Math.hypot(a, b)
    if (L >= 0.85 && Cs[i] < 0.05) white++
  }
  const order = Array.from(Ls.keys()).sort((p, q) => Ls[p] - Ls[q])
  const top = order.slice(Math.floor(n * 0.95))
  return { p99: Ls[order[Math.floor(n * 0.99)]], white: white / n, topChroma: top.reduce((s, i) => s + Cs[i], 0) / top.length }
}

const frames = []
for (const r of rows) for (const seed of seeds) for (const style of styles) frames.push({ id: `${r.key}-s${seed}-v${style}`, mood: r.mood, pack: r.pack, seed, format: '16x9', mix: r.mix, style })
console.log(`rendering ${frames.length} frames`)
const rendered = await renderFrames(frames, { long, log: true })
const stats = {}
for (const f of frames) {
  const r = rendered.get(f.id)
  if (r.error) {
    console.log(`${f.id}: ${r.error}`)
    continue
  }
  await savePng(r, path.join(dir, 'frames', `${f.id}.png`))
  stats[f.id] = measure(r)
}
fs.writeFileSync(path.join(dir, 'stats.json'), JSON.stringify(stats, null, 1))
const owner = arg('owner')
if (owner)
  for (const r of rows) {
    const seed = seeds[0]
    const cells = styles.map((style) => ({ image: rendered.get(`${r.key}-s${seed}-v${style}`), caption: [(OWNER_LABEL[style] ?? `style ${style}`).replace('{dark}', OWNER_DARK[r.key] ?? 'Near-black')] }))
    const file = path.join(owner, `options-${r.key}.jpg`)
    await sheet(file, [{ label: [], cells }], { title: OWNER_TITLE[r.key] ?? r.title, cell: Number(arg('cell', 640)), labelWidth: 12, text: 20 })
    console.log(`wrote ${file}`)
  }
else for (const r of rows)
  for (const seed of seeds) {
    const cells = styles.map((style, k) => {
      const id = `${r.key}-s${seed}-v${style}`
      const s = stats[id]
      return { image: rendered.get(id), caption: [labels[k], s ? `top L ${s.p99.toFixed(2)} · white ${(100 * s.white).toFixed(1)}% · bright chroma ${s.topChroma.toFixed(3)}` : ''] }
    })
    const file = path.join(dir, `${r.key}-s${seed}.jpg`)
    await sheet(file, [{ label: [], cells }], { title: `${r.title}, seed ${seed}`, cell: Number(arg('cell', 420)), labelWidth: 12 })
    console.log(`wrote ${file}`)
  }
