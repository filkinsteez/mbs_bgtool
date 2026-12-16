import { ControlRenderer, DialStore, type ControlMeta, type DialValue } from 'dialkit'
import { Fragment, useCallback, useId, useState, useSyncExternalStore, type ReactNode } from 'react'

/** DialKit's chevron, as its selects draw it. */
const CHEVRON = 'M6 9.5L12 15.5L18 9.5'

const NO_VALUES: Record<string, DialValue> = {}
const subscribePanels = (onChange: () => void) => DialStore.subscribeGlobal(onChange)
const noPanel = () => undefined

/** The tool's own markup in the panel, placed at a DialKit control. */
export interface PanelSlot {
  /**
   * Every path the control can have: when its path changes with the config, the panel holds the old one for a
   * render, and a slot that misses it would move controls into the next group and rebuild them all. A slot whose paths
   * no control has sits right after the slot before it.
   */
  paths: readonly string[]
  node: ReactNode
  /** Shown instead of the control; otherwise after it. The control's value stays in the panel store. */
  replace?: boolean
  /**
   * The card the slot sits in: one surface with its controls inside it. Neighbouring slots with the same card share
   * it, and the DialKit controls after a slot, up to the next slot, sit in the slot's card too.
   */
  card?: string
  /**
   * The title of the numbered step the slot starts ("1. Pick a color pack"), shown above the slot's card. The cards
   * and controls after it, up to the next slot with a step, are in the step.
   */
  step?: string
}

/** DialKit's controls from index `from` up to `to`, or a slot with its control when the slot doesn't replace it. */
export type PanelPart = { key: string } & ({ from: number; to: number } | { slot: number; control?: number })

/** A card and the parts in it, or one part in no card. */
export interface PanelBlock {
  key: string
  card?: string
  parts: PanelPart[]
}

/**
 * The panel in order: the DialKit controls before each slot, the slot, and the controls after the last slot, in their
 * cards. The blocks, parts and keys follow from the slots alone, so a control that changes its path or comes and goes
 * (the mood control, Density) never moves a part to another place in the tree, where React would rebuild it.
 */
export function panelLayout(paths: readonly string[], slots: readonly Omit<PanelSlot, 'node'>[]): PanelBlock[] {
  const blocks: PanelBlock[] = []
  const add = (part: PanelPart, card: string | undefined) => {
    const last = blocks.at(-1)
    if (card !== undefined && last?.card === card) last.parts.push(part)
    else blocks.push({ key: card === undefined ? part.key : `card-${part.key}`, card, parts: [part] })
  }
  let from = 0
  let card: string | undefined
  for (const [index, slot] of slots.entries()) {
    const at = paths.findIndex((path, i) => i >= from && slot.paths.includes(path))
    add({ key: `controls-${index}`, from, to: at === -1 ? from : at }, card)
    add({ key: `slot-${index}`, slot: index, control: at === -1 || slot.replace ? undefined : at }, slot.card)
    card = slot.card
    if (at !== -1) from = at + 1
  }
  add({ key: 'controls-last', from, to: paths.length }, card)
  return blocks
}

/** A numbered step and its blocks, or the blocks before the first step (no title). */
export interface PanelStep {
  key: string
  title?: string
  blocks: PanelBlock[]
}

/**
 * The blocks in their steps: a block holding a slot with a step starts that step, and the blocks after it, up to the
 * next such block, are in it. Keys follow from the slots, so the steps keep their place in the tree as controls come
 * and go.
 */
export function panelSteps(blocks: readonly PanelBlock[], slots: readonly Omit<PanelSlot, 'node'>[]): PanelStep[] {
  const steps: PanelStep[] = []
  for (const block of blocks) {
    const starts = block.parts.find((part) => 'slot' in part && slots[part.slot].step !== undefined)
    if (starts && 'slot' in starts) steps.push({ key: `step-${starts.slot}`, title: slots[starts.slot].step, blocks: [block] })
    else if (steps.length > 0) steps[steps.length - 1].blocks.push(block)
    else steps.push({ key: 'step-none', blocks: [block] })
  }
  return steps
}

/**
 * A numbered step's title: a button that folds the step open and shut (owner, 2026-11-17: "can we make the numbered
 * sections expandable/collapsable/?"), with DialKit's chevron at its right, turned to the side while the step is shut.
 */
export function StepTitle({ id, bodyId, title, open, onToggle }: { id: string; bodyId: string; title: string; open: boolean; onToggle: () => void }) {
  return (
    <h2 id={id} className="tool-step-title">
      <button type="button" className="tool-step-toggle" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
        {title}
        <svg
          className="tool-step-chevron"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d={CHEVRON} />
        </svg>
      </button>
    </h2>
  )
}

/** The controls with the label `labels` gives for their path, where it gives one, instead of DialKit's label from the key. */
export function withLabels(controls: readonly ControlMeta[], labels: Readonly<Record<string, string>>): ControlMeta[] {
  return controls.map((control) => (Object.hasOwn(labels, control.path) ? { ...control, label: labels[control.path] } : control))
}

/**
 * DialKit's inline panel without its title and toolbar (versions, copy JSON):
 * the markup of DialKit's inline root folder minus its header, around DialKit's
 * controls for a registered panel, with each slot's markup at its control.
 * Slots go in the order of their controls. Renders nothing until the panel registers.
 */
export function ToolPanel({
  panelId,
  slots,
  labels = {},
}: {
  panelId: string
  slots: readonly PanelSlot[]
  /** Shown label by control path, for a label DialKit can't make from the key. */
  labels?: Readonly<Record<string, string>>
}) {
  const panel = useSyncExternalStore(subscribePanels, () => DialStore.getPanel(panelId), noPanel)
  const subscribeValues = useCallback((onChange: () => void) => DialStore.subscribe(panelId, onChange), [panelId])
  const values = useSyncExternalStore(subscribeValues, () => DialStore.getValues(panelId), () => NO_VALUES)
  const titleId = useId()
  // The steps folded shut, by step key. Every step is open when the page loads.
  const [shut, setShut] = useState<ReadonlySet<string>>(() => new Set())
  const toggleStep = (key: string) =>
    setShut((before) => {
      const next = new Set(before)
      if (!next.delete(key)) next.add(key)
      return next
    })
  if (!panel) return null
  const controls = (from: number, to: number) => withLabels(panel.controls.slice(from, to), labels)
  const renderPart = (part: PanelPart) =>
    'slot' in part ? (
      <Fragment key={part.key}>
        {part.control === undefined ? null : <ControlRenderer panelId={panelId} controls={controls(part.control, part.control + 1)} values={values} />}
        {slots[part.slot].node}
      </Fragment>
    ) : (
      <ControlRenderer key={part.key} panelId={panelId} controls={controls(part.from, part.to)} values={values} />
    )
  const renderBlock = (block: PanelBlock) =>
    block.card === undefined ? (
      <Fragment key={block.key}>{block.parts.map(renderPart)}</Fragment>
    ) : (
      <div key={block.key} className="tool-card" data-card={block.card}>
        {block.parts.map(renderPart)}
      </div>
    )
  const steps = panelSteps(panelLayout(panel.controls.map((control) => control.path), slots), slots)
  return (
    <div className="dialkit-root" data-mode="inline" data-theme="dark">
      <div className="dialkit-panel" data-mode="inline">
        <div className="dialkit-panel-wrapper">
          <div className="dialkit-panel-inner dialkit-panel-inline">
            <div className="dialkit-folder dialkit-folder-root">
              <div className="dialkit-folder-content">
                <div className="dialkit-folder-inner">
                  {steps.map((step) =>
                    step.title === undefined ? (
                      <Fragment key={step.key}>{step.blocks.map(renderBlock)}</Fragment>
                    ) : (
                      <div
                        key={step.key}
                        className="tool-step"
                        role="group"
                        aria-labelledby={`${titleId}-${step.key}`}
                        data-shut={shut.has(step.key) || undefined}
                      >
                        <StepTitle
                          id={`${titleId}-${step.key}`}
                          bodyId={`${titleId}-${step.key}-body`}
                          title={step.title}
                          open={!shut.has(step.key)}
                          onToggle={() => toggleStep(step.key)}
                        />
                        <div id={`${titleId}-${step.key}-body`} className="tool-step-body" hidden={shut.has(step.key)}>
                          {step.blocks.map(renderBlock)}
                        </div>
                      </div>
                    ),
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
