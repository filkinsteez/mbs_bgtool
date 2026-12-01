// Slider-step sweep: whether the color sliders move the picture smoothly (AGENTS.md: "The line sweep and a slider-step
// sweep show no color jumps"). For each mood, seed, pack and color it steps that color's slider across its whole range
// in the slider's steps (MIX_STEP, 5%), each step set from the pack's default mix as a slider run sets it (runStep in
// src/tool/MixControl.tsx: linkMix(setStep(default mix, color, step))). Every step is drawn as the tool draws it, with
// the calls landing-sheet.mjs uses (toolControls, buildScene, withColorMix, withFilter with no filter), and the change
// per step is the mean Oklab difference between neighbouring steps.
//
// A step is flagged when it is at least --ratio (4) times the median of the steps around it (up to 3 on each side) and
// at least --floor (0.004), or when its worst 10 x 10 px block changes by at least --peak-floor (0.03) and 4 times that
// block measure's median around it, which catches a color that flips in a small part of the frame. Each flagged step
// gets a strip of the frames two steps either side of it with a map of where it changed (white at its 99th
// percentile). A step that turns a color on or off (to or from 0%) is marked as such in the summary.
//
//   node scripts/light/slider-sweep.mjs [--mood sunset,contour,rush] [--pack primary,bold,elemental,atmospheric]
//     [--seeds 1,2] [--format 16x9|9x16] [--long 200] [--ratio 4] [--floor 0.004] [--peak-floor 0.03] [--light]
//     [--rev <commit>] [--patch <file>] [--out dir]
//
// --light sweeps light mode (owner, 2026-11-25) in the packs that have it, Primary and Atmospheric: each step set from
// the light default mix (White or Ice at 0%, the others in ratio), the rows the panel lets you move (not White's or Ice's), and
// every frame drawn with the ground on.
//
// --rev draws a commit from a frozen copy (git archive, deleted at the end); without it the working tree is drawn as it
// is. --patch applies a patch to that copy (to HEAD's when --rev is left out), to sweep a candidate. Output (default artifacts/slider-sweep/<time>): summary.md (every flagged step, then every run's largest step
// against the steps around it), steps.json (every step), curves-<mood>.png (the change per step against the color's
// share: a panel per pack, a line per color, seed 1 solid and later seeds dashed, flagged steps in red) and strips/
// (a JPEG per flagged step). All three moods in all four packs at seeds 1 and 2 are about 1,700 frames. Exits 1 when a
// step is flagged.
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import sharp from 'sharp'
import { list, parseArgs } from './lib/args.mjs'
import { LIN, oklab } from './lib/banding.mjs'
import { ROOT } from './lib/harness.mjs'

const MOODS = ['sunset', 'contour', 'rush']
const MOOD_NAME = { sunset: 'Sunrise', contour: 'Contour', rush: 'Rush' }
const PACKS = ['primary', 'bold', 'elemental', 'atmospheric']
const ASPECTS = { '16x9': 16 / 9, '9x16': 9 / 16 }
const SUPERSAMPLE = 2
/** Steps on each side that make up "the steps around" a step. */
const WINDOW = 3
/** Below these (mean, and worst block) a step counts as no change when it is compared with the steps around it. */
const NOISE = 0.001
const PEAK_NOISE = 0.004
/** The worst block is the BLOCK x BLOCK px block of the frame that changes most. */
const BLOCK = 10
/** Panels in a strip are drawn at this many times the frame's size. */
const STRIP_SCALE = 1.5
const BACKGROUND = '#161616'
const COPY_PATHS = ['src', 'scripts', 'public', 'package.json', 'tsconfig.json']
const ABBR = { 'Meta Blue': 'MB', White: 'Wh', Cyan: 'Cy', Yellow: 'Ye', 'Orange-red': 'OR', Lime: 'Li', Forest: 'Fo', Tan: 'Ta', Plum: 'Pl', Ice: 'Ic', Steel: 'St', Slate: 'Sl', 'Near-black': 'NB' }

const args = parseArgs()
const moods = list(args.mood).length ? list(args.mood) : MOODS
const packIds = list(args.pack).length ? list(args.pack) : PACKS
const seeds = list(args.seeds).length ? list(args.seeds).map(Number) : [1, 2]
const format = typeof args.format === 'string' ? args.format.replace(':', 'x') : '16x9'
const long = Number(args.long ?? 200)
const ratioLimit = Number(args.ratio ?? 4)
const floor = Number(args.floor ?? 0.004)
const peakFloor = Number(args['peak-floor'] ?? 0.03)
const light = Boolean(args.light)
for (const mood of moods) if (!MOODS.includes(mood)) throw new Error(`Unknown mood ${mood}; use ${MOODS.join(', ')}`)
for (const pack of packIds) if (!PACKS.includes(pack)) throw new Error(`Unknown pack ${pack}; use ${PACKS.join(', ')}`)
if (!ASPECTS[format]) throw new Error(`Unknown format ${format}; use ${Object.keys(ASPECTS).join(' or ')}`)
if (!seeds.every((seed) => Number.isInteger(seed) && seed > 0)) throw new Error(`--seeds takes whole numbers, got ${args.seeds}`)
const aspect = ASPECTS[format]
const [width, height] = aspect >= 1 ? [long, Math.round(long / aspect)] : [Math.round(long * aspect), long]
const stamp = new Date().toTimeString().slice(0, 8).replace(/:/g, '')
const outDir = path.resolve(typeof args.out === 'string' ? args.out : path.join(ROOT, 'artifacts', 'slider-sweep', stamp))

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = sorted.length >> 1
  return sorted.length === 0 ? 0 : sorted.length % 2 ? sorted[mid] : 0.5 * (sorted[mid - 1] + sorted[mid])
}
const pct = (share) => Math.round(share * 100)
const fileTag = (name) => name.toLowerCase().replace(/\s+/g, '-')

function frozenCopy(rev, patch) {
  const sha = execFileSync('git', ['-C', ROOT, 'rev-parse', '--short=8', `${rev}^{commit}`], { encoding: 'utf8' }).trim()
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `slider-sweep-${sha}-`))
  execFileSync('sh', ['-c', 'r="$1"; v="$2"; d="$3"; shift 3; git -C "$r" archive "$v" "$@" | tar -x -C "$d"', 'sh', ROOT, sha, dir, ...COPY_PATHS])
  if (!fs.existsSync(path.join(dir, 'scripts/light/lib/harness.mjs'))) throw new Error(`git archive of ${rev} into ${dir} failed`)
  if (patch) execFileSync('git', ['apply', patch], { cwd: dir })
  fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(dir, 'node_modules'))
  return { dir, sha, source: `commit ${sha}${patch ? ` with ${path.basename(patch)}` : ''}` }
}

/** Oklab per pixel of an RGBA frame. */
function labOf(rgba) {
  const n = width * height
  const lab = new Float32Array(n * 3)
  for (let p = 0; p < n; p++) lab.set(oklab([LIN[rgba[4 * p]], LIN[rgba[4 * p + 1]], LIN[rgba[4 * p + 2]]]), 3 * p)
  return lab
}

/**
 * Between two frames: the mean Oklab difference, the worst block's mean difference, the share of the worst block's
 * change that is color rather than lightness (Σ|Δab| / (Σ|ΔL| + Σ|Δab|): 0 when only the lightness changes, 1 when
 * only the color does) and the difference per pixel.
 */
function change(a, b) {
  const blocksX = Math.ceil(width / BLOCK)
  const sums = new Float64Array(blocksX * Math.ceil(height / BLOCK))
  const lights = new Float64Array(sums.length)
  const hues = new Float64Array(sums.length)
  const counts = new Uint32Array(sums.length)
  const perPixel = new Float32Array(width * height)
  let total = 0
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      const dl = a[3 * p] - b[3 * p]
      const da = a[3 * p + 1] - b[3 * p + 1]
      const db = a[3 * p + 2] - b[3 * p + 2]
      const d = Math.sqrt(dl * dl + da * da + db * db)
      perPixel[p] = d
      total += d
      const k = Math.floor(y / BLOCK) * blocksX + Math.floor(x / BLOCK)
      sums[k] += d
      lights[k] += Math.abs(dl)
      hues[k] += Math.sqrt(da * da + db * db)
      counts[k]++
    }
  }
  let peak = 0
  let worst = 0
  for (let k = 0; k < sums.length; k++) if (sums[k] / counts[k] > peak) [peak, worst] = [sums[k] / counts[k], k]
  return { mean: total / (width * height), peak, color: hues[worst] / Math.max(1e-9, lights[worst] + hues[worst]), perPixel }
}

/** The steps far larger than the steps around them, by the mean difference or by the worst block. */
function findFlags(steps) {
  const flags = []
  steps.forEach((step, i) => {
    const around = steps.filter((_, j) => j !== i && Math.abs(j - i) <= WINDOW)
    const usual = median(around.map((s) => s.mean))
    const usualPeak = median(around.map((s) => s.peak))
    const ratio = step.mean / Math.max(usual, NOISE)
    const peakRatio = step.peak / Math.max(usualPeak, PEAK_NOISE)
    if ((step.mean >= floor && ratio >= ratioLimit) || (step.peak >= peakFloor && peakRatio >= ratioLimit)) flags.push({ i, usual, ratio, usualPeak, peakRatio })
  })
  return flags
}

const escapeXml = (text) => String(text).replace(/[<>&"]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;' })[c])
const textSvg = (text, w, size = 12, color = '#c8c8c8', weight = 'normal') =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(w)}" height="${size + 6}"><text x="0" y="${size}" fill="${color}" font-family="Helvetica, Arial, sans-serif" font-size="${size}" font-weight="${weight}">${escapeXml(text)}</text></svg>`)
const mixText = (pack, order, shares) => order.map((i) => `${ABBR[pack.colors[i].name] ?? pack.colors[i].name} ${pct(shares[i])}`).join(' \u00b7 ')

/** The difference per pixel as grey, white at its 99th percentile (at least 0.01). */
function heatmap(perPixel) {
  const sorted = Float32Array.from(perPixel).sort()
  const white = Math.max(0.01, sorted[Math.floor(0.99 * (sorted.length - 1))])
  const data = Buffer.alloc(width * height * 3)
  for (let p = 0; p < width * height; p++) data.fill(Math.min(255, Math.round((perPixel[p] / white) * 255)), 3 * p, 3 * p + 3)
  return { data, white }
}

/** A strip for one flagged step: the frames two steps either side of it, each with its mix, and its change map. */
async function writeStrip(run, flag) {
  const { pack, order, values, mixes, frames, steps } = run
  const first = Math.max(0, flag.i - 2)
  const last = Math.min(values.length - 1, flag.i + 3)
  const [pw, ph] = [Math.round(width * STRIP_SCALE), Math.round(height * STRIP_SCALE)]
  const gap = 8
  const caption = 36
  const columns = last - first + 2
  const stripWidth = Math.max(columns * (pw + gap) - gap, 720)
  const step = steps[flag.i]
  const title = [
    `${MOOD_NAME[run.mood]} ${pack.name}, seed ${run.seed}, ${format.replace('x', ':')}: ${run.color} ${pct(values[flag.i])}% to ${pct(values[flag.i + 1])}%, each step set from the default mix (${mixText(pack, order, run.base.shares)})`,
    `mean difference ${step.mean.toFixed(4)}, ${flag.ratio.toFixed(1)}x the steps around it (${flag.usual.toFixed(4)}); worst block ${step.peak.toFixed(3)}, ${flag.peakRatio.toFixed(1)}x; ${pct(step.color)}% of the worst block's change is color`,
  ]
  const composites = title.map((line, k) => ({ input: textSvg(line, stripWidth - 8, 13, k ? '#ffb070' : '#e8e8e8'), left: 4, top: 4 + 20 * k }))
  const top = 48
  for (let k = first; k <= last; k++) {
    const left = (k - first) * (pw + gap)
    const inStep = k === flag.i || k === flag.i + 1
    const label = `${run.color} ${pct(values[k])}%${k > first ? `  (step ${steps[k - 1].mean.toFixed(4)})` : ''}`
    composites.push({ input: textSvg(label, pw, 12, inStep ? '#ffb070' : '#e8e8e8', inStep ? 'bold' : 'normal'), left, top })
    composites.push({ input: textSvg(mixText(pack, order, mixes[k].shares), pw, 11, '#a8a8a8'), left, top: top + 17 })
    composites.push({ input: await sharp(frames[k], { raw: { width, height, channels: 3 } }).resize(pw, ph).png().toBuffer(), left, top: top + caption })
  }
  const map = heatmap(step.perPixel)
  const mapLeft = (last - first + 1) * (pw + gap)
  composites.push({ input: textSvg(`change ${pct(values[flag.i])}% to ${pct(values[flag.i + 1])}%`, pw, 12, '#e8e8e8'), left: mapLeft, top })
  composites.push({ input: textSvg(`white at ${map.white.toFixed(3)}`, pw, 11, '#a8a8a8'), left: mapLeft, top: top + 17 })
  composites.push({ input: await sharp(map.data, { raw: { width, height, channels: 3 } }).resize(pw, ph, { kernel: 'nearest' }).png().toBuffer(), left: mapLeft, top: top + caption })
  const file = path.join(outDir, 'strips', `${run.mood}-s${run.seed}-${pack.id}-${fileTag(run.color)}-${pct(values[flag.i])}-${pct(values[flag.i + 1])}.jpg`)
  fs.mkdirSync(path.dirname(file), { recursive: true })
  await sharp({ create: { width: stripWidth, height: top + caption + ph + 6, channels: 3, background: BACKGROUND } }).composite(composites).jpeg({ quality: 86 }).toFile(file)
  return file
}

/** A light enough stroke for a pack color on the dark sheet: dark colors are drawn halfway to white. */
function strokeOf(hex) {
  const rgb = [1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16))
  const L = oklab(rgb.map((v) => LIN[v]))[0]
  if (L >= 0.45) return hex
  return `rgb(${rgb.map((v) => Math.round(v + 0.55 * (255 - v))).join(',')})`
}

/** One sheet per mood: a panel per pack with the change per step against the color's share, a line per color and seed. */
async function writeCurves(mood, runs) {
  const panelWidth = 420
  const panelHeight = 220
  const gap = 28
  const left = 56
  const top = 62
  const moodRuns = runs.filter((r) => r.mood === mood)
  const usedPacks = packIds.filter((id) => moodRuns.some((r) => r.pack.id === id))
  const [lo, hi] = [Math.log10(1e-3), Math.log10(0.3)]
  const sheetWidth = Math.max(left + usedPacks.length * (panelWidth + gap), 1000)
  const sheetHeight = top + panelHeight + 90
  const parts = [`<rect width="100%" height="100%" fill="${BACKGROUND}"/>`]
  const text = (x, y, value, size = 12, color = '#9a9a9a', anchor = 'start') =>
    parts.push(`<text x="${x}" y="${y}" fill="${color}" font-family="Helvetica, Arial, sans-serif" font-size="${size}" text-anchor="${anchor}">${escapeXml(value)}</text>`)
  text(8, 22, `${MOOD_NAME[mood]}, ${format.replace('x', ':')}: mean Oklab difference per 5% slider step (log scale) against the color's share, each step set from the default mix.`, 14, '#e8e8e8')
  text(8, 42, `Seed ${seeds[0]} solid${seeds.length > 1 ? `, seed${seeds.length > 2 ? 's' : ''} ${seeds.slice(1).join(', ')} dashed` : ''}; red dots are flagged steps.`, 14, '#e8e8e8')
  usedPacks.forEach((packId, col) => {
    const x0 = left + col * (panelWidth + gap)
    const y0 = top + 18
    const xOf = (share) => x0 + (share / 0.9) * panelWidth
    const yOf = (v) => y0 + panelHeight - ((Math.log10(Math.min(0.3, Math.max(v, 1e-3))) - lo) / (hi - lo)) * panelHeight
    parts.push(`<rect x="${x0}" y="${y0}" width="${panelWidth}" height="${panelHeight}" fill="#1e1e1e" stroke="#333"/>`)
    for (const level of [0.001, 0.003, 0.01, 0.03, 0.1, 0.3]) {
      parts.push(`<line x1="${x0}" x2="${x0 + panelWidth}" y1="${yOf(level)}" y2="${yOf(level)}" stroke="#333"/>`)
      if (col === 0) text(x0 - 4, yOf(level) + 4, String(level), 10, '#777', 'end')
    }
    for (let share = 0; share <= 0.9001; share += 0.1) text(xOf(share), y0 + panelHeight + 14, `${pct(share)}%`, 10, '#777', 'middle')
    const packRuns = moodRuns.filter((r) => r.pack.id === packId)
    text(x0 + 4, y0 - 6, packRuns[0].pack.name, 13, '#d8d8d8')
    const legend = packRuns.filter((r) => r.seed === seeds[0])
    legend.forEach((r, k) => text(x0 + 4 + k * Math.floor(panelWidth / legend.length), y0 + panelHeight + 34, r.color, 11, strokeOf(r.hex)))
    for (const r of packRuns) {
      const points = r.steps.map((s, i) => `${xOf((r.values[i] + r.values[i + 1]) / 2).toFixed(1)},${yOf(s.mean).toFixed(1)}`).join(' ')
      parts.push(`<polyline points="${points}" fill="none" stroke="${strokeOf(r.hex)}" stroke-width="1.6" stroke-opacity="0.85"${r.seed === seeds[0] ? '' : ' stroke-dasharray="5 3"'}/>`)
      for (const flag of r.flags) parts.push(`<circle cx="${xOf((r.values[flag.i] + r.values[flag.i + 1]) / 2)}" cy="${yOf(r.steps[flag.i].mean)}" r="4" fill="#ff4040"/>`)
    }
  })
  const file = path.join(outDir, `curves-${mood}.png`)
  await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${sheetWidth}" height="${sheetHeight}">${parts.join('')}</svg>`)).png().toFile(file)
  return file
}

function summaryOf(runs, source, frameCount, seconds) {
  const shown = (file) => `\`${path.relative(outDir, file)}\``
  const flagged = runs.flatMap((r) => r.flags.map((flag) => ({ r, flag })))
  const onOff = (r, i) => r.values[i] === 0 || r.values[i + 1] === 0
  const lines = [
    `# Slider-step sweep: ${source}`,
    '',
    `${new Date().toISOString()}. Each color's slider stepped across its whole range in 5% steps, each step set from the pack's default mix as a slider run sets it (\`runStep\`: \`linkMix(setStep(...))\`), in ${moods.map((m) => MOOD_NAME[m]).join(', ')} at seed${seeds.length > 1 ? 's' : ''} ${seeds.join(', ')}, ${format.replace('x', ':')}, in ${packIds.join(', ')}. ${frameCount} frames drawn as the tool draws them (\`toolControls\`, \`buildScene\`, \`withColorMix\`, no filter) at ${width} x ${height} px with ${SUPERSAMPLE}x supersampling, in ${seconds} s.${light ? " Light mode, in the packs that have it: each step set from the light default mix (White or Ice at 0%, the others in ratio), the rows the panel lets you move, the ground on." : ''}`,
    '',
    `A step is flagged when its mean Oklab difference is at least ${ratioLimit} times the median of the steps around it (up to ${WINDOW} on each side) and at least ${floor}, or when its worst ${BLOCK} x ${BLOCK} px block changes by at least ${peakFloor} and ${ratioLimit} times that block measure's median around it. Color share: the share of the worst block's change that is color rather than lightness. Curves: ${moods.map((m) => `\`curves-${m}.png\``).join(', ')}.`,
    '',
    `## Flagged steps (${flagged.length})`,
    '',
  ]
  if (flagged.length) {
    lines.push('| Mood | Seed | Pack | Color | Step | Mean difference | Around | Ratio | Worst block | Block ratio | Color share | Note | Strip |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |')
    for (const { r, flag } of flagged) {
      const s = r.steps[flag.i]
      lines.push(
        `| ${MOOD_NAME[r.mood]} | ${r.seed} | ${r.pack.name} | ${r.color} | ${pct(r.values[flag.i])}% to ${pct(r.values[flag.i + 1])}% | ${s.mean.toFixed(4)} | ${flag.usual.toFixed(4)} | ${flag.ratio.toFixed(1)}x | ${s.peak.toFixed(3)} | ${flag.peakRatio.toFixed(1)}x | ${pct(s.color)}% | ${onOff(r, flag.i) ? 'turns the color on or off' : ''} | ${flag.strip ? shown(flag.strip) : ''} |`,
      )
    }
  } else lines.push('None.')
  lines.push('', '## Every run', '', '| Mood | Seed | Pack | Color | Range | Median step | Largest step | Largest ratio | Largest block ratio |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- |')
  for (const r of runs) {
    const ratios = r.steps.map((s, i) => s.mean / Math.max(median(r.steps.filter((_, j) => j !== i && Math.abs(j - i) <= WINDOW).map((t) => t.mean)), NOISE))
    const peakRatios = r.steps.map((s, i) => s.peak / Math.max(median(r.steps.filter((_, j) => j !== i && Math.abs(j - i) <= WINDOW).map((t) => t.peak)), PEAK_NOISE))
    const largest = r.steps.reduce((best, s, i) => (s.mean > r.steps[best].mean ? i : best), 0)
    const worstRatio = ratios.reduce((best, v, i) => (v > ratios[best] ? i : best), 0)
    const worstPeak = peakRatios.reduce((best, v, i) => (v > peakRatios[best] ? i : best), 0)
    const at = (i) => `${pct(r.values[i])}-${pct(r.values[i + 1])}%`
    lines.push(
      `| ${MOOD_NAME[r.mood]} | ${r.seed} | ${r.pack.name} | ${r.color} | ${pct(r.values[0])}-${pct(r.values.at(-1))}% | ${median(r.steps.map((s) => s.mean)).toFixed(4)} | ${r.steps[largest].mean.toFixed(4)} at ${at(largest)} | ${ratios[worstRatio].toFixed(1)}x at ${at(worstRatio)} | ${peakRatios[worstPeak].toFixed(1)}x at ${at(worstPeak)} |`,
    )
  }
  return `${lines.join('\n')}\n`
}

async function main() {
  fs.mkdirSync(outDir, { recursive: true })
  const patch = typeof args.patch === 'string' ? path.resolve(args.patch) : null
  const copy = typeof args.rev === 'string' || patch ? frozenCopy(typeof args.rev === 'string' ? args.rev : 'HEAD', patch) : null
  const source = copy ? copy.source : `working tree at ${new Date().toTimeString().slice(0, 5)}`
  const started = Date.now()
  const runs = []
  let frameCount = 0
  try {
    // The harness serves the src of the repo it sits in, so a frozen copy loads its own.
    const { startHarness } = await import(pathToFileURL(path.join(copy?.dir ?? ROOT, 'scripts/light/lib/harness.mjs')).href)
    const harness = await startHarness()
    try {
      const tool = await harness.ssr('/src/tool/controls.ts')
      const filters = await harness.ssr('/src/tool/filterControl.ts')
      const state = await harness.ssr('/src/tool/state.ts')
      const { getPack, hueOrder } = await harness.ssr('/src/light/color/packs.ts')
      const stage = await harness.ssr('/src/light/color/stage.ts')
      const mixes = await harness.ssr('/src/light/color/mix.ts')
      if (typeof mixes.setStep !== 'function' || typeof mixes.stepRange !== 'function') throw new Error(`${source} has no setStep or stepRange in src/light/color/mix.ts`)
      const lightModes = light ? await harness.ssr('/src/light/color/lightMode.ts') : null
      const design = getPack(stage.COLOR_DESIGN_PACK)
      for (const mood of moods) {
        const look = state.MOOD_LOOKS[mood]
        for (const seed of seeds) {
          // The design is drawn in the design pack and doesn't depend on the pack or the mix.
          const built = tool.buildScene(look, design, seed, tool.toolControls(look, design, seed, aspect), aspect)
          for (const packId of packIds) {
            const pack = getPack(packId)
            if (lightModes && !lightModes.hasLightMode(pack)) continue
            const base = lightModes ? lightModes.lightMix(pack, mixes.defaultMix(pack)) : mixes.defaultMix(pack)
            const order = hueOrder(pack).filter((index) => !lightModes || index !== lightModes.lightGroundIndex(pack))
            const rendered = new Map()
            const frameOf = async (mix) => {
              const key = mix.shares.map((share) => share.toFixed(6)).join(',')
              if (!rendered.has(key)) {
                const scene = filters.withFilter(stage.withColorMix(built, pack, mix, lightModes ? 1 : 0), { filter: 'none', strength: 0.5 })
                const image = await harness.render({ scene, width, height, supersample: SUPERSAMPLE })
                const rgb = await sharp(image.data, { raw: { width, height, channels: 4 } }).removeAlpha().raw().toBuffer()
                rendered.set(key, { rgb, lab: labOf(image.data) })
                frameCount++
              }
              return rendered.get(key)
            }
            for (const index of order) {
              const [lowest, highest] = mixes.stepRange(pack, base, index)
              const values = []
              for (let k = Math.round(lowest / mixes.MIX_STEP); k <= Math.round(highest / mixes.MIX_STEP); k++) values.push(k * mixes.MIX_STEP)
              const runMixes = values.map((value) => mixes.linkMix(pack, mixes.setStep(pack, base, index, value)))
              const frames = []
              for (const mix of runMixes) frames.push(await frameOf(mix))
              const steps = frames.slice(1).map((frame, k) => change(frames[k].lab, frame.lab))
              const run = { mood, seed, pack, order, base, color: pack.colors[index].name, hex: pack.colors[index].hex, values, mixes: runMixes, frames: frames.map((f) => f.rgb), steps }
              run.flags = findFlags(steps)
              for (const flag of run.flags) flag.strip = await writeStrip(run, flag)
              const worst = run.flags.length ? `  FLAGGED ${run.flags.map((f) => `${pct(values[f.i])}-${pct(values[f.i + 1])}% (${steps[f.i].mean.toFixed(4)}, ${f.ratio.toFixed(1)}x)`).join(', ')}` : ''
              console.log(`${MOOD_NAME[mood]} s${seed} ${pack.name} ${run.color} ${pct(values[0])}-${pct(values.at(-1))}%: median step ${median(steps.map((s) => s.mean)).toFixed(4)}, largest ${Math.max(...steps.map((s) => s.mean)).toFixed(4)}${worst}`)
              run.frames = run.flags.length ? run.frames : null
              runs.push(run)
            }
          }
        }
      }
    } finally {
      await harness.close()
    }
  } finally {
    if (copy) fs.rmSync(copy.dir, { recursive: true, force: true })
  }
  const seconds = Math.round((Date.now() - started) / 1000)
  for (const mood of moods) await writeCurves(mood, runs)
  const round = (v) => Math.round(v * 1e5) / 1e5
  fs.writeFileSync(
    path.join(outDir, 'steps.json'),
    JSON.stringify({
      source,
      format,
      size: [width, height],
      thresholds: { ratio: ratioLimit, floor, peakFloor, window: WINDOW, block: BLOCK },
      runs: runs.map((r) => ({
        mood: r.mood,
        seed: r.seed,
        pack: r.pack.id,
        color: r.color,
        values: r.values.map(pct),
        mixes: r.mixes.map((m) => m.shares.map(pct)),
        steps: r.steps.map((s) => ({ mean: round(s.mean), peak: round(s.peak), color: round(s.color) })),
        flags: r.flags.map((f) => ({ step: [pct(r.values[f.i]), pct(r.values[f.i + 1])], ratio: round(f.ratio), peakRatio: round(f.peakRatio), strip: f.strip ? path.relative(outDir, f.strip) : null })),
      })),
    }),
  )
  fs.writeFileSync(path.join(outDir, 'summary.md'), summaryOf(runs, source, frameCount, seconds))
  const flagged = runs.reduce((n, r) => n + r.flags.length, 0)
  console.log(`${source}: ${runs.length} runs, ${frameCount} frames in ${seconds} s, ${flagged} flagged step${flagged === 1 ? '' : 's'}. Wrote ${path.relative(process.cwd(), outDir) || '.'}`)
  return flagged ? 1 : 0
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(await main())
