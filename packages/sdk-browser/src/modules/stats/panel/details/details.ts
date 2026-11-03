import type { StatsTab } from '../../../../../../sdk-core/src/modules/stats/descriptor.ts'
import type { StatsReport } from '../../../../../../sdk-core/src/modules/stats/report.ts'
import { setTitle } from '../dom.ts'
import { historyPane } from './historyPane.ts'
import { overviewPane } from './overview.ts'
import { tablePane } from './table.ts'
import { isSectionTab, type DetailsTab, type PaneContext, type PaneView } from './tabs.ts'
import type { DetailsParts } from './window.ts'
import { whyPane } from './whyPane.ts'

/** The view of `tab` in its `pane`: the frame as a diagram, the Why tab (its values are words),
 *  the history, and every other section of the report — the GPU, the CPU, the shadows, the memory,
 *  the scene, whatever the engine adds — as one table of one row pattern. */
function makePane(tab: DetailsTab, pane: HTMLElement, context: PaneContext): PaneView {
  if (tab === 'overview') return overviewPane(pane, context.words, context.pick)
  if (tab === 'why') return whyPane(pane, context)
  if (tab === 'history') return historyPane(pane, context)
  return tablePane(pane, tab, context)
}

/** What the details window works with: its elements, the panel's state (the tab the viewer kept,
 *  the one the page asked) and what its tabs' views draw with (`PaneContext` but `pick`). */
export interface DetailsHost extends Omit<PaneContext, 'pick'> {
  readonly parts: DetailsParts
  /** The panel's button that opens the window: it says whether the window is open. */
  readonly opener: HTMLElement
}

/** Whether `tab` has something to show in `report`: a section's tab only while the report holds
 *  its section (the page's worlds on a page of several, a part switched on). */
const holds = (tab: DetailsTab, report: StatsReport) =>
  !isSectionTab(tab) || report.sections.some((section) => section.id === tab)

/** The window's gestures: a tab's click chooses it, the ×, and Esc pressed on the page, close the
 *  window, the panel's button opens and closes it. Returns the page's key listener, which `stop`
 *  takes off. */
function bindDetails(
  { parts, opener }: DetailsHost,
  act: {
    choose(tab: DetailsTab): void
    setOpen(open: boolean): void
    isOpen(): boolean
  },
) {
  for (const [tab, button] of parts.buttons) button.addEventListener('click', () => act.choose(tab))
  parts.close.addEventListener('click', () => act.setOpen(false))
  opener.addEventListener('click', () => act.setOpen(!act.isOpen()))
  const onKey = (event: Event) => {
    if (act.isOpen() && (event as KeyboardEvent).key === 'Escape') act.setOpen(false)
  }
  globalThis.document?.addEventListener('keydown', onKey)
  return onKey
}

/** Shows the tab of the window the report can fill: the viewer's, else the Overview; each tab
 *  shown while the report holds something for it, the one shown selected, its pane alone, drawn
 *  (`draw`). */
function showTab(
  { parts, layout, words }: DetailsHost,
  report: StatsReport,
  draw: (tab: DetailsTab) => void,
) {
  const shown = holds(layout.tab, report) ? layout.tab : 'overview'
  for (const [tab, button] of parts.buttons) {
    button.hidden = !holds(tab, report)
    button.setAttribute('aria-selected', String(tab === shown))
  }
  for (const [tab, pane] of parts.panes) pane.hidden = tab !== shown
  setTitle(parts.title, words.word(`tab.${shown}`, 'hint'))
  draw(shown)
}

/**
 * The details window's behaviour: closed at first; the panel's Details button opens and closes it,
 * Esc and its × close it. While it is open the instruments read in full (`StatsAsk.details`: the
 * GPU timed on every image unless the viewer chose a sampling, the time reader then opened again
 * with it, its figures standing meanwhile; the `why` section built while its tab is shown); closed,
 * the panel costs what it did without it. A tab's view is made the first
 * time its tab opens and drawn only while it is the one shown; a tab the viewer chooses is kept
 * (`layout.tab`), one the page asks is shown for this mount alone (`state.tab.asked`). The viewer's
 * opening (the panel's button) takes the keyboard to the window; the page's (`show`) leaves it where
 * it was: on the scene's canvas, say.
 */
export function createDetails(host: DetailsHost) {
  const { parts, state, layout, collector, keep, reread } = host
  const views = new Map<DetailsTab, PaneView>()
  let open = false
  const choose = (tab: DetailsTab) => {
    layout.tab = state.tab.kept = tab
    state.tab.asked = null
    keep()
  }
  const context: PaneContext = {
    ...host,
    pick(tab, key) {
      choose(tab)
      viewOf(tab).mark?.(key)
      reread()
    },
  }
  const viewOf = (tab: DetailsTab) => {
    let view = views.get(tab)
    if (!view) views.set(tab, (view = makePane(tab, parts.panes.get(tab)!, context)))
    return view
  }
  const setOpen = (value: boolean, focus = false) => {
    if (open === value) return
    open = value
    parts.root.hidden = !open
    host.opener.setAttribute('aria-expanded', String(open))
    collector.ask.details = open
    collector.refresh()
    reread()
    if (open && focus) parts.close.focus?.()
  }
  const onKey = bindDetails(host, {
    choose(tab) {
      choose(tab)
      reread()
    },
    setOpen: (value) => setOpen(value, true),
    isOpen: () => open,
  })
  return {
    isOpen: () => open,
    /** The section the collector builds for the open window: its tab's, while open. */
    asked: (): StatsTab | undefined => (open && isSectionTab(layout.tab) ? layout.tab : undefined),
    /** Opens the window on `tab`, as the page asks it: shown for this mount, never kept. */
    show(tab: DetailsTab) {
      layout.tab = state.tab.asked = tab
      if (open) reread()
      else setOpen(true)
    },
    /** Draws `report` in the open window: the tabs its report holds, the open one's view. */
    render(report: StatsReport, budgetMs: number) {
      if (open) showTab(host, report, (tab) => viewOf(tab).render(report, budgetMs))
    },
    stop() {
      globalThis.document?.removeEventListener('keydown', onKey)
    },
  }
}

export type Details = ReturnType<typeof createDetails>
