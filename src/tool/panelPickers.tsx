import type { ReactNode } from 'react'
import { getPack, type MoodId, type PackId } from '@/light'
import type { ColorMix } from '@/light/color/mix'
import { hueOrder } from '@/light/color/packs'
import { isOptionDisabled, optionMix, optionNames, PAIR_PATH, shownOption } from './colorPairs'
import { MOOD_OPTIONS, PACK_DIAL_KEY, PACK_OPTIONS } from './dialConfig'
import { FILTER_DIAL_KEY, FILTER_OPTIONS, type FilterChoice } from './filterControl'
import { InfoTip } from './InfoTip'
import { CHOICE_PATH, CHOICE_TITLES, MOOD_CHOICES, type MoodChoice } from './moodChoices'
import { choicePicture, moodPicture } from './panelPictures'
import { TilePicker } from './TilePicker'

/** The documentation the Colors card's info icon links to; while it is empty, the tip's text is not a link. */
export const COLORS_DOC_URL = ''

/** The Colors card's info tip, which becomes the documentation link once `COLORS_DOC_URL` is set (owner, 2026-11-12). */
export const COLORS_INFO = 'documentation link here'

/** A fixed picture of the option. */
function Picture({ src }: { src: string }) {
  return <span className="tool-tile-picture" style={{ backgroundImage: `url(${src})` }} />
}

/** A shape or icon with the option's name under it. */
function Mark({ label, children }: { label: string; children: ReactNode }) {
  return (
    <span className="tool-tile-mark">
      {children}
      <span className="tool-tile-label">{label}</span>
    </span>
  )
}

export function MoodPicker({ value, onChange }: { value: MoodId; onChange: (mood: MoodId) => void }) {
  return (
    <TilePicker
      label="Mood"
      path="mood"
      kind="picture"
      options={MOOD_OPTIONS}
      value={value}
      onChange={onChange}
      tile={(option) => <Picture src={moodPicture(option.value)} />}
    />
  )
}

/**
 * The mood's picture options under the Mood tiles, each a picture of what it sets; nothing in Rush. No tile is ringed
 * while the picture shows none of them (`shownChoice`). Laid out in a single row so Step 4 stays visible without
 * scrolling at 1440x900.
 */
export function ChoicePicker({ mood, value, onChange }: { mood: MoodId; value: MoodChoice | null; onChange: (choice: MoodChoice) => void }) {
  const choices = MOOD_CHOICES[mood]
  const title = CHOICE_TITLES[mood]
  if (!choices || !title) return null
  const indexOf = (name: string) => choices.findIndex((choice) => choice.name === name)
  return (
    <TilePicker
      label={title}
      path={CHOICE_PATH}
      kind="picture"
      options={choices.map((choice) => ({ value: choice.name, label: choice.name }))}
      value={value?.name ?? null}
      onChange={(name) => onChange(choices[indexOf(name)])}
      tile={(option) => <Picture src={choicePicture(mood, indexOf(option.value))} />}
    />
  )
}

/**
 * Each pack as a full-width rounded pill bar directly under Step 1's title (owner, 2026-12-16): stacked in one column
 * in order Primary, Atmospheric, Elemental, Bold, with no card surface and no "Colors" heading. Meta Blue leads on the
 * left of every pill strip, followed by the pack's remaining colors in hue order; rendering and sliders keep HUE_ORDER.
 */
export function PackPicker({ value, onChange }: { value: PackId; onChange: (pack: PackId) => void }) {
  return (
    <TilePicker
      label="Colors"
      untitled
      path={PACK_DIAL_KEY}
      kind="swatch"
      stacked
      options={PACK_OPTIONS}
      value={value}
      onChange={onChange}
      tile={(option) => {
        const pack = getPack(option.value)
        const order = hueOrder(pack)
        const blue = order.find((index) => pack.colors[index].name === 'Meta Blue')
        return (blue === undefined ? order : [blue, ...order.filter((index) => index !== blue)]).map((index) => (
          <span key={pack.colors[index].hex} style={{ background: pack.colors[index].hex }} />
        ))
      }}
    />
  )
}

/**
 * A circle's fill in equal parts, one for each color: two halves side by side, the first at the left, and for three or
 * more colors wedges from the center, the first at the top and the rest clockwise.
 */
export function circleFill(hexes: readonly string[]): string {
  const part = 100 / hexes.length
  const stops = hexes.map((hex, index) => `${hex} ${index * part}% ${(index + 1) * part}%`).join(', ')
  return `conic-gradient(from ${hexes.length === 2 ? 180 : -180 / hexes.length}deg, ${stops})`
}

/**
 * Premade color mixes at the top of Step 1's Color mix card: centered "Color mix" title with the info icon right-aligned
 * on the same row, followed by three split circles to a row (`circleFill`), one part per active color in Saffron hue
 * order, with the name centered under each circle. In Light mode, mixes that depend on White or Ice stay in place
 * disabled so the grid never jumps.
 */
export function PairPicker({ pack: packId, mix, light = false, onChange }: { pack: PackId; mix: ColorMix; light?: boolean; onChange: (mix: ColorMix) => void }) {
  const pack = getPack(packId)
  const options = optionNames(packId).map((name) => ({ value: name, label: name, disabled: isOptionDisabled(packId, name, light) }))
  return (
    <TilePicker
      label="Color mix"
      path={PAIR_PATH}
      kind="dot"
      columns={3}
      info={<InfoTip label="About colors" text={COLORS_INFO} href={COLORS_DOC_URL} />}
      options={options}
      value={shownOption(packId, mix, light)}
      onChange={(name) => onChange(optionMix(packId, name))}
      tile={(option) => {
        const shares = optionMix(packId, option.value, light && !option.disabled).shares
        return <span style={{ background: circleFill(hueOrder(pack).filter((index) => shares[index] > 0).map((index) => pack.colors[index].hex)) }} />
      }}
    />
  )
}

/** Grain's specks: x, y and radius in the icon's 20-unit box. */
const GRAIN_DOTS = [
  [3.5, 4.5, 1.2],
  [9, 3, 1],
  [15.5, 4, 1.3],
  [6.5, 9, 1.1],
  [12.5, 8, 1.2],
  [17, 11, 1],
  [3, 13.5, 1.1],
  [9.5, 13, 1.3],
  [14.5, 15, 1.1],
  [6, 17.5, 1],
  [11.5, 18, 1.1],
  [17.5, 17.5, 1.2],
] as const

/** Pixel's cells: a 3 by 3 mosaic that fades from the top left. */
const PIXEL_CELLS = [0, 1, 2].flatMap((row) => [0, 1, 2].map((col) => ({ x: col * 7.25, y: row * 7.25, opacity: 1 - (row + col) * 0.2 })))

/** The filters' icons, in the tile's text color. */
const FILTER_ICONS: Readonly<Record<FilterChoice, ReactNode>> = {
  none: (
    <>
      <circle cx="10" cy="10" r="8" />
      <path d="M4.3 4.3 15.7 15.7" />
    </>
  ),
  grain: GRAIN_DOTS.map(([x, y, r]) => <circle key={`${x} ${y}`} className="tool-tile-fill" cx={x} cy={y} r={r} />),
  pixel: PIXEL_CELLS.map(({ x, y, opacity }) => (
    <rect key={`${x} ${y}`} className="tool-tile-fill" x={x} y={y} width="5.5" height="5.5" rx="1" fillOpacity={opacity} />
  )),
}

export function FilterPicker({ value, onChange }: { value: FilterChoice; onChange: (filter: FilterChoice) => void }) {
  return (
    <TilePicker
      label="Filter"
      path={FILTER_DIAL_KEY}
      kind="icon"
      options={FILTER_OPTIONS}
      value={value}
      onChange={onChange}
      tile={(option) => (
        <Mark label={option.label}>
          <svg className="tool-tile-icon" viewBox="0 0 20 20" aria-hidden="true">
            {FILTER_ICONS[option.value]}
          </svg>
        </Mark>
      )}
    />
  )
}
