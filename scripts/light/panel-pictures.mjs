// Renders the small pictures on the tool panel's Mood buttons and on the options under them (MOOD_CHOICES) into
// public/panel/ (Filter and Format show icons and shapes drawn in the page). A mood's picture shows its one look
// (MOOD_LOOKS) and an option's shows its seed and line, in one pack as the tool draws them: the design in
// COLOR_DESIGN_PACK, colored by the color stage with the pack at its default mix, at the tool's fixed controls. The
// panel shows the same pictures whichever pack is picked, and they are not live. Run again after a look changes a lot
// or an option changes:
//   node scripts/light/panel-pictures.mjs [--out public/panel] [--seed n] [--sheet file.jpg]
// --seed renders the mood pictures at that seed (to compare seeds); --sheet also writes a contact sheet of the results.
import { mkdir } from 'node:fs/promises'
import path from 'node:path'
import sharp from 'sharp'
import { startHarness } from './lib/harness.mjs'
import { raw } from './lib/images.mjs'

/** Pictures: 16:9, drawn at 2x and saved at this size. */
const LOOK_SIZE = { width: 384, height: 216 }
/** The pack every picture is drawn in (owner, 2026-11-06). */
const PACK_ID = 'atmospheric'
/** The moods the panel shows. */
const MOODS = ['sunset', 'contour', 'rush']
/** The seed each mood picture uses, by look; 1 if not listed. */
const SEEDS = {
  'sunset.merged': 1,
  'contour.merged': 1,
  'rush.split': 1,
}

const argv = process.argv.slice(2)
const option = (name, fallback) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : fallback)
const outDir = path.resolve(option('--out', 'public/panel'))
const seedOverride = option('--seed', null)
const sheetFile = option('--sheet', null)

await mkdir(outDir, { recursive: true })
const harness = await startHarness()
const written = []
try {
  const { PACKS } = await harness.ssr('/src/light/color/packs.ts')
  const { MOOD_LOOKS } = await harness.ssr('/src/tool/state.ts')
  const { MOOD_CHOICES } = await harness.ssr('/src/tool/moodChoices.ts')
  const { choicePicture, moodPicture } = await harness.ssr('/src/tool/panelPictures.ts')
  const { buildScene, clampDrag, toolControls } = await harness.ssr('/src/tool/controls.ts')
  const { withFilter } = await harness.ssr('/src/tool/filterControl.ts')
  const { COLOR_DESIGN_PACK, withColorMix } = await harness.ssr('/src/light/color/stage.ts')
  const { defaultMix } = await harness.ssr('/src/light/color/mix.ts')
  const pack = PACKS.find((p) => p.id === PACK_ID)
  const design = PACKS.find((p) => p.id === COLOR_DESIGN_PACK)
  const pictures = [
    ...MOODS.map((mood) => {
      const look = MOOD_LOOKS[mood]
      const seed = seedOverride ? Number(seedOverride) : (SEEDS[look] ?? 1)
      return { look, seed, src: moodPicture(mood), label: `${look} ${pack.id} s${seed}` }
    }),
    ...MOODS.flatMap((mood) =>
      (MOOD_CHOICES[mood] ?? []).map((choice, index) => ({
        look: MOOD_LOOKS[mood],
        seed: choice.seed,
        drag: choice.drag && clampDrag(choice.drag),
        src: choicePicture(mood, index),
        label: `${MOOD_LOOKS[mood]} ${choice.name} s${choice.seed}`,
      })),
    ),
  ]
  for (const { look, seed, drag, src, label } of pictures) {
    const built = buildScene(look, design, seed, toolControls(look, design, seed, 16 / 9, drag), 16 / 9)
    const scene = withFilter(withColorMix(built, pack, defaultMix(pack)), { filter: 'none', strength: 0 })
    const image = await harness.render({ scene, ...LOOK_SIZE, supersample: 2 })
    const file = path.join(outDir, path.basename(src))
    await raw(image).webp({ quality: 82 }).toFile(file)
    written.push({ file, label })
  }
} finally {
  await harness.close()
}
for (const { file } of written) console.log(path.relative(process.cwd(), file))

if (sheetFile) {
  const cols = MOODS.length
  const tileW = 192
  const tileH = 108
  const label = 18
  const rows = Math.ceil(written.length / cols)
  const composites = []
  for (const [i, { file, label: text }] of written.entries()) {
    const left = (i % cols) * (tileW + 6)
    const top = Math.floor(i / cols) * (tileH + label + 6)
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tileW}" height="${label}"><text x="2" y="13" font-family="Helvetica" font-size="12" fill="#ccc">${text}</text></svg>`
    composites.push({ input: Buffer.from(svg), left, top })
    composites.push({ input: await sharp(file).resize(tileW, tileH, { fit: 'cover' }).toBuffer(), left, top: top + label })
  }
  await sharp({ create: { width: cols * (tileW + 6) - 6, height: rows * (tileH + label + 6) - 6, channels: 3, background: '#161616' } })
    .composite(composites)
    .jpeg({ quality: 88 })
    .toFile(path.resolve(sheetFile))
  console.log(sheetFile)
}
