'use client'

import '@/styles/dialkit.css'
import '@/styles/dial-panel.css'
import '@/styles/tool.css'
import { DialStore, useDialKitController } from 'dialkit'
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { frameAspect, getPack, isPackId, type PackId } from '@/light'
import { lightGroundIndex } from '@/light/color/lightMode'
import { COLOR_DESIGN_PACK } from '@/light/color/stage'
import { PAIR_PATH, startMix } from './colorPairs'
import { clampDrag, keepsLine, type LightDrag } from './controls'
import { clampSize, sizeName } from './customSize'
import {
  buildDialConfig,
  MIX_DIAL_KEY,
  mixPanelValue,
  PACK_DIAL_KEY,
  PANEL_ID,
  PANEL_NAME,
  panelLabels,
  panelMix,
  readToolState,
  SEED_DIAL_KEY,
  SIZE_DIAL_KEY,
} from './dialConfig'
import { exportImage, exportRequest } from './exportImage'
import { FILTER_DIAL_KEY, readChoice } from './filterControl'
import { panelAccessFor, usePanelAccess } from './panelAccess'
import { HistoryStrip } from './history/HistoryStrip'
import { applyPanelValues, panelValues } from './history/panelValues'
import { useHistory } from './history/useHistory'
import { fullPanelMix, groundShareOf, rememberGround } from './lightToggle'
import { MixControl } from './MixControl'
import { VideoExportRow } from './MotionControls'
import { FormatPicker } from './FormatPicker'
import { motionLine, SHOW_MOTION } from './motion'
import { timelineKey } from './motionTimeline'
import { CHOICE_PATH, shownChoice, type MoodChoice } from './moodChoices'
import { ChoicePicker, FilterPicker, MoodPicker, PackPicker, PairPicker } from './panelPickers'
import { Preview } from './Preview'
import { Refine } from './Refine'
import { copyText, LINK_COPIED, LINK_NOT_COPIED, shareLink } from './share'
import { SizeFields } from './SizeFields'
import {
  allowsMoodDrag,
  customMix,
  DEFAULT_STATE,
  frameSize,
  isMoodId,
  openingState,
  parseQuery,
  randomSeed,
  readSeed,
  sceneLook,
  seedForMood,
  toQuery,
  type FormatChoice,
  type SearchParams,
  type ToolState,
} from './state'
import { Timeline } from './Timeline'
import { toolScene, type ScenePicks } from './toolScene'
import { ToolPanel } from './ToolPanel'
import { useTimeline, useVideoExport, type VideoStatus } from './useMotion'
import { usePictureMix } from './usePictureMix'

const EXPORT_LABEL = 'Export'
const EXPORTING_LABEL = 'Exporting…'
const EXPORT_FAILED_LABEL = 'Export failed'
/**
 * The tiles and the Format dropdown take the place of DialKit's selects, Shuffle the place of the Seed slider, and the
 * color percentages the place of the mix's text field.
 */
const MOOD_PATHS = ['mood']
/** The options under the Mood tiles go between them and Shuffle. */
const CHOICE_PATHS = [CHOICE_PATH]
const PACK_PATHS = [PACK_DIAL_KEY]
/** Toga's premade Color mix circles go between the pack strips and the color sliders. */
const PAIR_PATHS = [PAIR_PATH]
const MIX_PATHS = [MIX_DIAL_KEY]
const SEED_PATHS = [SEED_DIAL_KEY]
const FILTER_PATHS = [FILTER_DIAL_KEY]
const FORMAT_PATHS = ['format']
/** The Width and Height fields take the place of the custom size's text field. */
const SIZE_PATHS = [SIZE_DIAL_KEY]
/** Share goes under Export, in the same step. */
const EXPORT_PATHS = ['export']
const URL_DELAY_MS = 200
/** How long the toast after Share shows, and how long it takes to fade out after (tool.css). */
const TOAST_MS = 2000
const TOAST_FADE_MS = 200

type ExportStatus = 'idle' | 'busy' | 'failed'

const subscribePanel = (onChange: () => void) => DialStore.subscribe(PANEL_ID, onChange)
const readPanelMood = () => DialStore.getValue(PANEL_ID, 'mood')
const readPanelFilter = () => DialStore.getValue(PANEL_ID, FILTER_DIAL_KEY)
const readPanelPack = () => DialStore.getValue(PANEL_ID, PACK_DIAL_KEY)
const readNoMood = () => undefined

const nextPaint = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))

/**
 * Width / height of the frame the state draws, as the export's renderer sees it (`frameAspect` of the export size);
 * recipes with `compose` lay out the scene for it.
 */
function stateAspect(state: Pick<ToolState, 'format' | 'size'>): number {
  const { width, height } = frameSize(state)
  return frameAspect(width, height)
}

const isTextField = (target: EventTarget | null) =>
  target instanceof HTMLElement && (target.isContentEditable || target.closest('input, textarea') !== null)

/** The panel's sliders, tiles, buttons, the Format dropdown's list and the Width and Height fields. */
const PANEL_CONTROL = '.dialkit-slider-wrapper, button, [role="button"], [role="listbox"], input'

const inControl = (target: EventTarget | null) => target instanceof Element && target.closest(PANEL_CONTROL) !== null

/** The panel's info icons: their tip opens on focus, so focusing one counts as using it. */
const PANEL_INFO = '.tool-info'

/** Step 4 rows after Export: Export video while motion shows, and Share. */
export function ExportActions({
  showMotion,
  videoStatus,
  videoProgress,
  onExportVideo,
  onCancelVideo,
  onShare,
}: {
  showMotion: boolean
  videoStatus: VideoStatus
  videoProgress: number
  onExportVideo: () => void
  onCancelVideo: () => void
  onShare: () => void
}) {
  return (
    <>
      {showMotion && <VideoExportRow status={videoStatus} progress={videoProgress} onExport={onExportVideo} onCancel={onCancelVideo} />}
      <button type="button" className="dialkit-button" onClick={onShare}>
        Share
      </button>
    </>
  )
}

export function Tool({ searchParams }: { searchParams: SearchParams }) {
  const [start] = useState(() => openingState(searchParams))
  const panelMood = useSyncExternalStore(subscribePanel, readPanelMood, readNoMood)
  const mood = isMoodId(panelMood) ? panelMood : start.mood
  const panelFilter = useSyncExternalStore(subscribePanel, readPanelFilter, readNoMood)
  const chosenFilter = readChoice(panelFilter ?? start.filter)
  // The Light mode toggle shows for the pack chosen in the panel, Primary and Atmospheric only.
  const panelPack = useSyncExternalStore(subscribePanel, readPanelPack, readNoMood)
  const chosenPack = typeof panelPack === 'string' && isPackId(panelPack) ? panelPack : start.pack
  const [exportStatus, setExportStatus] = useState<ExportStatus>('idle')
  const [drag, setDrag] = useState(start.drag)
  const [dragging, setDragging] = useState(false)
  // The drag hint shows on every page load until the first drag or the first use of a control in the panel
  // (owner, 2026-11-06 and 2026-11-09).
  const [dragHint, setDragHint] = useState(true)
  // The toast after Share (owner, 2026-11-17): its text, a new id for each press so a screen reader says it again,
  // and whether it shows or is fading out.
  const [toast, setToast] = useState<{ text: string; id: number; shown: boolean } | null>(null)
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const exportingRef = useRef(false)
  const panelRef = useRef<HTMLElement>(null)
  // The line and the mood as this component last set or saw them. The panel store calls back before React renders, so
  // these tell a change by the user from this component's own updates.
  const dragRef = useRef(start.drag)
  const panelMoodRef = useRef(start.mood)
  const dragEndedRef = useRef(false)
  // Light mode as this component last saw it, and White's or Ice's share before light mode set it to 0%.
  const lightRef = useRef(start.light)
  const groundShareRef = useRef(groundShareOf(start.pack, start.mix))

  const exportLabel = exportStatus === 'busy' ? EXPORTING_LABEL : exportStatus === 'failed' ? EXPORT_FAILED_LABEL : EXPORT_LABEL
  const config = useMemo(() => buildDialConfig(start, exportLabel, chosenFilter, chosenPack), [start, exportLabel, chosenFilter, chosenPack])
  const dial = useDialKitController(PANEL_NAME, config, { id: PANEL_ID, onAction: (action) => handleAction(action) })
  const { setValue } = dial
  const canDrag = allowsMoodDrag(mood)
  const activeDrag = canDrag ? drag : undefined
  const state = { ...readToolState(dial.values, mood), ...(activeDrag ? { drag: activeDrag } : {}) }
  const query = toQuery(state)
  const { look, pack, seed, format, filter, strength, asymmetrical, mix, light } = state
  const frame = frameSize(state)
  const aspect = stateAspect(state)
  const drawn = sceneLook(state)
  // Every pack draws one design, and the color stage gives it the pack's colors and the mix (always on, owner 2026-11-11).
  const pictureMix = usePictureMix(mixPanelValue(mix))
  const shares = pictureMix.shares
  const { width: frameWidth, height: frameHeight } = frame
  const picks = useMemo<ScenePicks>(
    () => ({
      look: drawn,
      pack,
      seed,
      frame: { width: frameWidth, height: frameHeight },
      filter,
      strength,
      asymmetrical,
      shares: shares.split(',').map(Number),
      ground: light ? 1 : 0,
    }),
    [drawn, pack, seed, frameWidth, frameHeight, filter, strength, asymmetrical, shares, light],
  )
  const scene = useMemo(() => toolScene(picks, activeDrag), [picks, activeDrag])
  // The timeline moves the light along the path, the dragged line or the mood's default line (owner, 2026-11-30). On
  // draggable moods (Contour, Rush), using it without a dragged line keeps the default line as the line, so the end of
  // the timeline matches Export, Export video and Share. Sunrise is locked to its 4 fixed crops (no drag line in state
  // or URL) and still animates along each crop's default reveal path.
  const path = useMemo(() => motionLine(drawn, seed, aspect, activeDrag), [drawn, seed, aspect, activeDrag])
  const timeline = useTimeline(picks, path, timelineKey(state, path), () => {
    if (canDrag && !dragRef.current) placeDrag(path)
  })
  const previewScene = useMemo(() => (SHOW_MOTION && timeline.line && timeline.line !== activeDrag ? toolScene(picks, timeline.line, path) : scene), [timeline.line, activeDrag, picks, path, scene])
  const video = useVideoExport()

  const labels = useMemo(() => panelLabels(chosenFilter), [chosenFilter])
  const access = useMemo(
    () => panelAccessFor(PANEL_ID, PANEL_NAME, config, { busy: exportStatus === 'busy' ? [EXPORTING_LABEL] : [], labels }),
    [config, exportStatus, labels],
  )
  usePanelAccess(panelRef, access)

  // The URL changes when a drag ends, not while it runs.
  useEffect(() => {
    if (dragging) return
    const write = () => {
      if (window.location.search !== `?${query}`) window.history.replaceState(null, '', `?${query}`)
    }
    if (dragEndedRef.current) {
      dragEndedRef.current = false
      write()
      return
    }
    const timer = setTimeout(write, URL_DELAY_MS)
    return () => clearTimeout(timer)
  }, [query, dragging])

  function placeDrag(next: LightDrag | undefined) {
    dragRef.current = next
    setDrag(next)
  }

  /** The line being dragged; the scene sets the mood control from its start (`toolControls`). */
  function dragLine(line: LightDrag) {
    if (!canDrag) return
    const next = clampDrag(line)
    if (next) placeDrag(next)
  }

  /** Double-click: the light goes back to the seed's own direction and reach. */
  function resetLight() {
    if (!canDrag) return
    timeline.toEnd()
    placeDrag(undefined)
  }

  function handleDragging(isDragging: boolean) {
    if (isDragging) {
      setDragHint(false)
      timeline.toEnd()
    } else dragEndedRef.current = true
    setDragging(isDragging)
  }

  // A mood change clears the line and maps the seed into the new mood's range (Sunrise locks to 1..4).
  const onPanelChange = useEffectEvent(() => {
    const panelMoodNow = DialStore.getValue(PANEL_ID, 'mood')
    if (!isMoodId(panelMoodNow) || panelMoodNow === panelMoodRef.current) return
    panelMoodRef.current = panelMoodNow
    if (dragRef.current) placeDrag(undefined)
    const rawSeed = readSeed(DialStore.getValue(PANEL_ID, SEED_DIAL_KEY), DEFAULT_STATE.seed)
    const clampedSeed = seedForMood(panelMoodNow, rawSeed)
    if (clampedSeed !== rawSeed) DialStore.updateValue(PANEL_ID, SEED_DIAL_KEY, clampedSeed)
  })

  useEffect(() => DialStore.subscribe(PANEL_ID, () => onPanelChange()), [])

  // Turning light mode off brings White or Ice back at the share it had before, the other colors keeping their ratio.
  const onLightChange = useEffectEvent(() => {
    const values = DialStore.getValues(PANEL_ID)
    const now = readToolState(values, mood)
    const raw = panelMix(values, now.pack)
    groundShareRef.current = rememberGround(now.pack, raw, groundShareRef.current)
    if (now.light === lightRef.current) return
    lightRef.current = now.light
    const full = fullPanelMix(now.pack, raw, groundShareRef.current)
    if (!now.light && full !== raw) DialStore.updateValues(PANEL_ID, { [MIX_DIAL_KEY]: mixPanelValue(full) })
  })

  useEffect(() => DialStore.subscribe(PANEL_ID, () => onLightChange()), [])

  // A new look, pack, seed or format keeps the line when the new scene's light can come near its start. A Contour light
  // whose new path passes far from the start would only reach an end of its track, so there the line goes. A format
  // counts by the frame's aspect, so a custom size counts too.
  const sceneKey = `${look}|${pack}|${seed}|${aspect}`
  const sceneKeyRef = useRef(sceneKey)
  const followScene = useEffectEvent(() => {
    const current = dragRef.current
    if (current && !keepsLine(drawn, getPack(COLOR_DESIGN_PACK), seed, aspect, current.from)) placeDrag(undefined)
  })

  useEffect(() => {
    if (sceneKeyRef.current === sceneKey) return
    sceneKeyRef.current = sceneKey
    followScene()
  }, [sceneKey])

  /**
   * Shows a state from the history: the panel's values and the line it had, with no mood change clearing the line and
   * no scene change moving it. Returns the query the tool reads back for it.
   */
  function showState(target: string): string {
    const next = parseQuery(new URLSearchParams(target))
    timeline.toEnd()
    panelMoodRef.current = next.mood
    sceneKeyRef.current = `${next.look}|${next.pack}|${next.seed}|${stateAspect(next)}`
    placeDrag(next.drag)
    setDragHint(false)
    applyPanelValues(PANEL_ID, panelValues(buildDialConfig(next, exportLabel, next.filter)))
    return toQuery(next)
  }

  const history = useHistory({ query, scene, dragging, panelRef, show: showState })

  function shuffle() {
    setValue(SEED_DIAL_KEY, randomSeed(seed))
  }

  /** An option under the Mood tiles: its seed and its line. A Contour option has no line, so it clears a dragged one. */
  function choose(choice: MoodChoice) {
    setValue(SEED_DIAL_KEY, choice.seed)
    placeDrag(canDrag ? choice.drag && clampDrag(choice.drag) : undefined)
  }

  /** A new pack starts on its first Color mix option (`startMix`), whatever the mix of the pack before it. */
  function choosePack(next: PackId) {
    if (next === pack) return
    DialStore.updateValues(PANEL_ID, { [PACK_DIAL_KEY]: next, [MIX_DIAL_KEY]: mixPanelValue(startMix(next)) })
  }

  /** Custom size starts at the size of the frame shown, so the picture stays as it is until Width or Height changes. */
  function chooseFormat(next: FormatChoice) {
    if (next === 'custom') DialStore.updateValues(PANEL_ID, { format: next, [SIZE_DIAL_KEY]: sizeName(clampSize(frame)) })
    else setValue('format', next)
  }

  const onUndoKey = useEffectEvent((event: KeyboardEvent) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.key.toLowerCase() !== 'z' || isTextField(event.target)) return
    if (event.shiftKey ? history.redo() : history.undo()) event.preventDefault()
  })

  useEffect(() => {
    const listener = (event: KeyboardEvent) => onUndoKey(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])

  function handleAction(action: string) {
    if (action === 'export') void startExport()
  }

  async function startExport() {
    if (exportingRef.current) return
    timeline.pause()
    exportingRef.current = true
    setExportStatus('busy')
    try {
      await nextPaint()
      const outcome = await exportImage(scene, pack, format === 'custom' ? frame : format, { drag: activeDrag, mix: customMix(state) })
      console.info('Exported', outcome)
      setExportStatus('idle')
    } catch (error) {
      console.error('Export failed', error)
      setExportStatus('failed')
      setTimeout(() => setExportStatus((status) => (status === 'failed' ? 'idle' : status)), 3000)
    } finally {
      exportingRef.current = false
    }
  }

  /**
   * Copies the link to what the panel shows, built from the state now rather than read from the address bar, which
   * the tool updates a moment after a change. A toast then says whether it copied, for about 2 seconds.
   */
  async function share() {
    const copied = await copyText(shareLink(window.location, toQuery(state)))
    clearTimeout(toastTimerRef.current)
    setToast((last) => ({ text: copied ? LINK_COPIED : LINK_NOT_COPIED, id: (last?.id ?? 0) + 1, shown: true }))
    toastTimerRef.current = setTimeout(() => {
      setToast((last) => last && { ...last, shown: false })
      toastTimerRef.current = setTimeout(() => setToast(null), TOAST_FADE_MS)
    }, TOAST_MS)
  }

  useEffect(() => () => clearTimeout(toastTimerRef.current), [])

  const shuffleButton = (
    <button type="button" className="dialkit-button" onClick={shuffle}>
      Shuffle
    </button>
  )

  function startVideo() {
    timeline.pause()
    video.start(picks, activeDrag, customMix(state), exportRequest(format === 'custom' ? frame : format), timeline.duration)
  }

  /** Using the timeline hides the drag hint, as using a control in the panel does. */
  const timelineBar = (
    <Timeline
      time={timeline.time}
      duration={timeline.duration}
      playing={timeline.playing}
      onToggle={() => {
        setDragHint(false)
        timeline.toggle()
      }}
      onScrub={(seconds, phase) => {
        setDragHint(false)
        timeline.scrub(seconds, phase)
      }}
      onSeek={(seconds) => {
        setDragHint(false)
        timeline.seek(seconds)
      }}
      onDurationChange={(seconds) => {
        setDragHint(false)
        timeline.setDuration(seconds)
      }}
      onPrepare={timeline.prepare}
    />
  )

  const toastBox = (
    <div className="tool-toast" role="status">
      {toast && (
        <span key={toast.id} className="tool-toast-text" data-shown={toast.shown || undefined}>
          {toast.text}
        </span>
      )}
    </div>
  )

  return (
    <main className="tool">
      <div className="tool-view">
        <Preview
          scene={previewScene}
          exportSize={frame}
          paused={exportStatus === 'busy'}
          draggable={canDrag}
          hint={canDrag && dragHint}
          onDrag={dragLine}
          onDragging={handleDragging}
          onReset={resetLight}
          onSettle={(settledScene, thumb) => {
            history.onSettle(settledScene, thumb)
            if (SHOW_MOTION) timeline.settled()
          }}
          path={SHOW_MOTION && canDrag && timeline.line ? path : null}
          pathEnd={SHOW_MOTION && canDrag ? (timeline.line?.to ?? null) : null}
          below={
            SHOW_MOTION ? (
              <>
                {timelineBar}
                {toastBox}
              </>
            ) : undefined
          }
        />
        {!SHOW_MOTION && toastBox}
        <HistoryStrip history={history.history} onRestore={history.restore} onRemove={history.remove} />
      </div>
      <aside
        ref={panelRef}
        className="tool-panel dial-column"
        onPointerDownCapture={(event) => {
          if (inControl(event.target)) setDragHint(false)
        }}
        onClickCapture={(event) => {
          if (inControl(event.target)) setDragHint(false)
        }}
        onFocusCapture={(event) => {
          if (event.target instanceof Element && event.target.matches(PANEL_INFO)) setDragHint(false)
        }}
        onKeyDown={(event) => {
          // A key that changes a control has its default prevented by now, by usePanelAccess's handler on this
          // element (sliders) or by TilePicker's and FormatPicker's own (tiles, the Format list).
          if (event.defaultPrevented && inControl(event.target)) setDragHint(false)
        }}
      >
        <ToolPanel
          panelId={PANEL_ID}
          slots={[
            {
              paths: PACK_PATHS,
              node: <PackPicker value={pack} onChange={choosePack} />,
              replace: true,
              card: 'colors',
              step: '1. Pick a color pack',
            },
            {
              paths: PAIR_PATHS,
              node: <PairPicker pack={pack} mix={mix} light={light} onChange={(next) => setValue(MIX_DIAL_KEY, mixPanelValue(next))} />,
              card: 'colors',
            },
            {
              paths: MIX_PATHS,
              node: (
                <Refine>
                  <MixControl
                    pack={getPack(pack)}
                    mix={mix}
                    onChange={(next) => setValue(MIX_DIAL_KEY, mixPanelValue(next))}
                    onDragging={pictureMix.setDragging}
                    disabled={light ? lightGroundIndex(getPack(pack)) : undefined}
                  />
                </Refine>
              ),
              replace: true,
              card: 'colors',
            },
            {
              paths: MOOD_PATHS,
              node: <MoodPicker value={mood} onChange={(next) => setValue('mood', next)} />,
              replace: true,
              card: 'mood',
              step: '2. Pick a mood',
            },
            {
              paths: CHOICE_PATHS,
              node: <ChoicePicker mood={mood} value={shownChoice(mood, seed, activeDrag)} onChange={choose} />,
              card: 'mood',
            },
            { paths: SEED_PATHS, node: canDrag ? shuffleButton : null, replace: true, card: 'mood' },
            {
              paths: FILTER_PATHS,
              node: <FilterPicker value={filter} onChange={(next) => setValue(FILTER_DIAL_KEY, next)} />,
              replace: true,
              card: 'filter',
              step: '3. Apply a filter',
            },
            {
              paths: FORMAT_PATHS,
              node: <FormatPicker value={format} customSize={frame} onChange={chooseFormat} />,
              replace: true,
              card: 'export',
              step: '4. Export',
            },
            {
              paths: SIZE_PATHS,
              node: format === 'custom' ? <SizeFields size={frame} onChange={(next) => setValue(SIZE_DIAL_KEY, sizeName(next))} /> : null,
              replace: true,
              card: 'export',
            },
            {
              paths: EXPORT_PATHS,
              node: (
                <ExportActions
                  showMotion={SHOW_MOTION}
                  videoStatus={video.status}
                  videoProgress={video.progress}
                  onExportVideo={startVideo}
                  onCancelVideo={video.cancel}
                  onShare={() => void share()}
                />
              ),
              card: 'export',
            },
          ]}
          labels={labels}
        />
      </aside>
    </main>
  )
}
