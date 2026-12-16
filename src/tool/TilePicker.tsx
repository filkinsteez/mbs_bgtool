import { useRef, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react'

export interface TileOption<T extends string> {
  value: T
  label: string
  disabled?: boolean
}

/**
 * What the tiles show, which sets their size in tool.css: color strips or pictures with the option's name under them,
 * icons (the filters' marks) in buttons that share the row evenly, with the name inside, or dots: a circle of the
 * option's colors with its name centered under it.
 */
export type TileKind = 'swatch' | 'picture' | 'icon' | 'dot'

/**
 * The option an arrow, Home or End key moves to from `index` of `count`, or null for other keys. Arrows wrap around.
 * In rows of `columns`, Up and Down move to the same column in the row above or below; in one row they go to the
 * previous and next option, as Left and Right do.
 */
export function optionForKey(key: string, index: number, count: number, columns = count): number | null {
  const last = count - 1
  switch (key) {
    case 'ArrowDown':
      if (columns < count) return index + columns <= last ? index + columns : index % columns
      return index === last ? 0 : index + 1
    case 'ArrowRight':
      return index === last ? 0 : index + 1
    case 'ArrowUp':
      if (columns < count) return index - columns >= 0 ? index - columns : (index % columns) + columns * Math.floor((last - (index % columns)) / columns)
      return index === 0 ? last : index - 1
    case 'ArrowLeft':
      return index === 0 ? last : index - 1
    case 'Home':
      return 0
    case 'End':
      return last
    default:
      return null
  }
}

/**
 * The next enabled option an arrow, Home or End key moves to, skipping any disabled options. Returns null for other
 * keys or when no option is enabled.
 */
export function enabledOptionForKey<T extends string>(
  key: string,
  index: number,
  options: readonly TileOption<T>[],
  columns = options.length,
): number | null {
  const count = options.length
  if (count === 0) return null
  if (key === 'Home') {
    const first = options.findIndex((option) => !option.disabled)
    return first === -1 ? null : first
  }
  if (key === 'End') {
    for (let i = count - 1; i >= 0; i--) {
      if (!options[i].disabled) return i
    }
    return null
  }
  const initial = optionForKey(key, index, count, columns)
  if (initial === null) return null
  if (!options[initial].disabled) return initial
  let cursor = initial
  for (let steps = 0; steps < count; steps++) {
    const next = optionForKey(key, cursor, count, columns)
    if (next !== null && !options[next].disabled) return next
    cursor = next ?? cursor
    if (cursor === index) break
  }
  const fallbackKey = key === 'ArrowUp' || key === 'ArrowLeft' ? 'ArrowLeft' : 'ArrowRight'
  cursor = initial
  for (let steps = 0; steps < count; steps++) {
    const next = optionForKey(fallbackKey, cursor, count, columns)
    if (next !== null && !options[next].disabled) return next
    cursor = next ?? cursor
  }
  return null
}

interface TilePickerProps<T extends string> {
  label: string
  /**
   * The choice's panel key, set as `data-dial-path` on the tile Tab reaches so focus finds it again when the tiles are
   * rebuilt (panelAccess) and page checks can focus it, as with DialKit's controls.
   */
  path: string
  kind: TileKind
  options: readonly TileOption<T>[]
  /** The chosen option; null when the picture shows none of them, and then no tile is ringed. */
  value: T | null
  onChange: (value: T) => void
  tile: (option: TileOption<T>) => ReactNode
  /** An info icon at the right end of the title row (InfoTip). */
  info?: ReactNode
  /** Tiles per row; all of them in one row when left out. */
  columns?: number
  /** One full-width tile per row (the Step 1 color pack pills). */
  stacked?: boolean
  /** A thin line over the group, between it and the group before it in the same card. */
  divided?: boolean
  /** No visible title row: the label only names the radiogroup for screen readers. */
  untitled?: boolean
}

/**
 * A panel choice drawn as rows of named tiles, the chosen one ringed. A radio group: the arrow keys move the choice,
 * and Tab reaches the chosen tile only, or the first enabled tile while none is chosen.
 */
export function TilePicker<T extends string>({
  label,
  path,
  kind,
  options,
  value,
  onChange,
  tile,
  info,
  columns: perRow,
  stacked,
  divided,
  untitled,
}: TilePickerProps<T>) {
  const columns = stacked ? 1 : (perRow ?? options.length)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const chosen = options.find((option) => option.value === value && !option.disabled)
  const reached = chosen ?? options.find((option) => !option.disabled) ?? options[0]

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const next = enabledOptionForKey(event.key, index, options, columns)
    if (next === null) return
    event.preventDefault()
    if (next !== index || options[next] !== chosen) onChange(options[next].value)
    buttons.current[next]?.focus()
  }

  return (
    <div
      className="tool-tiles"
      data-kind={kind}
      data-stacked={stacked || undefined}
      data-divided={divided || undefined}
      role="radiogroup"
      aria-label={label}
    >
      {!untitled && (
        <div className="tool-tiles-head">
          <span className="dialkit-select-label" aria-hidden="true">
            {label}
          </span>
          {info}
        </div>
      )}
      <div className="tool-tiles-options" style={{ '--tile-columns': columns } as CSSProperties}>
        {options.map((option, index) => (
          <button
            key={option.value}
            ref={(element) => void (buttons.current[index] = element)}
            type="button"
            role="radio"
            className="tool-tile"
            disabled={option.disabled}
            aria-disabled={option.disabled || undefined}
            data-disabled={option.disabled ? '' : undefined}
            aria-checked={option === chosen}
            aria-label={option.label}
            tabIndex={!option.disabled && option === reached ? 0 : -1}
            data-dial-path={!option.disabled && option === reached ? path : undefined}
            onClick={() => {
              if (!option.disabled) onChange(option.value)
            }}
            onKeyDown={(event) => handleKeyDown(event, index)}
          >
            <span className="tool-tile-face">{tile(option)}</span>
            {kind !== 'icon' && <span className="tool-tile-label">{option.label}</span>}
          </button>
        ))}
      </div>
    </div>
  )
}
