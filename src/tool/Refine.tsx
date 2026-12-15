import { useId, useState, type ReactNode } from 'react'

/** DialKit's chevron, as its selects and the step titles draw it. */
const CHEVRON = 'M6 9.5L12 15.5L18 9.5'

/**
 * A disclosure row reading "Adjust the color mix" that shows and hides the color sliders and per-color switches
 * underneath the Color mix circles (ported from thisistoga/mbs_bgtool-TC). Shut when the page loads, and keeps its
 * open/shut state across pack and mix changes.
 */
export function Refine({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const bodyId = useId()
  return (
    <div className="tool-refine">
      <button type="button" className="tool-refine-toggle" aria-expanded={open} aria-controls={bodyId} onClick={() => setOpen((before) => !before)}>
        Adjust the color mix
        <svg className="tool-step-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={CHEVRON} />
        </svg>
      </button>
      <div id={bodyId} className="tool-refine-body" hidden={!open}>
        {open && children}
      </div>
    </div>
  )
}
