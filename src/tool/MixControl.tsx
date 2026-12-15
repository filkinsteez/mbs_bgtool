import { Slider } from 'dialkit'
import { useLayoutEffect, useRef, type CSSProperties, type KeyboardEvent } from 'react'
import type { ColorPack } from '@/light'
import { canTurnOff, defaultMix, isColorOn, linkMix, MAX_SHARE, MIX_STEP, mixPercents, onSteps, setShare, setStep, stepForKey, stepRange, type ColorMix } from '@/light/color/mix'
import { hueOrder } from '@/light/color/packs'

/** A run of changes to one color: the mix it started from and the last mix it set. */
export interface MixRun {
  index: number
  from: ColorMix
  last: ColorMix
}

const sameMix = (a: ColorMix, b: ColorMix) => a.shares.length === b.shares.length && a.shares.every((share, i) => Math.abs(share - b.shares[i]) < 1e-9)

/**
 * The mix that color `index` at the step nearest `value` gives, every color on whole steps, set from the mix the run of
 * changes to that color started from: so each step of a drag or of keys lands on a mix the preview solved ahead of
 * time (neighbourMixes) and the rounding to whole steps doesn't build up. A change to another color, or a mix changed
 * from elsewhere, starts a new run.
 */
export function runStep(pack: ColorPack, run: MixRun | null, mix: ColorMix, index: number, value: number): { mix: ColorMix; run: MixRun } {
  const from = run && run.index === index && sameMix(run.last, mix) ? run.from : mix
  const next = linkMix(pack, setStep(pack, from, index, value))
  return { mix: next, run: { index, from, last: next } }
}

/**
 * Toggles one color off (0%) or back on at `restore` (or its default share), keeping 5% steps, at least two colors on,
 * every share at most MAX_SHARE (90%), and summing to 100%, in the link's whole-percent form.
 */
export function toggleMixColor(pack: ColorPack, mix: ColorMix, index: number, restore = defaultMix(pack).shares[index]): ColorMix {
  if (isColorOn(mix, index)) {
    if (!canTurnOff(mix, index)) return mix
    const rest = mix.shares.map((share, i) => (i === index ? 0 : share))
    const total = rest.reduce((sum, share) => sum + share, 0)
    if (total <= 0) return mix
    let next: ColorMix = { shares: rest.map((share) => share / total) }
    const most = next.shares.indexOf(Math.max(...next.shares))
    if (next.shares[most] > MAX_SHARE) next = setShare(pack, next, most, MAX_SHARE)
    return linkMix(pack, onSteps(pack, next))
  }
  const [, highest] = stepRange(pack, mix, index)
  const target = Math.min(highest, Math.max(MIX_STEP, restore))
  return linkMix(pack, setStep(pack, mix, index, target))
}

interface MixControlProps {
  pack: ColorPack
  mix: ColorMix
  onChange: (mix: ColorMix) => void
  /** A slider drag starts (true) or ends (false). */
  onDragging?: (dragging: boolean) => void
  /** The pack color whose row is greyed out and can't be changed: in light mode White or Ice, the ground, which counts as no color. */
  disabled?: number
}

/**
 * The color percentages in step 1: one DialKit slider per pack color in hue order, labeled with the color's name and
 * swatch, from 0 to 100% in steps of 5% (MIX_STEP), with its share in whole percents. A drag, a click or an arrow key
 * sets the color to a step; the others share the rest in their ratios, rounded to whole steps, so every percentage is a
 * multiple of 5 and they always add up to 100 (runStep). An old link's mix may sit between steps until a slider moves.
 * 0% is off; at least two colors stay on, so the last two stop a step or more above it. The `disabled` color's row
 * stays in its place, greyed out, and takes no drags, clicks or keys, so the rows don't move when light mode turns on;
 * its share stays as it is (0% in light mode). At the right of each row a switch turns the color off and on: off is 0%,
 * on brings back the share it had when switched off or its default share, stopping at two active colors so at least two
 * colors stay on and none exceeds 90%.
 */
export function MixControl({ pack, mix, onChange, onDragging, disabled }: MixControlProps) {
  const rowsRef = useRef<HTMLDivElement>(null)
  const draggingRef = useRef(false)
  const runRef = useRef<MixRun | null>(null)
  /** The share each color had when its switch turned it off, by pack and color. */
  const sharesRef = useRef<Record<string, number>>({})
  const percents = mixPercents(pack, mix)
  const order = hueOrder(pack)
  const step = Math.round(MIX_STEP * 100)

  function setColor(index: number, value: number) {
    if (index === disabled) return
    const { mix: next, run } = runStep(pack, runRef.current, mix, index, value)
    runRef.current = run
    if (!sameMix(next, mix)) onChange(next)
  }

  function toggle(index: number) {
    if (index === disabled) return
    const on = isColorOn(mix, index)
    if (on && !canTurnOff(mix, index)) return
    const key = `${pack.id}:${index}`
    if (on) sharesRef.current[key] = mix.shares[index]
    const next = toggleMixColor(pack, mix, index, sharesRef.current[key] ?? defaultMix(pack).shares[index])
    runRef.current = null
    if (!sameMix(next, mix)) onChange(next)
  }

  function dragging(on: boolean) {
    if (draggingRef.current === on) return
    draggingRef.current = on
    onDragging?.(on)
  }

  function handleKey(event: KeyboardEvent<HTMLDivElement>, index: number) {
    if (index === disabled || event.altKey || event.ctrlKey || event.metaKey) return
    const next = stepForKey(pack, mix, index, event.key)
    if (next === null) return
    event.preventDefault()
    setColor(index, next)
  }

  // DialKit's sliders take no focus or keys of their own; as usePanelAccess does for the panel's other sliders, each
  // track gets a slider's tab stop and values. The disabled color's track is skipped by Tab.
  useLayoutEffect(() => {
    const tracks = rowsRef.current?.querySelectorAll<HTMLElement>('.dialkit-slider') ?? []
    tracks.forEach((track, row) => {
      const index = order[row]
      if (index === undefined) return
      const [lowest, highest] = stepRange(pack, mix, index)
      track.setAttribute('tabindex', index === disabled ? '-1' : '0')
      track.toggleAttribute('aria-disabled', index === disabled)
      track.setAttribute('role', 'slider')
      track.setAttribute('aria-label', pack.colors[index].name)
      track.setAttribute('aria-valuemin', String(Math.round(lowest * 100)))
      track.setAttribute('aria-valuemax', String(Math.round(highest * 100)))
      track.setAttribute('aria-valuenow', String(percents[index]))
      track.setAttribute('aria-valuetext', `${percents[index]}%`)
    })
  })

  return (
    <div ref={rowsRef} className="tool-mix">
      {order.map((index) => {
        const color = pack.colors[index]
        const on = isColorOn(mix, index)
        return (
          <div key={color.hex} className="tool-mix-row" style={{ '--mix-color': color.hex } as CSSProperties} data-off={on ? undefined : ''} data-disabled={index === disabled ? '' : undefined}>
            <div
              className="tool-mix-slider"
              onKeyDown={(event) => handleKey(event, index)}
              onPointerDown={() => dragging(true)}
              onPointerUp={() => dragging(false)}
              onPointerCancel={() => dragging(false)}
              onLostPointerCapture={() => dragging(false)}
            >
              <Slider label={color.name} value={percents[index]} min={0} max={100} step={step} onChange={(value) => setColor(index, value / 100)} />
            </div>
            <button
              type="button"
              className="tool-mix-switch"
              role="switch"
              aria-checked={on}
              aria-label={color.name}
              disabled={index === disabled || (on && !canTurnOff(mix, index))}
              onClick={() => toggle(index)}
            />
          </div>
        )
      })}
    </div>
  )
}
