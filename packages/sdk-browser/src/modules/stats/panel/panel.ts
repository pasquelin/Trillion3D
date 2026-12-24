import type { StatsParts, StatsReport } from '../../../../../sdk-core/src/modules/stats/report.ts'
import type { StatsTab } from '../../../../../sdk-core/src/modules/stats/descriptor.ts'
import type { StatsWords } from '../../../../../sdk-core/src/modules/stats/words.ts'
import {
  collectStats,
  type StatsCollector,
  type StatsKeptWindows,
  type StatsSource,
  type StatsWindows,
} from '../collect.ts'
import { drawnQuality, type DrawnQuality } from '../drawnQuality.ts'
import type { StatsFiled } from '../filed.ts'
import { buildPanel, type PanelParts, type PanelState } from './build.ts'
import { costMeter, startClock, type ClockContext } from './clock.ts'
import { bindControls } from './controls.ts'
import { createDetails, type Details, type DetailsHost } from './details/details.ts'
import { download } from './dom.ts'
import { bindGestures } from './gestures.ts'
import { loadLayout, saveLayout, sizeClass, type Layout, type StatsCorner } from './layout.ts'
import { panelWords } from './panelWords.ts'
import { placePanel } from './place.ts'
import { createRenderer } from './render.ts'
import { sparkline } from './spark.ts'
import { bindStripPointer, imageStrip } from './strip.ts'
import { bindTools } from './tools.ts'
import { bindCapture } from './captureRow.ts'
import { snap } from './snap.ts'
import { series, type SeriesOptions } from './series.ts'
import { record } from './record.ts'
import {
  DEFAULT_DEFINITION,
  type CaptureOptions,
  type CaptureRun,
  type SnapRun,
  type Definition,
} from './capture.ts'

/**
 * The profiler overlay of the stats module, in three levels. Folded (level 1), one header line: the
 * dot, the images a second, the image's time, the tags, the CPU and GPU times. Open (level 2), one
 * column under it at the view's bottom-left: the sparkline of the CPU and GPU times against the
 * refresh budget, the strip of the main view's images on its time axis (`./strip.ts`: pointing at
 * one names it), the summary (every line always laid out, a dash where it has no value), then the
 * form — the panel's own controls (`./tools.ts`: the world's view, the cut's freeze), the
 * instruments' (`./controls.ts`: what is measured, the display's actions) — and the Details button.
 * Details (level 3, `./details/`): a large window beside the panel, never over it but on a view
 * too narrow for both (`./place.ts`), its tabs down its left side —
 * the frame as a diagram, the GPU and CPU tables, why each image was drawn, the last minutes, the
 * other sections in full —, closed by Esc or its ×; while it is open the instruments read in full
 * (`StatsAsk.details`), closed it costs nothing. One collector and one report feed every level.
 *
 * Counts are written with the page's language (`<html lang>`). The panel scales with the view,
 * starts folded on every screen; a click on the header, or the key left of 1, folds it to that line; a
 * drag on the header moves it to another corner. Fold, corner, the details window's tab and the
 * stages unfolded are kept per viewer and per view size (`localStorage`); a tab the page asks for a
 * mount (`PanelOptions.tab`, `show`) opens the window on it, never kept. The header's rate is the
 * last image shown's, written as each image is shown (`createRenderer`); its other numbers are the
 * window's and change four times a second; all only while it is visible; folded with the window
 * closed, only its header line.
 */

/** Keeps the layout for this viewer and size class, the tab the viewer chose (`PanelState.tab`). */
const keep = (state: PanelState, layout: Layout) => saveLayout(state.size, layout, state.tab.kept)

/** What a mount has put on the page, each step's undoing pushed as it is done: undone the last
 *  first, by the panel's stop or by a mount that fails half way. */
type Undo = (() => void)[]

/** Undoes every step of `undo`, the last done first, and empties it. */
const undoAll = (undo: Undo) => {
  for (const step of undo.splice(0).reverse()) step()
}

/** The header's gestures: a click folds the panel; a drag of more than a few pixels moves it to the
 *  nearest corner. Returns what unbinds them. */
function bindHeader(
  parts: PanelParts,
  { state, layout }: { state: PanelState; layout: Layout },
  reread: () => void,
  place: () => void,
) {
  const setCompact = (compact: boolean) => {
    layout.compact = compact
    keep(state, layout)
    place()
    // Unfolding shows every figure: a full report is read first, never the summary-only one the
    // folded panel held.
    reread()
  }
  return bindGestures(
    parts.head,
    parts.panel,
    parts.area,
    layout,
    () => setCompact(!layout.compact),
    () => {
      keep(state, layout)
      place()
    },
  )
}

/** Watches the frame's size and the panel's: a frame that crosses a size class takes that class's
 *  layout (the gestures keep the same object, so it is filled in place), the tab the page asked
 *  still shown; what the viewer changes from then on is saved into the new class. Either size
 *  changed places the panel again (`place`), the details window beside it. What stops it is pushed
 *  to `undo` as soon as it watches. */
function observeFrame(
  parts: PanelParts,
  { state, layout }: { state: PanelState; layout: Layout },
  [corner, undo]: readonly [StatsCorner, Undo],
  redraw: () => void,
  place: () => void,
) {
  if (typeof ResizeObserver === 'undefined') return
  const resizes = new ResizeObserver((entries) => {
    const box = entries.findLast((entry) => entry.target === parts.area)?.contentRect
    if (box) [state.frameWidth, state.frameHeight] = [box.width, box.height]
    const size = state.size,
      next = sizeClass(parts.area)
    if (next !== size) {
      state.size = next
      Object.assign(layout, loadLayout(next, corner))
      state.tab.kept = layout.tab
      layout.tab = state.tab.asked ?? layout.tab
    }
    place()
    if (size !== state.size) redraw()
  })
  undo.push(() => resizes.disconnect())
  resizes.observe(parts.area)
  resizes.observe(parts.panel)
}

/** What the instruments' report and download hold: the page's address, the world read among the
 *  page's, the readers' state, the panel's fault and the instruments the build lacks, what the
 *  viewer asked (`asked.every` `null`: no cadence chosen, the panel's own) and the time reader's
 *  options in force (`timed`), and the instruments' windows of the last minute as the engine gave
 *  them, each time window with the options its reader was opened with (`StatsKeptWindows`). A
 *  frame's `bound` is the frame time's (`FrameBound`): `pacing` for whatever neither processor
 *  held. Schema 3: `quality` says what the world read draws at (`DrawnQuality`), where 1 and 2
 *  said nothing of it. */
export interface StatsInstrumentsReport extends StatsKeptWindows {
  readonly schema: 'trillion3d-stats/3'
  readonly url: string | null
  readonly world: ReturnType<StatsCollector['world']>
  readonly readers: ReturnType<StatsCollector['readers']>
  readonly fault: string | null
  /** The instruments this engine build lacks, as `diagnostic.<name>`. */
  readonly missing: readonly string[]
  readonly asked: Readonly<StatsCollector['ask']>
  readonly timed: ReturnType<StatsCollector['timed']>
  /** The preset, each group's level, the bounds of each group the page bounds (`bounds`), what the
   *  hardware benchmark found, the resolution asked and the last image's size and scale of the
   *  world read, as they stand when the report is made; `null` for a world with no quality. */
  readonly quality: DrawnQuality | null
  /** The pose of the world read's camera, every digit, for a page to set it back
   *  (`StatsCollector.camera`); `null` for a world with no camera. */
  readonly camera: ReturnType<StatsCollector['camera']>
}

/** A panel mounted: what stops it, what opens a tab for this mount (never kept), and its
 *  instruments as a script reads them (a stand-in panel may hold neither). */
export interface MountedStats {
  stop(): void
  show?(tab: StatsTab): void
  readonly instruments?: StatsInstruments
}

/** The machine's door to the panel's instruments: `read()` their last windows (`StatsWindows`),
 *  `report` the last minute's and the panel's state (`StatsInstrumentsReport`), what the panel's
 *  download saves. */
export interface StatsInstruments {
  read(): StatsWindows
  readonly report: StatsInstrumentsReport
  /** A snap of the next image (`snap.ts`), run as `run` says (`SnapRun`: stopped early, its wait
   *  for a load told, told once its image is taken): its zip, and its record to read at once. */
  snap(definition?: Definition, run?: SnapRun): ReturnType<typeof snap>
  /** A series of snaps (`series.ts`; every image, `everyMs` 0: a record), run as `run` says
   *  (`CaptureRun`: stopped early, told, ended): its zip, and its index. */
  series(options: SeriesOptions, run?: CaptureRun): ReturnType<typeof series>
  /** A record of every image as a video (`record.ts`), run as `run` says: its zip, and its
   *  index. */
  record(options: CaptureOptions, run?: CaptureRun): ReturnType<typeof record>
}

/** The instruments' report of `collector` as it stands, the panel's `fault` beside. */
function reportOf(collector: StatsCollector, fault: string | null): StatsInstrumentsReport {
  const readers = collector.readers()
  return {
    schema: 'trillion3d-stats/3',
    url: globalThis.location?.href ?? null,
    world: collector.world(),
    readers,
    fault,
    missing: Object.entries(readers)
      .filter(([, state]) => state === 'missing')
      .map(([name]) => `diagnostic.${name}`),
    asked: { ...collector.ask, panel: collector.ask.panel && { ...collector.ask.panel } },
    timed: collector.timed(),
    quality: drawnQuality(collector.watched()),
    camera: collector.camera(),
    ...collector.kept(),
  }
}

/** The panel's state at its start, over its frame `area`: the frame's size, not the parent's
 *  (whose own may wait on a stylesheet), decides the size class. */
const stateOver = (area: HTMLElement): PanelState => ({
  size: sizeClass(area),
  frameWidth: area.clientWidth,
  frameHeight: area.clientHeight,
  latest: null,
  fault: null,
  notice: null,
  tab: { kept: 'overview', asked: null },
})

/** The instruments' controls bound to `collector`: each clears the panel's fault and notice (the
 *  next tick says a fault again if it stands) and draws again with a report read at once
 *  (`reread`); the download saves the instruments' report, its time the panel's own (`timed`); a
 *  capture saves its zip, a failure the panel's fault, a capture cut short its notice. Returns
 *  what stops a snap or a series running as the panel goes. */
function bindInstruments(
  parts: PanelParts,
  { state, collector, words, reread, timed }: DetailsHost,
  door: StatsInstruments,
) {
  const save = timed(() =>
    download('trillion3d-stats.json', JSON.stringify(reportOf(collector, state.fault), null, 2)),
  )
  bindControls(parts.controls, collector, save, () => {
    state.fault = state.notice = null
    reread()
  })
  const saved = ({ name, zip }: { name: string; zip: Blob }) => download(name, zip)
  return bindCapture(
    parts.controls.capture,
    words,
    {
      snap: (definition, run) => door.snap(definition, run).then(saved),
      series: (options, run) =>
        door.series(options, run).then((made) => (saved(made), made.index.cut)),
    },
    {
      started() {
        state.fault = state.notice = null
        reread()
      },
      failed(error) {
        state.fault = error instanceof Error ? error.message : String(error)
        reread()
      },
      cut(cut) {
        state.notice = cut
        reread()
      },
    },
  )
}

/** Where the panel starts, the details tab the page opens for this mount (never kept: the
 *  viewer's own stays theirs), its words over the module's own. */
export interface PanelOptions {
  corner: StatsCorner
  tab?: StatsTab
  words?: StatsWords
}

/** The viewer's layout of the panel's size class; `state` keeps the viewer's details tab. */
function layoutOf(state: PanelState, { corner }: PanelOptions) {
  const layout = loadLayout(state.size, corner)
  state.tab = { kept: layout.tab, asked: null }
  return layout
}

/** The instruments as a script reads them (`StatsInstruments`): the last windows, and the report
 *  of the minute with the panel's fault. */
const instrumentsOf = (collector: StatsCollector, state: PanelState): StatsInstruments => {
  const shown = () => state.latest
  return {
    read: collector.windows,
    get report() {
      return reportOf(collector, state.fault)
    },
    snap: (definition = DEFAULT_DEFINITION, run) =>
      snap(collector.watched(), definition, shown, run),
    series: (options, run) => series(collector.watched(), options, shown, run),
    record: (options, run) => record(collector.watched(), options, shown, run),
  }
}

/** The panel's strip under the pointer: the image pointed at is read in the Why tab's rows, at
 *  once while the details window shows that tab. */
function bindStrip(
  parts: PanelParts,
  [strip, collector, details]: readonly [ReturnType<typeof imageStrip>, StatsCollector, Details],
  words: ReturnType<typeof panelWords>,
  reread: () => void,
) {
  bindStripPointer(parts.strip, strip, words, (image) => {
    collector.select(image)
    if (details.asked() === 'why') reread()
  })
}

/** The panel's clock (`startClock`) and what draws between its ticks, the panel's own time
 *  (`ClockContext.meter`), a fault kept as a tick's (`guarded`): `redraw` the last report again,
 *  `reread` a report read at once. */
function panelClock(context: ClockContext) {
  const { state, read, render, meter } = context
  const clock = startClock(context)
  const draw = () => {
    if (state.latest) render(state.latest)
  }
  return {
    clock,
    redraw: meter.timed(clock.guarded(draw)),
    reread: meter.timed(
      clock.guarded(() => {
        state.latest = read() ?? state.latest
        draw()
      }),
    ),
  }
}

/** The viewer's controls bound for the panel and its details window (`host`): the instruments',
 *  the strip's pointer, the panel's own tools, the header's gestures, the frame's size watched
 *  (from `corner`, `place` placing the panel); what unbinds the instruments, gives back the
 *  tools' page words and unbinds the header pushed to `undo`. */
function bindPanel(
  parts: PanelParts,
  [host, details, door]: readonly [DetailsHost, Details, StatsInstruments],
  [corner, place, undo]: readonly [StatsCorner, () => void, Undo],
) {
  const { state, layout, collector, strip, words, redraw, reread } = host
  undo.push(bindInstruments(parts, host, door))
  bindStrip(parts, [strip, collector, details], words, reread)
  // As the panel closes, the page's words its systems' switches hold are given back.
  undo.push(bindTools(parts.tools, collector.watched, redraw))
  undo.push(bindHeader(parts, { state, layout }, reread, place))
  observeFrame(parts, { state, layout }, [corner, undo], redraw, place)
}

/**
 * The stats overlay over `parent`, filled from `collector` (its latest report, null before the
 * first): at `corner` unless the viewer moved it, with the labels and hints of `words` over the
 * module's own, its own controls acting on the world read, its details window over the view. Each
 * step it puts on the page pushes its undoing to `undo` as it is done.
 */
function mountPanel(
  parent: HTMLElement,
  collector: StatsCollector,
  options: PanelOptions,
  undo: Undo,
) {
  const words = panelWords(options.words)
  const parts = buildPanel(parent, words)
  undo.push(() => parts.area.remove())
  const state = stateOver(parts.area)
  const layout = layoutOf(state, options)
  const place = () => placePanel(parts, layout)
  place()
  const spark = sparkline(parts.sparkCanvas),
    strip = imageStrip(parts.strip)
  undo.push(spark.stop)
  // The viewer's reads and draws between ticks are the panel's own time, the details' included.
  const meter = costMeter()
  const host: DetailsHost = {
    parts: parts.details,
    opener: parts.open,
    state,
    words,
    layout,
    keep: () => keep(state, layout),
    collector,
    strip,
    redraw: () => draws.redraw(),
    reread: () => draws.reread(),
    timed: meter.timed,
  }
  const details = createDetails(host)
  undo.push(details.stop)
  const renderer = createRenderer({ parts, words, layout, spark, strip, collector, state, details })
  // Folded with the window closed, the header needs only the summary: no CPU step window.
  const read = (): StatsReport | null =>
    collector.report(!layout.compact || details.isOpen(), details.asked())
  const { clock, ...draws } = panelClock({
    parts,
    state,
    read,
    render: renderer.report,
    image: renderer.image,
    spark,
    strip,
    place,
    ask: collector.ask,
    meter,
  })
  undo.push(clock.stop)
  // The header's rate is the image just shown's, written as it lands (`createRenderer`'s `image`).
  collector.onShown(clock.shown)
  undo.push(() => collector.onShown(null))
  const instruments = instrumentsOf(collector, state)
  bindPanel(parts, [host, details, instruments], [options.corner, place, undo])
  if (options.tab) details.show(options.tab)
  clock.sync()
  return {
    instruments,
    /** Opens the details window on `tab` for this mount, as the page asks it
     *  (`PanelOptions.tab`): never kept. */
    show: meter.timed((tab: StatsTab) => details.show(tab)),
  }
}

/** The stats overlay over `parent` (`mountPanel`), and what stops it, removing all it added; a
 *  mount that fails half way undoes what it did before it throws: no element, listener or watch is
 *  left on the page. */
function statsPanel(parent: HTMLElement, collector: StatsCollector, options: PanelOptions) {
  const undo: Undo = []
  try {
    return { ...mountPanel(parent, collector, options, undo), stop: () => undoAll(undo) }
  } catch (error) {
    undoAll(undo)
    throw error
  }
}

/**
 * The stats module's panel over `parent`, mounted once this family has arrived (`../index.ts`):
 * the collector that builds its reports from the frames `filed` since the module started
 * (`collectStats`, of `parts` and the page's `worlds`), and the overlay that shows them
 * (`statsPanel`, `options`). Returns its instruments as a script reads them and what stops both;
 * a panel that fails to mount leaves no reader open.
 */
export function mountStats(
  parent: HTMLElement,
  filed: StatsFiled,
  parts: StatsParts,
  worlds: (() => readonly StatsSource[]) | undefined,
  options: PanelOptions,
): MountedStats {
  const collector = collectStats(filed, parts, worlds)
  try {
    const panel = statsPanel(parent, collector, options)
    return {
      instruments: panel.instruments,
      show: panel.show,
      stop() {
        panel.stop()
        collector.stop()
      },
    }
  } catch (error) {
    collector.stop()
    throw error
  }
}
