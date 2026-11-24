// Light mode prototype (stakeholders, 2026-11-23; owner, 2026-11-24): draws today's dark look and each light-mode
// version from the same scenes, for Primary and Atmospheric, into labelled sheets.
//
//   node prototypes/light-mode/sheet.mjs [--set overview,main,white,steps,sweep,fade,seams,metal | all] [--src <tree>]
//     [--patch <file>] [--out <dir>] [--long <px>]
//
// By default it draws from a copy of 22fd6f9e (git archive) with patches/light-mode.patch applied, so it runs from a
// branch whose src/ is unchanged; --src draws a tree as it is (one that already has a patch applied). The versions
// are settings of the color stage that the patch adds (ColorMixSettings.ground and .meet; .fade, .fadeCurve and
// .seamSharp set how A fades and how wide B's meetings are, for the comparison sheets):
//   - Dark: today.
//   - A (Chris Cusson): a White or Ice ground under the light; each color fades into it below its own hex's light.
//   - B (Chantal): the color where two colors' areas meet: White or Ice (light), Near-black (dark).
//   - A+B: the light ground and meetings through White or Ice.
//   - Steps: the ground at a share of White's or Ice's lightness, for a slider from dark to light.
// Sheets go to prototypes/light-mode/out/ (gitignored) unless --out.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import sharp from 'sharp'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../..')
const BASE = '22fd6f9e'
const COPY_PATHS = ['src', 'scripts', 'public', 'package.json', 'tsconfig.json']

const MOODS = ['sunset', 'contour', 'rush']
const MOOD_NAME = { sunset: 'Sunrise', contour: 'Contour', rush: 'Rush' }
const MOOD_FILE = { sunset: 'sunrise', contour: 'contour', rush: 'rush' }
const PACKS = ['primary', 'atmospheric']
const PACK_NAME = { primary: 'Primary', atmospheric: 'Atmospheric' }
const GROUND_NAME = { primary: 'White', atmospheric: 'Ice' }
const SEEDS = [1, 2]
const FORMATS = ['16x9', '9x16']

/** Each pack's mixes for the main sheets, by color name; null is the default mix. */
const MIXES = {
  primary: [
    { id: 'default', name: 'default (MB 50, W 25, NB 25)', shares: null },
    { id: 'mb80', name: 'Meta Blue 80 (W 10, NB 10)', shares: { 'Meta Blue': 0.8, White: 0.1, 'Near-black': 0.1 } },
    { id: 'two', name: 'two colors (MB 50, NB 50)', shares: { 'Meta Blue': 0.5, 'Near-black': 0.5 } },
  ],
  atmospheric: [
    { id: 'default', name: 'default (MB 60, others 10)', shares: null },
    { id: 'mb80', name: 'Meta Blue 80 (others 5)', shares: { 'Meta Blue': 0.8, Ice: 0.05, Steel: 0.05, Slate: 0.05, 'Near-black': 0.05 } },
    { id: 'two', name: 'two colors (Steel 50, Slate 50)', shares: { Steel: 0.5, Slate: 0.5 } },
  ],
}

const VERSIONS = [
  { id: 'dark', name: 'Dark (today)', mode: {} },
  { id: 'a', name: 'A: light ground', mode: { ground: 1 } },
  { id: 'b-dark', name: 'B dark: meet via Near-black', mode: { meet: -1 } },
  { id: 'b-light', name: 'B light: meet via White/Ice', mode: { meet: 1 } },
  { id: 'ab', name: 'A+B light', mode: { ground: 1, meet: 1 } },
  { id: 'step1', name: 'Step 1/3 (ground 1/3)', mode: { ground: 1 / 3 } },
  { id: 'step2', name: 'Step 2/3 (ground 2/3)', mode: { ground: 2 / 3 } },
]

function parseArgs(argv) {
  const args = {}
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) throw new Error(`unexpected argument ${argv[i]}`)
    const [key, inline] = argv[i].slice(2).split('=')
    if (inline !== undefined) args[key] = inline
    else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) args[key] = argv[++i]
    else args[key] = true
  }
  return args
}

/** A copy of BASE with the patch applied, and node_modules linked from this tree. */
function patchedCopy(patch) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'light-mode-'))
  execFileSync('sh', ['-c', 'r="$1"; v="$2"; d="$3"; shift 3; git -C "$r" archive "$v" "$@" | tar -x -C "$d"', 'sh', ROOT, BASE, dir, ...COPY_PATHS])
  execFileSync('git', ['apply', '--whitespace=nowarn', patch], { cwd: dir })
  fs.symlinkSync(fs.realpathSync(path.join(ROOT, 'node_modules')), path.join(dir, 'node_modules'))
  return dir
}

const sharesFor = (pack, byName) => pack.colors.map((c) => byName[c.name] ?? 0)

/** Renders frames from `tree`: { id, mood, pack, seed, format, shares (by name, or null), mode, ... }. */
async function renderAll(tree, frames, long) {
  const { startHarness } = await import(pathToFileURL(path.join(tree, 'scripts/light/lib/harness.mjs')).href)
  const harness = await startHarness()
  const out = new Map()
  try {
    const tool = await harness.ssr('/src/tool/controls.ts')
    const filters = await harness.ssr('/src/tool/filterControl.ts')
    const state = await harness.ssr('/src/tool/state.ts')
    const { getPack, HUE_ORDER } = await harness.ssr('/src/light/color/packs.ts')
    out.hueOrder = HUE_ORDER
    const stage = await harness.ssr('/src/light/color/stage.ts')
    const mixes = await harness.ssr('/src/light/color/mix.ts')
    const design = getPack(stage.COLOR_DESIGN_PACK)
    let done = 0
    for (const f of frames) {
      try {
        const aspect = f.format === '9x16' ? 9 / 16 : 16 / 9
        const pack = getPack(f.pack)
        const mix = f.shares ? mixes.mixFromShares(pack, sharesFor(pack, f.shares)) : mixes.defaultMix(pack)
        if (!mix) throw new Error(`not a mix for ${f.pack}: ${JSON.stringify(f.shares)}`)
        const look = state.MOOD_LOOKS[f.mood]
        const controls = tool.toolControls(look, design, f.seed, aspect, undefined)
        const built = stage.withColorMix(tool.buildScene(look, design, f.seed, controls, aspect), pack, mix)
        const scene = filters.withFilter({ ...built, colorMix: { ...built.colorMix, ...f.mode } }, { filter: 'none', strength: 0.5 })
        const [width, height] = aspect > 1 ? [long, Math.round(long / aspect)] : [Math.round(long * aspect), long]
        const image = await harness.render({ scene, width, height, supersample: 2 })
        const rgb = await sharp(image.data, { raw: { width, height, channels: 4 } }).removeAlpha().raw().toBuffer()
        out.set(f.id, { rgb, width, height, mix: mix.shares, pack })
      } catch (error) {
        out.set(f.id, { error: String(error.message ?? error).split('\n')[0] })
      }
      if (++done % 50 === 0) console.log(`  ${done} of ${frames.length}`)
    }
  } finally {
    await harness.close()
  }
  return out
}

// ---------------------------------------------------------------------------
// Sheets

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
const svg = (w, h, body) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${body}</svg>`)
const txt = (x, y, s, size = 12, fill = '#ccc', weight = 'normal') =>
  `<text x="${x}" y="${y}" font-family="Helvetica" font-size="${size}" font-weight="${weight}" fill="${fill}">${esc(s)}</text>`
const [PAD, GAP] = [8, 6]

/**
 * One sheet: a title, column names, then rows of renders with a label at the left. `cell` is the long side of a 16:9
 * cell's width; a 9:16 cell is as tall as `tall`. Each row may carry `notes` (one line of text per cell, under it).
 */
async function composeSheet(file, { title, subtitle, columns, rows, label = 170, cell = 240, tall = 300 }) {
  const size = (r) => (r.width >= r.height ? [cell, Math.round((cell * r.height) / r.width)] : [Math.round((tall * r.width) / r.height), tall])
  const colWidth = Math.max(cell, ...rows.flatMap((row) => row.cells.map((r) => (r && !r.error ? size(r)[0] : 0))))
  const width = PAD + label + columns.length * (colWidth + GAP) + PAD
  const parts = []
  let top = PAD
  parts.push({ input: svg(width, 22, txt(PAD, 17, title, 16, '#fff', 'bold')), left: 0, top })
  top += 24
  if (subtitle) {
    for (const line of [subtitle].flat()) {
      parts.push({ input: svg(width, 16, txt(PAD, 12, line, 11, '#aaa')), left: 0, top })
      top += 16
    }
  }
  top += 4
  parts.push({ input: svg(width, 18, columns.map((c, k) => txt(PAD + label + k * (colWidth + GAP), 13, c, 12, '#ddd', 'bold')).join('')), left: 0, top })
  top += 20
  for (const row of rows) {
    const heights = row.cells.map((r) => (r && !r.error ? size(r)[1] : 40))
    const h = Math.max(...heights)
    const labelLines = [row.label].flat()
    parts.push({ input: svg(label, Math.max(h, 16 * labelLines.length), labelLines.map((l, i) => txt(0, 13 + 15 * i, l, 11, i === 0 ? '#fff' : '#aaa')).join('')), left: PAD, top })
    for (const [k, r] of row.cells.entries()) {
      const left = PAD + label + k * (colWidth + GAP)
      if (!r) continue
      if (r.error) {
        parts.push({ input: svg(colWidth, 40, `<rect width="${colWidth}" height="40" fill="#3a1d1d"/>${txt(6, 16, 'did not render', 11, '#f99')}${txt(6, 32, r.error.slice(0, 40), 9, '#f99')}`), left, top })
        continue
      }
      const [w, hh] = size(r)
      parts.push({ input: await sharp(r.rgb, { raw: { width: r.width, height: r.height, channels: 3 } }).resize(w, hh).png().toBuffer(), left, top })
    }
    top += h + 2
    if (row.notes) {
      const lines = Math.max(...row.notes.map((n) => [n].flat().length))
      parts.push({ input: svg(width, 13 * lines + 2, row.notes.map((n, k) => [n].flat().map((l, i) => txt(PAD + label + k * (colWidth + GAP), 10 + 13 * i, l, 10, '#bbb')).join('')).join('')), left: 0, top })
      top += 13 * lines + 2
    }
    top += GAP
  }
  await sharp({ create: { width, height: top + PAD, channels: 3, background: '#141414' } })
    .composite(parts)
    .jpeg({ quality: 90 })
    .toFile(file)
  console.log(`wrote ${path.relative(ROOT, file)}`)
}

// ---------------------------------------------------------------------------
// Reading: what share of the picture each color covers, with the light ground counted as White or Ice (way 1) or as
// no color (way 2), as the black ground is today.

async function reader(tree, hueOrder) {
  const read = await import(pathToFileURL(path.join(tree, 'scripts/light/lib/color-read.mjs')).href)
  return { read, HUE_ORDER: hueOrder }
}

/** Oklab distance under which a pixel counts as the light ground (White or Ice) or the white of a hot core. */
const GROUND_NEAR = 0.035

function readShares({ read, HUE_ORDER }, r, groundAs) {
  const order = HUE_ORDER?.[r.pack.id] ?? r.pack.colors.map((c) => c.name)
  const rules = read.rulesFor(r.pack, order)
  const groundName = GROUND_NAME[r.pack.id]
  const g = read.oklab([0, 1, 2].map((i) => read.LIN[parseInt(r.pack.colors.find((c) => c.name === groundName).hex.slice(1 + 2 * i, 3 + 2 * i), 16)]))
  const counts = Object.fromEntries(r.pack.colors.map((c) => [c.name, 0]))
  let total = 0
  const n = r.width * r.height
  for (let p = 0; p < n; p++) {
    const [L, a, b] = read.oklab([read.LIN[r.rgb[3 * p]], read.LIN[r.rgb[3 * p + 1]], read.LIN[r.rgb[3 * p + 2]]])
    if (Math.hypot(L - g[0], a - g[1], b - g[2]) < GROUND_NEAR) {
      if (groundAs === 'none') continue
      counts[groundName] += 1
      total += 1
      continue
    }
    const label = read.readAs(rules, L, a, b)
    if (label === 'none') continue
    const split = label === 'other' ? read.neighbourSplit(rules, L, a, b) : null
    const parts = split ? [[split.a, 1 - split.t], [split.b, split.t]] : label in counts ? [[label, 1]] : []
    for (const [k, share] of parts) {
      if (groundAs === 'none' && k === groundName) continue
      const w = share * read.countWeight(rules, k, L)
      counts[k] += w
      total += w
    }
  }
  return Object.fromEntries(Object.entries(counts).map(([k, v]) => [k, total > 0 ? v / total : 0]))
}

const SHORT = { 'Meta Blue': 'MB', White: 'W', 'Near-black': 'NB', Ice: 'Ice', Steel: 'St', Slate: 'Sl' }
const percents = (pack, byName, skip) =>
  pack.colors
    .filter((c) => c.name !== skip)
    .map((c) => `${SHORT[c.name]} ${Math.round(100 * (byName[c.name] ?? 0))}`)
    .join(' · ')

// ---------------------------------------------------------------------------

const args = parseArgs(process.argv.slice(2))
const ALL_SETS = ['overview', 'main', 'white', 'steps', 'sweep', 'fade', 'seams', 'metal']
const sets = new Set(String(args.set ?? ALL_SETS.join(',')).split(','))
if (sets.has('all')) for (const s of ALL_SETS) sets.add(s)
const long = Number(args.long ?? 480)
const outDir = path.resolve(args.out ?? path.join(HERE, 'out'))
fs.mkdirSync(outDir, { recursive: true })
const patch = path.resolve(args.patch ?? path.join(HERE, 'patches/light-mode.patch'))
const tree = args.src ? path.resolve(args.src) : patchedCopy(patch)
console.log(args.src ? `drawing ${tree} as it is` : `drawing ${BASE} with ${path.relative(ROOT, patch)} applied (${tree})`)

const frames = []
const add = (f) => {
  const id = [f.set, f.pack, f.mood, `s${f.seed}`, f.format, f.mixId, f.version].join('-')
  frames.push({ ...f, id })
  return id
}
const plan = []

if (sets.has('overview')) {
  const rows = []
  for (const pack of PACKS)
    for (const mood of MOODS) {
      const ids = VERSIONS.map((v) => add({ set: 'overview', pack, mood, seed: 1, format: '16x9', mixId: 'default', shares: null, version: v.id, mode: v.mode }))
      rows.push({ label: [`${MOOD_NAME[mood]} ${PACK_NAME[pack]}`, 'seed 1, default mix'], ids })
    }
  plan.push({ file: 'overview.jpg', title: 'Light mode versions next to today, seed 1, default mix, 16:9', columns: VERSIONS.map((v) => v.name), rows })
}

if (sets.has('main')) {
  for (const pack of PACKS)
    for (const mood of MOODS)
      for (const format of FORMATS) {
        const rows = []
        for (const seed of SEEDS)
          for (const mix of MIXES[pack]) {
            const ids = VERSIONS.map((v) => add({ set: 'main', pack, mood, seed, format, mixId: mix.id, shares: mix.shares, version: v.id, mode: v.mode }))
            rows.push({ label: [`seed ${seed}`, mix.name], ids })
          }
        plan.push({ file: `${MOOD_FILE[mood]}-${pack}-${format}.jpg`, title: `${MOOD_NAME[mood]} ${PACK_NAME[pack]}, ${format.replace('x', ':')}: today and each light mode version`, columns: VERSIONS.map((v) => v.name), rows, tall: format === '9x16' ? 300 : undefined, cell: format === '9x16' ? 169 : 240 })
      }
}

if (sets.has('white')) {
  // Way 1: the ground and White's (or Ice's) own light count as White (or Ice), so its slider would read the white of
  // the whole picture. Way 2: they count as no color, like the black ground today, and the other colors' sliders read
  // their share of the rest. The renders: White (Ice) at a low, the default and a high share with the others in their
  // default ratio, and White (Ice) off, which is what way 2 draws whatever its slider says.
  const WHITE_STEPS = {
    primary: [
      { id: 'w5', name: 'W 5', shares: { 'Meta Blue': 0.633, White: 0.05, 'Near-black': 0.317 } },
      { id: 'w25', name: 'W 25 (default)', shares: null },
      { id: 'w60', name: 'W 60', shares: { 'Meta Blue': 0.267, White: 0.6, 'Near-black': 0.133 } },
      { id: 'w0', name: 'W not counted (off)', shares: { 'Meta Blue': 0.667, 'Near-black': 0.333 } },
    ],
    atmospheric: [
      { id: 'w5', name: 'Ice 5', shares: { 'Meta Blue': 0.633, Ice: 0.05, Steel: 0.1055, Slate: 0.1055, 'Near-black': 0.1055 } },
      { id: 'w10', name: 'Ice 10 (default)', shares: null },
      { id: 'w60', name: 'Ice 60', shares: { 'Meta Blue': 0.267, Ice: 0.6, Steel: 0.0444, Slate: 0.0444, 'Near-black': 0.0444 } },
      { id: 'w0', name: 'Ice not counted (off)', shares: { 'Meta Blue': 0.667, Steel: 0.111, Slate: 0.111, 'Near-black': 0.111 } },
    ],
  }
  for (const pack of PACKS) {
    const rows = []
    for (const mood of MOODS) {
      const ids = WHITE_STEPS[pack].map((s) => add({ set: 'white', pack, mood, seed: 1, format: '16x9', mixId: s.id, shares: s.shares, version: 'a', mode: { ground: 1 } }))
      rows.push({ label: [`${MOOD_NAME[mood]}`, 'seed 1, A: light ground'], ids, white: WHITE_STEPS[pack] })
    }
    plan.push({
      file: `count-${GROUND_NAME[pack].toLowerCase()}-${pack}.jpg`,
      title: `${PACK_NAME[pack]}: two ways to count ${GROUND_NAME[pack]} in light mode (A)`,
      subtitle: [
        `Columns 1-3: ${GROUND_NAME[pack]}'s slider at a low, the default and a high share. Under each: the slider, then what the picture shows with the light ground counted as ${GROUND_NAME[pack]} (way 1).`,
        `Column 4: ${GROUND_NAME[pack]} counted as no color (way 2): its slider has nothing to set, so the picture is ${GROUND_NAME[pack]} off; under it the other colors' share of the rest.`,
      ],
      columns: WHITE_STEPS[pack].map((s) => s.name),
      rows,
      kind: 'white',
    })
  }
}

if (sets.has('steps')) {
  const LEVELS = [0, 1 / 6, 1 / 3, 1 / 2, 2 / 3, 5 / 6, 1]
  const rows = []
  for (const pack of PACKS)
    for (const mood of MOODS) {
      const ids = LEVELS.map((g, k) => add({ set: 'steps', pack, mood, seed: 1, format: '16x9', mixId: 'default', shares: null, version: `g${k}`, mode: { ground: g } }))
      rows.push({ label: [`${MOOD_NAME[mood]} ${PACK_NAME[pack]}`, 'seed 1, default mix'], ids })
    }
  plan.push({ file: 'slider-steps.jpg', title: 'A slider from dark to light: the ground at sixths of White\u2019s or Ice\u2019s lightness (A)', columns: ['0 (today)', '1/6', '1/3', '1/2', '2/3', '5/6', '1 (light)'], rows })
}

if (sets.has('sweep')) {
  // Meta Blue one 5% step at a time with the others in their default ratio, in light mode (A): small changes give small changes.
  const rows = []
  for (const pack of PACKS) {
    const centre = pack === 'primary' ? 0.5 : 0.6
    const blues = [-0.1, -0.05, 0, 0.05, 0.1].map((d) => centre + d)
    const others = pack === 'primary' ? { White: 0.5, 'Near-black': 0.5 } : { Ice: 0.25, Steel: 0.25, Slate: 0.25, 'Near-black': 0.25 }
    for (const mood of MOODS) {
      const ids = blues.map((b, k) => add({ set: 'sweep', pack, mood, seed: 1, format: '16x9', mixId: `mb${Math.round(100 * b)}`, shares: { 'Meta Blue': b, ...Object.fromEntries(Object.entries(others).map(([n, s]) => [n, s * (1 - b)])) }, version: `k${k}`, mode: { ground: 1 } }))
      rows.push({ label: [`${MOOD_NAME[mood]} ${PACK_NAME[pack]}`, `Meta Blue ${blues.map((b) => Math.round(100 * b)).join(', ')}`], ids })
    }
  }
  plan.push({ file: 'meta-blue-steps-in-light-mode.jpg', title: 'Light mode (A): Meta Blue in 5% steps, the other colors in their default ratio', columns: ['-10', '-5', 'default', '+5', '+10'], rows })
}

if (sets.has('fade')) {
  // How the colors fade into the light ground: as a plain mix with it, or through their own paler shades, with the
  // light below a color's own counting in proportion or as its square root (A uses the last).
  const FADES = [
    { id: 'dark', name: 'Dark (today)', mode: {} },
    { id: 'plain', name: 'A, plain mix with the ground', mode: { ground: 1, fade: 0, fadeCurve: 1 } },
    { id: 'shades1', name: 'A, own paler shades', mode: { ground: 1, fade: 1, fadeCurve: 1 } },
    { id: 'shades', name: 'A, paler shades, slower fade (used)', mode: { ground: 1, fade: 1, fadeCurve: 0.5 } },
  ]
  const rows = []
  for (const pack of PACKS)
    for (const mood of MOODS) rows.push({ label: [`${MOOD_NAME[mood]} ${PACK_NAME[pack]}`, 'seed 1, default mix'], ids: FADES.map((v) => add({ set: 'fade', pack, mood, seed: 1, format: '16x9', mixId: 'default', shares: null, version: v.id, mode: v.mode })) })
  plan.push({ file: 'fade-compare.jpg', title: 'How the colors fade into the light ground', columns: FADES.map((v) => v.name), rows, cell: 300 })
}

if (sets.has('seams')) {
  const SEAMS = [
    { id: 'soft-dark', name: 'B dark, soft (used)', mode: { meet: -1, seamSharp: 0 } },
    { id: 'thin-dark', name: 'B dark, thin', mode: { meet: -1, seamSharp: 12 } },
    { id: 'soft-light', name: 'A+B, soft (used)', mode: { ground: 1, meet: 1, seamSharp: 0 } },
    { id: 'thin-light', name: 'A+B, thin', mode: { ground: 1, meet: 1, seamSharp: 12 } },
  ]
  const rows = []
  for (const pack of PACKS)
    for (const mood of MOODS) rows.push({ label: [`${MOOD_NAME[mood]} ${PACK_NAME[pack]}`, 'seed 1, default mix'], ids: SEAMS.map((v) => add({ set: 'seams', pack, mood, seed: 1, format: '16x9', mixId: 'default', shares: null, version: v.id, mode: v.mode })) })
  plan.push({ file: 'seams-compare.jpg', title: 'B: meetings as soft seams (as the stage grid finds them) or thin ones', columns: SEAMS.map((v) => v.name), rows, cell: 300 })
}

if (sets.has('metal')) {
  // Portrait frames to set beside the stakeholders' VR "metal" gradients (a silver-white field with soft grey streaks,
  // and a dark slate one going to navy): the light ground and the dim step in the grey mixes and the default mix.
  const METAL = [
    { id: 'dark', name: 'Dark (today)', mode: {} },
    { id: 'a', name: 'A: light ground', mode: { ground: 1 } },
    { id: 'step1', name: 'Step 1/3', mode: { ground: 1 / 3 } },
  ]
  const rows = [
    { pack: 'atmospheric', mood: 'rush', seed: 1, mix: MIXES.atmospheric[2] },
    { pack: 'atmospheric', mood: 'sunset', seed: 1, mix: MIXES.atmospheric[2] },
    { pack: 'atmospheric', mood: 'rush', seed: 1, mix: MIXES.atmospheric[0] },
    { pack: 'primary', mood: 'rush', seed: 1, mix: MIXES.primary[2] },
  ].map((r) => ({ label: [`${MOOD_NAME[r.mood]} ${PACK_NAME[r.pack]}`, `seed ${r.seed}, ${r.mix.name}`], ids: METAL.map((v) => add({ set: 'metal', pack: r.pack, mood: r.mood, seed: r.seed, format: '9x16', mixId: r.mix.id, shares: r.mix.shares, version: v.id, mode: v.mode })) }))
  plan.push({ file: 'metal-frames.jpg', title: 'Portrait frames to compare with the VR metal gradients', columns: METAL.map((v) => v.name), rows, cell: 169, tall: 300 })
}

console.log(`rendering ${frames.length} frames`)
const renders = await renderAll(tree, frames, long)
const errors = [...renders.values()].filter((r) => r.error)
if (errors.length) console.log(`${errors.length} frames did not render: ${errors[0].error}`)
const readers = sets.has('white') ? await reader(tree, renders.hueOrder) : null
const summary = []
for (const sheet of plan) {
  const rows = sheet.rows.map((row) => {
    const cells = row.ids.map((id) => renders.get(id))
    if (sheet.kind !== 'white') return { label: row.label, cells }
    const notes = cells.map((r, k) => {
      if (!r || r.error) return ''
      const step = row.white[k]
      const groundName = GROUND_NAME[r.pack.id]
      const slider = Object.fromEntries(r.pack.colors.map((c, i) => [c.name, r.mix[i]]))
      if (step.id === 'w0') {
        const shown = readShares(readers, r, 'none')
        summary.push({ pack: r.pack.id, mood: row.label[0], step: step.name, way: 2, slider, shown })
        return [`sliders: ${percents(r.pack, slider, groundName)}`, `shows (way 2): ${percents(r.pack, shown, groundName)}`]
      }
      const shown = readShares(readers, r, 'ground')
      summary.push({ pack: r.pack.id, mood: row.label[0], step: step.name, way: 1, slider, shown })
      return [`sliders: ${percents(r.pack, slider)}`, `shows (way 1): ${percents(r.pack, shown)}`]
    })
    return { label: row.label, cells, notes }
  })
  await composeSheet(path.join(outDir, sheet.file), { ...sheet, rows })
}
if (summary.length) {
  fs.writeFileSync(path.join(outDir, 'count-shares.json'), JSON.stringify(summary, null, 2))
  console.log(`wrote ${path.relative(ROOT, path.join(outDir, 'count-shares.json'))}`)
}
if (!args.src) fs.rmSync(tree, { recursive: true, force: true })
