// Pure helpers for scripts/light/hex-eval.mjs: sRGB/Oklab conversion, per-swatch pixel hex-hit metrics,
// CLI argument parsing, mix resolution, and terminal/Markdown summary formatting.

export const DEFAULT_THRESHOLD = 0.045
export const TIGHT_TOLERANCE = 0.04
export const LOOSE_TOLERANCE = 0.08
export const DEFAULT_QUANTILE = 0.001
export const MIN_SAMPLE_PIXELS = 10
export const LIT_MIN_L = 0.02
export const DEFAULT_FORMAT = '16:9'
export const DEFAULT_RENDER_LONG = 360

export const DEFAULT_MOODS = ['sunset.merged', 'contour.merged', 'rush.split']
export const DEFAULT_PACKS = ['primary', 'atmospheric', 'elemental', 'bold']
export const DEFAULT_SEEDS = {
  'sunset.merged': [1, 2, 3, 4],
  'contour.merged': [1, 8, 12, 27],
  'rush.split': [1, 2],
}
export const SEED_LABELS = {
  'sunset.merged': { 1: 'Arch', 2: 'Cross', 3: 'Outer', 4: 'Inner' },
  'contour.merged': { 8: 'Horizon', 12: 'Bend', 27: 'Wash' },
  'rush.split': {},
}
export const MOOD_NAMES = {
  'sunset.merged': 'Sunrise',
  'contour.merged': 'Contour',
  'rush.split': 'Rush',
}
export const MOOD_ALIASES = {
  sunrise: 'sunset.merged',
  sunset: 'sunset.merged',
  'sunset.merged': 'sunset.merged',
  contour: 'contour.merged',
  'contour.merged': 'contour.merged',
  rush: 'rush.split',
  'rush.split': 'rush.split',
}

const HALF_COLOR = { primary: 'White', atmospheric: 'Ice', elemental: 'Lime', bold: 'Yellow' }
const COLOR_ALIASES = {
  teal: 'cyan',
  orange: 'orange-red',
  sand: 'tan',
  mist: 'ice',
  'meta-gray': 'near-black',
}

/** Exact IEC 61966-2-1 sRGB byte (0..255) to linear light LUT. */
export const LIN = Float64Array.from({ length: 256 }, (_, i) => {
  const v = i / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
})

const HEX_RE = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i

export function hexToBytes(hex) {
  const match = HEX_RE.exec(String(hex).trim())
  if (!match) throw new Error(`Invalid hex color: ${hex}`)
  let digits = match[1]
  if (digits.length === 3) digits = digits.replace(/./g, (d) => d + d)
  const n = Number.parseInt(digits, 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function bytesToHex(r, g, b) {
  const byte = (v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')
  return `#${byte(r)}${byte(g)}${byte(b)}`.toUpperCase()
}

export function normalizeHex(hex) {
  const [r, g, b] = hexToBytes(hex)
  return bytesToHex(r, g, b)
}

/** Linear sRGB bytes (0..255) to Oklab [L, a, b] (Bjorn Ottosson 2020). */
export function rgbBytesToOklab(r, g, b) {
  const lr = LIN[r]
  const lg = LIN[g]
  const lb = LIN[b]
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

export function hexToOklab(hex) {
  const [r, g, b] = hexToBytes(hex)
  return rgbBytesToOklab(r, g, b)
}

export function deltaEOk(a, b) {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
}

export function maxChannelDelta(rgbA, rgbB) {
  return Math.max(Math.abs(rgbA[0] - rgbB[0]), Math.abs(rgbA[1] - rgbB[1]), Math.abs(rgbA[2] - rgbB[2]))
}

/**
 * Measures how closely a rendered frame's pixels hit each active pack swatch's exact hex.
 * Uses a fixed-size binary max-heap to find the exact k-th nearest lit pixel (default p0.1%, min 10 px)
 * so one stray noisy pixel cannot fake a pass.
 */
export function measureFrameHexHits(pixels, width, height, swatches, options = {}) {
  const channels = options.channels ?? 4
  const threshold = options.threshold ?? DEFAULT_THRESHOLD
  const quantile = options.quantile ?? DEFAULT_QUANTILE
  const minSamplePixels = options.minSamplePixels ?? MIN_SAMPLE_PIXELS
  const tightTol = options.tightTol ?? TIGHT_TOLERANCE
  const looseTol = options.looseTol ?? LOOSE_TOLERANCE
  const litMinL = options.litMinL ?? LIT_MIN_L

  const totalPixels = width * height
  if (totalPixels <= 0) throw new Error(`Invalid frame size: ${width}x${height}`)

  const labL = new Float32Array(totalPixels)
  const labA = new Float32Array(totalPixels)
  const labB = new Float32Array(totalPixels)
  let litPixels = 0

  for (let p = 0, o = 0; p < totalPixels; p++, o += channels) {
    const lr = LIN[pixels[o]]
    const lg = LIN[pixels[o + 1]]
    const lb = LIN[pixels[o + 2]]
    const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
    const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
    const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
    const okL = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
    labL[p] = okL
    labA[p] = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
    labB[p] = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
    if (okL >= litMinL) litPixels++
  }

  const evalPixels = litPixels > 0 ? litPixels : totalPixels
  const samplePixels = Math.min(evalPixels, Math.max(minSamplePixels, Math.ceil(evalPixels * quantile)))
  const tightSq = tightTol * tightTol
  const looseSq = looseTol * looseTol

  const heapDist = new Float64Array(samplePixels)
  const heapIdx = new Int32Array(samplePixels)

  const results = swatches.map((swatch) => {
    const targetHex = normalizeHex(swatch.hex)
    const targetRgb = hexToBytes(targetHex)
    const [tL, tA, tB] = rgbBytesToOklab(targetRgb[0], targetRgb[1], targetRgb[2])
    const skipDarkBackground = litPixels > 0 && tL >= 0.1

    let minD2 = Infinity
    let bestPixel = 0
    let withinTight = 0
    let withinLoose = 0
    let heapSize = 0

    for (let p = 0; p < totalPixels; p++) {
      const okL = labL[p]
      if (skipDarkBackground && okL < litMinL) continue
      const dL = okL - tL
      const dA = labA[p] - tA
      const dB = labB[p] - tB
      const d2 = dL * dL + dA * dA + dB * dB

      if (d2 < minD2) {
        minD2 = d2
        bestPixel = p
      }
      if (d2 <= looseSq) {
        withinLoose++
        if (d2 <= tightSq) withinTight++
      }

      if (heapSize < samplePixels) {
        let idx = heapSize++
        heapDist[idx] = d2
        heapIdx[idx] = p
        while (idx > 0) {
          const parent = (idx - 1) >> 1
          if (heapDist[parent] >= heapDist[idx]) break
          const td = heapDist[parent]
          const ti = heapIdx[parent]
          heapDist[parent] = heapDist[idx]
          heapIdx[parent] = heapIdx[idx]
          heapDist[idx] = td
          heapIdx[idx] = ti
          idx = parent
        }
      } else if (d2 < heapDist[0]) {
        heapDist[0] = d2
        heapIdx[0] = p
        let idx = 0
        while (true) {
          const left = idx * 2 + 1
          if (left >= samplePixels) break
          const right = left + 1
          const largest = right < samplePixels && heapDist[right] > heapDist[left] ? right : left
          if (heapDist[idx] >= heapDist[largest]) break
          const td = heapDist[idx]
          const ti = heapIdx[idx]
          heapDist[idx] = heapDist[largest]
          heapIdx[idx] = heapIdx[largest]
          heapDist[largest] = td
          heapIdx[largest] = ti
          idx = largest
        }
      }
    }

    const bestOff = bestPixel * channels
    const nearestRgb = [pixels[bestOff], pixels[bestOff + 1], pixels[bestOff + 2]]
    const nearestHex = bytesToHex(nearestRgb[0], nearestRgb[1], nearestRgb[2])
    const minDeltaE = Math.sqrt(minD2)

    const p01Off = heapIdx[0] * channels
    const p01Rgb = [pixels[p01Off], pixels[p01Off + 1], pixels[p01Off + 2]]
    const p01Hex = bytesToHex(p01Rgb[0], p01Rgb[1], p01Rgb[2])
    const p01DeltaE = Math.sqrt(heapDist[0])

    return {
      name: swatch.name,
      hex: targetHex,
      share: swatch.share,
      nearestHex,
      minDeltaE: round4(minDeltaE),
      maxChannelDelta: maxChannelDelta(targetRgb, nearestRgb),
      p01Hex,
      p01DeltaE: round4(p01DeltaE),
      p01MaxChannelDelta: maxChannelDelta(targetRgb, p01Rgb),
      pctWithin04: round2((100 * withinTight) / totalPixels),
      pctWithin08: round2((100 * withinLoose) / totalPixels),
      pass: p01DeltaE <= threshold,
    }
  })

  let worst = null
  for (const s of results) {
    if (!worst || s.p01DeltaE > worst.p01DeltaE) worst = s
  }

  return {
    totalPixels,
    litPixels,
    litFraction: round4(litPixels / totalPixels),
    samplePixels,
    threshold,
    pass: results.every((s) => s.pass),
    worstDeltaE: worst ? worst.p01DeltaE : 0,
    worstSwatch: worst ? worst.name : null,
    swatches: results,
  }
}

const round2 = (v) => Math.round(v * 100) / 100
const round4 = (v) => Math.round(v * 10000) / 10000

export function parseMoods(values) {
  if (!values.length) return [...DEFAULT_MOODS]
  const out = []
  for (const raw of values) {
    const key = raw.toLowerCase()
    const mood = MOOD_ALIASES[key]
    if (!mood) throw new Error(`Unknown mood "${raw}". Expected one of: sunrise, contour, rush (or sunset.merged, contour.merged, rush.split).`)
    if (!out.includes(mood)) out.push(mood)
  }
  return out
}

export function parsePacks(values) {
  if (!values.length) return [...DEFAULT_PACKS]
  const out = []
  for (const raw of values) {
    const id = raw.toLowerCase()
    if (!DEFAULT_PACKS.includes(id)) throw new Error(`Unknown pack "${raw}". Expected one of: ${DEFAULT_PACKS.join(', ')}.`)
    if (!out.includes(id)) out.push(id)
  }
  return out
}

export function parseModes(raw) {
  if (!raw || raw === true) return ['dark', 'light']
  const value = String(raw).toLowerCase()
  if (value === 'dark') return ['dark']
  if (value === 'light') return ['light']
  if (value === 'both') return ['dark', 'light']
  throw new Error(`Unknown --mode "${raw}". Expected dark, light, or both.`)
}

export function parseSeeds(values) {
  if (!values.length) return null
  const out = []
  for (const part of values) {
    const range = /^(\d+)-(\d+)$/.exec(part)
    if (range) {
      const a = Number(range[1])
      const b = Number(range[2])
      if (a < 1 || b < a) throw new Error(`Invalid seed range "${part}".`)
      for (let s = a; s <= b; s++) if (!out.includes(s)) out.push(s)
      continue
    }
    const single = /^(\d+)$/.exec(part)
    if (!single || Number(single[1]) < 1) throw new Error(`Invalid seed "${part}". Expected positive integer or range like 1-4.`)
    const s = Number(single[1])
    if (!out.includes(s)) out.push(s)
  }
  return out
}

export function parseFormatSpec(raw, formatSizes) {
  const input = !raw || raw === true ? DEFAULT_FORMAT : String(raw).trim()
  const normalized = input.replace(/^(\d+)x(\d+)$/i, '$1:$2')
  const matchKey = Object.keys(formatSizes).find((k) => k.toLowerCase() === normalized.toLowerCase())
  if (!matchKey) {
    throw new Error(`Unknown --format "${input}". Expected one of: ${Object.keys(formatSizes).join(', ')}.`)
  }
  const size = formatSizes[matchKey]
  return { id: matchKey, width: size.width, height: size.height, aspect: size.width / size.height }
}

export function renderDimensions(aspect, longEdge = DEFAULT_RENDER_LONG) {
  const safeLong = Math.max(32, Math.round(longEdge))
  if (aspect >= 1) {
    return { width: safeLong, height: Math.max(16, Math.round(safeLong / aspect)) }
  }
  return { width: Math.max(16, Math.round(safeLong * aspect)), height: safeLong }
}

function normalizeColorSlug(name) {
  const slug = String(name).trim().toLowerCase().replace(/\s+/g, '-')
  return COLOR_ALIASES[slug] ?? slug
}

/**
 * Resolves `--mix` into a valid ColorMix for `pack` and `lightMode`.
 * Accepts: "default", "blue-off", "even", "half", multi-color "meta-blue:50,near-black:50",
 * or single-color override "cyan:0.6" / "cyan:60".
 */
export function resolveMixSpec(pack, mixSpec, lightMode, mixMod, lightModeMod) {
  const spec = !mixSpec || mixSpec === true ? 'default' : String(mixSpec).trim()
  let base = null

  if (spec === 'default') {
    base = mixMod.defaultMix(pack)
  } else if (spec === 'blue-off') {
    base = mixMod.setMetaBlue(pack, mixMod.defaultMix(pack), false)
  } else if (spec === 'even') {
    base = mixMod.mixFromShares(
      pack,
      pack.colors.map(() => 1),
    )
  } else if (spec === 'half') {
    const targetName = HALF_COLOR[pack.id]
    const idx = pack.colors.findIndex((c) => c.name === targetName)
    if (idx >= 0) base = mixMod.setShare(pack, mixMod.defaultMix(pack), idx, 0.5)
  } else if (spec.includes(',')) {
    const shares = pack.colors.map(() => 0)
    const seen = new Set()
    for (const part of spec.split(',')) {
      const trimmed = part.trim()
      if (!trimmed) continue
      const colon = trimmed.indexOf(':')
      if (colon < 1) throw new Error(`Invalid --mix entry "${trimmed}". Expected color:share (e.g. meta-blue:50,near-black:50).`)
      const slug = normalizeColorSlug(trimmed.slice(0, colon))
      const rawVal = Number(trimmed.slice(colon + 1))
      const idx = pack.colors.findIndex((c) => normalizeColorSlug(c.name) === slug)
      if (idx < 0) {
        const allowed = pack.colors.map((c) => normalizeColorSlug(c.name)).join(', ')
        throw new Error(`Color "${trimmed.slice(0, colon)}" is not in pack "${pack.id}" (allowed: ${allowed}).`)
      }
      if (seen.has(idx)) throw new Error(`Duplicate color "${trimmed.slice(0, colon)}" in --mix "${spec}".`)
      if (!Number.isFinite(rawVal) || rawVal < 0) throw new Error(`Invalid share "${trimmed.slice(colon + 1)}" in --mix "${spec}".`)
      seen.add(idx)
      shares[idx] = rawVal
    }
    base = mixMod.mixFromShares(pack, shares)
    if (!base) {
      throw new Error(`Invalid --mix "${spec}" for pack "${pack.id}" (needs at least 2 active colors, none over 90%).`)
    }
  } else if (spec.includes(':')) {
    const colon = spec.indexOf(':')
    const slug = normalizeColorSlug(spec.slice(0, colon))
    const rawVal = Number(spec.slice(colon + 1))
    const idx = pack.colors.findIndex((c) => normalizeColorSlug(c.name) === slug)
    if (idx < 0) {
      const allowed = pack.colors.map((c) => normalizeColorSlug(c.name)).join(', ')
      throw new Error(`Color "${spec.slice(0, colon)}" is not in pack "${pack.id}" (allowed: ${allowed}).`)
    }
    if (!Number.isFinite(rawVal) || rawVal < 0) throw new Error(`Invalid share "${spec.slice(colon + 1)}" in --mix "${spec}".`)
    const fraction = rawVal > 1 ? rawVal / 100 : rawVal
    base = mixMod.setShare(pack, mixMod.defaultMix(pack), idx, fraction)
  } else {
    throw new Error(`Unrecognized --mix "${spec}". Use default, blue-off, even, half, or color:share pairs (e.g. meta-blue:50,near-black:50).`)
  }

  if (!base) throw new Error(`Could not resolve --mix "${spec}" for pack "${pack.id}".`)
  return lightMode ? lightModeMod.lightMix(pack, base) : base
}

/** Active pack colors (share > 0) in hue order matching the panel controls. */
export function activeSwatchesForMix(pack, mix, orderedIndices) {
  const indices = orderedIndices ?? pack.colors.map((_, i) => i)
  return indices
    .map((index) => ({ name: pack.colors[index].name, hex: normalizeHex(pack.colors[index].hex), share: mix.shares[index] ?? 0 }))
    .filter((entry) => entry.share > 1e-9)
}

export function buildEvalCases({ moods, packs, modes, seedsOverride, hasLightMode }) {
  const cases = []
  for (const mood of moods) {
    const seeds = seedsOverride ?? DEFAULT_SEEDS[mood] ?? [1, 2]
    for (const mode of modes) {
      for (const packId of packs) {
        if (mode === 'light' && !hasLightMode(packId)) continue
        for (const seed of seeds) {
          const label = SEED_LABELS[mood]?.[seed] ?? null
          cases.push({ mood, packId, mode, seed, seedLabel: label })
        }
      }
    }
  }
  if (!cases.length) {
    throw new Error(`No evaluation frames matched (--mood ${moods.join(',')}, --pack ${packs.join(',')}, --mode ${modes.join(',')}). Note: only primary and atmospheric support light mode.`)
  }
  return cases
}

export function seedDisplay(seed, seedLabel) {
  return seedLabel ? `s${seed} ${seedLabel}` : `s${seed}`
}

export function summarizeFrames(frames, meta) {
  const groups = []
  const byKey = new Map()

  for (const frame of frames) {
    const key = `${frame.mood}|${frame.pack}|${frame.mode}`
    let group = byKey.get(key)
    if (!group) {
      group = {
        key,
        mood: frame.mood,
        moodName: MOOD_NAMES[frame.mood] ?? frame.mood,
        pack: frame.pack,
        packName: frame.packName,
        mode: frame.mode,
        frames: [],
      }
      byKey.set(key, group)
      groups.push(group)
    }
    group.frames.push(frame)
  }

  for (const group of groups) {
    const swatchNames = group.frames[0]?.swatches.map((s) => s.name) ?? []
    group.passedFrames = group.frames.filter((f) => f.pass).length
    group.totalFrames = group.frames.length
    group.pass = group.passedFrames === group.totalFrames
    group.swatchSummary = swatchNames.map((name) => {
      const items = group.frames.map((f) => ({ seed: f.seed, seedLabel: f.seedLabel, swatch: f.swatches.find((s) => s.name === name) })).filter((x) => x.swatch)
      const worst = items.reduce((a, b) => (b.swatch.p01DeltaE > a.swatch.p01DeltaE ? b : a))
      const best = items.reduce((a, b) => (b.swatch.minDeltaE < a.swatch.minDeltaE ? b : a))
      const p01s = items.map((x) => x.swatch.p01DeltaE).sort((a, b) => a - b)
      const medianP01 = p01s[Math.floor((p01s.length - 1) / 2)]
      const passed = items.filter((x) => x.swatch.pass).length
      return {
        name,
        hex: worst.swatch.hex,
        share: worst.swatch.share,
        passed,
        total: items.length,
        pass: passed === items.length,
        bestMinDeltaE: best.swatch.minDeltaE,
        worstMinDeltaE: worst.swatch.minDeltaE,
        medianP01DeltaE: medianP01,
        worstP01DeltaE: worst.swatch.p01DeltaE,
        worstNearestHex: worst.swatch.nearestHex,
        worstP01Hex: worst.swatch.p01Hex,
        worstMaxChannelDelta: worst.swatch.maxChannelDelta,
        worstPctWithin04: worst.swatch.pctWithin04,
        worstPctWithin08: worst.swatch.pctWithin08,
        worstSeed: worst.seed,
        worstSeedLabel: worst.seedLabel,
      }
    })
  }

  const totalFrames = frames.length
  const passedFrames = frames.filter((f) => f.pass).length
  const allSwatches = frames.flatMap((f) => f.swatches)
  const totalSwatches = allSwatches.length
  const passedSwatches = allSwatches.filter((s) => s.pass).length
  const failures = []
  for (const frame of frames) {
    for (const swatch of frame.swatches) {
      if (!swatch.pass) {
        failures.push({
          mood: frame.mood,
          moodName: MOOD_NAMES[frame.mood] ?? frame.mood,
          pack: frame.pack,
          packName: frame.packName,
          mode: frame.mode,
          seed: frame.seed,
          seedLabel: frame.seedLabel,
          swatch: swatch.name,
          targetHex: swatch.hex,
          nearestHex: swatch.nearestHex,
          p01Hex: swatch.p01Hex,
          minDeltaE: swatch.minDeltaE,
          p01DeltaE: swatch.p01DeltaE,
          maxChannelDelta: swatch.maxChannelDelta,
          pctWithin04: swatch.pctWithin04,
          pctWithin08: swatch.pctWithin08,
        })
      }
    }
  }

  return {
    meta,
    totals: {
      totalFrames,
      passedFrames,
      failedFrames: totalFrames - passedFrames,
      totalSwatches,
      passedSwatches,
      failedSwatches: totalSwatches - passedSwatches,
      pass: passedFrames === totalFrames,
    },
    groups,
    failures,
    frames,
  }
}

export function formatTerminalReport(summary) {
  const { meta, totals, groups, failures } = summary
  const lines = []
  lines.push(
    `Hex Eval: ${totals.totalFrames} frames (${meta.format} @ ${meta.renderSize.width}x${meta.renderSize.height}, threshold p0.1% dE <= ${meta.threshold.toFixed(3)}, mix: ${meta.mix})`,
  )
  lines.push('')

  for (const g of groups) {
    const modeLabel = g.mode === 'light' ? 'Light' : 'Dark'
    const status = g.pass ? 'PASS' : 'FAIL'
    const seedsList = g.frames.map((f) => seedDisplay(f.seed, f.seedLabel)).join(', ')
    lines.push(`${g.moodName} · ${g.packName} (${modeLabel}) — ${status} (${g.passedFrames}/${g.totalFrames} frames) [${seedsList}]`)
    lines.push('  Swatch       Share  Target   Nearest  p0.1%    min dE   p0.1% dE  maxCh   <=0.04   <=0.08  Result')
    for (const s of g.swatchSummary) {
      const shareStr = `${Math.round(s.share * 100)}%`.padStart(4)
      const resStr = s.pass ? `PASS (${s.passed}/${s.total})` : `FAIL (${s.passed}/${s.total}, worst ${seedDisplay(s.worstSeed, s.worstSeedLabel)})`
      lines.push(
        `  ${s.name.padEnd(11)}  ${shareStr}   ${s.hex}  ${s.worstNearestHex}  ${s.worstP01Hex}  ${s.worstMinDeltaE.toFixed(4).padStart(6)}   ${s.worstP01DeltaE.toFixed(4).padStart(8)}  ${String(s.worstMaxChannelDelta).padStart(5)}  ${`${s.worstPctWithin04.toFixed(1)}%`.padStart(7)}  ${`${s.worstPctWithin08.toFixed(1)}%`.padStart(7)}  ${resStr}`,
      )
    }
    lines.push('')
  }

  if (failures.length > 0) {
    lines.push(`Failed swatches (${failures.length}):`)
    for (const f of failures) {
      const modeLabel = f.mode === 'light' ? 'Light' : 'Dark'
      lines.push(
        `  - ${f.moodName} ${f.packName} (${modeLabel}) ${seedDisplay(f.seed, f.seedLabel)} · ${f.swatch}: target ${f.targetHex}, nearest ${f.nearestHex} (min dE ${f.minDeltaE.toFixed(4)}, maxCh ${f.maxChannelDelta}), p0.1% ${f.p01Hex} (dE ${f.p01DeltaE.toFixed(4)}), <=0.04 ${f.pctWithin04.toFixed(2)}%`,
      )
    }
    lines.push('')
  }

  lines.push(
    `Result: ${totals.pass ? 'PASS' : 'FAIL'} — ${totals.passedFrames}/${totals.totalFrames} frames passed, ${totals.passedSwatches}/${totals.totalSwatches} active swatch checks passed (${meta.elapsedSeconds.toFixed(1)} s)`,
  )
  return lines.join('\n')
}

export function formatMarkdownSummary(summary) {
  const { meta, totals, groups, failures } = summary
  const lines = [
    '# Hex eval',
    '',
    `- Format: \`${meta.format}\` rendered at \`${meta.renderSize.width}x${meta.renderSize.height}\` (2x supersample)`,
    `- Mix: \`${meta.mix}\``,
    `- Pass rule: \`p0.1% Oklab dE <= ${meta.threshold}\` per active pack color (0% colors excluded; min ${MIN_SAMPLE_PIXELS} lit pixels)`,
    `- Result: **${totals.pass ? 'PASS' : 'FAIL'}** — ${totals.passedFrames}/${totals.totalFrames} frames, ${totals.passedSwatches}/${totals.totalSwatches} active swatch checks (${meta.elapsedSeconds.toFixed(1)} s)`,
    '',
    '## By mood and pack',
    '',
    '| Mood | Pack | Mode | Frames | Worst swatch (worst seed) | Target | Nearest | p0.1% hex | min dE | p0.1% dE | maxCh | <=0.04 | Status |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ]

  for (const g of groups) {
    const worst = g.swatchSummary.reduce((a, b) => (b.worstP01DeltaE > a.worstP01DeltaE ? b : a))
    lines.push(
      `| ${g.moodName} | ${g.packName} | ${g.mode} | ${g.passedFrames}/${g.totalFrames} | ${worst.name} (${seedDisplay(worst.worstSeed, worst.worstSeedLabel)}) | \`${worst.hex}\` | \`${worst.worstNearestHex}\` | \`${worst.worstP01Hex}\` | ${worst.worstMinDeltaE.toFixed(4)} | ${worst.worstP01DeltaE.toFixed(4)} | ${worst.worstMaxChannelDelta} | ${worst.worstPctWithin04.toFixed(1)}% | **${g.pass ? 'PASS' : 'FAIL'}** |`,
    )
  }

  lines.push('', '## Detailed swatch table (worst seed per group)', '')
  for (const g of groups) {
    lines.push(
      `### ${g.moodName} · ${g.packName} (${g.mode}) — ${g.pass ? 'PASS' : 'FAIL'} (${g.passedFrames}/${g.totalFrames})`,
      '',
      '| Swatch | Share | Target | Nearest | p0.1% hex | min dE | median p0.1% dE | worst p0.1% dE | maxCh | <=0.04 | <=0.08 | Pass |',
      '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
    )
    for (const s of g.swatchSummary) {
      lines.push(
        `| ${s.name} | ${Math.round(s.share * 100)}% | \`${s.hex}\` | \`${s.worstNearestHex}\` | \`${s.worstP01Hex}\` | ${s.worstMinDeltaE.toFixed(4)} | ${s.medianP01DeltaE.toFixed(4)} | ${s.worstP01DeltaE.toFixed(4)} | ${s.worstMaxChannelDelta} | ${s.worstPctWithin04.toFixed(1)}% | ${s.worstPctWithin08.toFixed(1)}% | ${s.passed}/${s.total} |`,
      )
    }
    lines.push('')
  }

  if (failures.length > 0) {
    lines.push('## Failures', '')
    for (const f of failures) {
      lines.push(
        `- **${f.moodName} · ${f.packName} (${f.mode}) · ${seedDisplay(f.seed, f.seedLabel)} · ${f.swatch}**: target \`${f.targetHex}\`, nearest \`${f.nearestHex}\` (min dE ${f.minDeltaE.toFixed(4)}, maxCh ${f.maxChannelDelta}), p0.1% \`${f.p01Hex}\` (dE ${f.p01DeltaE.toFixed(4)}), <=0.04 ${f.pctWithin04.toFixed(2)}%`,
      )
    }
    lines.push('')
  }

  return `${lines.join('\n')}\n`
}
