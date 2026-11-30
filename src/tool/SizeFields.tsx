import { useState, type KeyboardEvent } from 'react'
import type { FrameSize } from '@/light'
import { clampSide, readSide } from './customSize'

/** How many pixels ArrowUp and ArrowDown move a side, and with Shift held. */
const ARROW_STEP = 1
const SHIFT_ARROW_STEP = 10

/**
 * The custom size's Width and Height in pixels, under the Format dropdown while Custom size is chosen, each a row like
 * DialKit's text fields. A field takes what was typed on Enter or when it loses focus, as the nearest size the side can
 * be (`readSide`); an empty field, or text that isn't a number, goes back to the side it had. ArrowUp and ArrowDown
 * move a side by a pixel, 10 with Shift. Escape drops what was typed.
 */
export function SizeFields({ size, onChange }: { size: FrameSize; onChange: (size: FrameSize) => void }) {
  return (
    <div className="tool-size">
      <SideField label="Width" value={size.width} other={size.height} onChange={(width) => onChange({ width, height: size.height })} />
      <SideField label="Height" value={size.height} other={size.width} onChange={(height) => onChange({ width: size.width, height })} />
    </div>
  )
}

function SideField({ label, value, other, onChange }: { label: string; value: number; other: number; onChange: (value: number) => void }) {
  // The text being typed, until Enter or leaving the field takes it; null shows the side.
  const [typed, setTyped] = useState<string | null>(null)

  function set(next: number) {
    setTyped(null)
    if (next !== value) onChange(next)
  }

  function take() {
    if (typed !== null) set(readSide(typed, value, other))
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Enter') {
      event.preventDefault()
      take()
    } else if (event.key === 'Escape') {
      event.preventDefault()
      setTyped(null)
    } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
      event.preventDefault()
      const from = typed === null ? value : readSide(typed, value, other)
      const step = (event.shiftKey ? SHIFT_ARROW_STEP : ARROW_STEP) * (event.key === 'ArrowUp' ? 1 : -1)
      set(clampSide(from + step, other))
    }
  }

  return (
    <label className="dialkit-text-control tool-size-row">
      <span className="dialkit-text-label">{label}</span>
      <input
        className="dialkit-text-input"
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        value={typed ?? String(value)}
        onChange={(event) => setTyped(event.target.value)}
        onBlur={take}
        onKeyDown={onKeyDown}
      />
      <span className="tool-size-unit" aria-hidden="true">
        px
      </span>
    </label>
  )
}
