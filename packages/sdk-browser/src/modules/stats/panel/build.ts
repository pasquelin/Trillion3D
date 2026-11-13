import type { StatsReport } from '../../../../../sdk-core/src/modules/stats/report.ts'
import type { CaptureCut } from './capture.ts'
import { buildControls, type ControlsBlock } from './controls.ts'
import { buildDetails, type DetailsParts } from './details/window.ts'
import type { DetailsTab } from './details/tabs.ts'
import { make, makeLegend } from './dom.ts'
import type { SizeClass } from './layout.ts'
import type { PanelWords } from './panelWords.ts'
import { DETAILS_STYLE } from './details/style.ts'
import { STYLE } from './style.ts'
import { makeStrip } from './strip.ts'
import { buildTools, type ToolsBlock } from './tools.ts'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'

/** The lines of the summary block, in order, each always laid out: `still` says a still view, a
 *  dash while an image is drawn; `leftOut`, the refreshes skipped per image and what left the most
 *  out, its hint the loop's counts and the pace (`TimeWindow.cadence`). */
export const SUMMARY_LINES = [
  'still',
  'frame',
  'gpu',
  'cpu',
  'wait',
  'toNext',
  'gpuIdle',
  'bound',
  'leftOut',
  'screen',
] as const
export type SummaryLine = (typeof SUMMARY_LINES)[number]

/** What the panel keeps between ticks: its size class, the frame's size as the resize observer
 *  last reported it (a tick reads it, never the layout), the last report (what a tab switch or a
 *  fold shows again without waiting for the next tick), a tick's fault, a capture's notice, and the
 *  details window's tab. */
export interface PanelState {
  size: SizeClass
  frameWidth: number
  frameHeight: number
  latest: StatsReport | null
  /** The message of the last tick that threw, `null` while none did. */
  fault: string | null
  /** Where the last capture was cut short, saved all the same: said while nothing warns, until
   *  the next capture starts or a control changes what the instruments are asked. */
  notice: CaptureCut | null
  /** The details window's tab the viewer chose, the one the layout keeps; the page's asked tab
   *  (`asked`) shows over it for this mount until the viewer chooses one, never kept. */
  tab: { kept: DetailsTab; asked: DetailsTab | null }
}

/** The elements of the panel, made once and rewritten in place. */
export interface PanelParts {
  area: HTMLElement
  panel: HTMLElement
  head: HTMLElement
  dot: HTMLElement
  fps: HTMLElement
  frame: HTMLElement
  held: HTMLElement
  last: HTMLElement
  /** What the viewer asked of the instruments beyond the panel's own reading. */
  asked: HTMLElement
  worldTag: HTMLElement
  /** The four tags in one span that takes what room the line leaves and cuts what overflows it,
   *  so a tag that comes or goes never wraps the header onto another line. */
  tags: HTMLElement
  cpuHead: HTMLElement
  gpuHead: HTMLElement
  /** The image shown and its time since the world started (`#image · mm:ss.mmm`), what a
   *  screenshot of the page carries to find its record. */
  clock: HTMLElement
  sparkCanvas: HTMLCanvasElement
  budget: Text
  lines: Record<SummaryLine, { label: HTMLElement; value: HTMLElement; line: HTMLElement }>
  /** The strip of the main view's images under the sparkline, on its time axis. */
  strip: HTMLCanvasElement
  controls: ControlsBlock
  tools: ToolsBlock
  /** The button that opens the details window, last of the form. */
  open: HTMLButtonElement
  /** The details window over the view (`./details/window.ts`), hidden till it opens. */
  details: DetailsParts
}

/** The header line: the dot, the frames a second, the frame's time, the tags (one span, `tags`),
 *  the CPU and GPU times, then the clock of the image shown. */
function buildHead({ word, labelOf }: PanelWords) {
  const head = make('div', 't3s-head')
  head.tabIndex = 0
  head.setAttribute('role', 'button')
  head.title = word('panel.hint', 'label')
  const dot = make('span', 't3s-dot'),
    fps = make('b', 't3s-big'),
    frame = make('b'),
    held = make('span', 't3s-tag'),
    last = make('span', 't3s-tag'),
    asked = make('span', 't3s-tag'),
    worldTag = make('span', 't3s-tag'),
    tags = make('span', 't3s-tags'),
    cpuHead = make('b'),
    gpuHead = make('b'),
    cg = make('span', 't3s-cg'),
    clock = make('span', 't3s-clock')
  clock.title = word('summary.clock', 'hint')
  cg.append(
    `${labelOf('summary.cpuShort')} `,
    cpuHead,
    ` · ${labelOf('summary.gpuShort')} `,
    gpuHead,
    ' ms',
  )
  tags.append(held, last, asked, worldTag)
  head.append(
    dot,
    fps,
    make('span', 't3s-u', labelOf('unit.fps')),
    frame,
    make('span', 't3s-u', 'ms'),
    tags,
    cg,
    clock,
  )
  return { head, dot, fps, frame, held, last, asked, worldTag, tags, cpuHead, gpuHead, clock }
}

/** The summary block: one line (label, value) per `SUMMARY_LINES`. */
function buildSummary() {
  const summary = make('div', 't3s-sum')
  const lines = Object.fromEntries(
    SUMMARY_LINES.map((id) => {
      const line = make('div', 't3s-line')
      const label = make('span'),
        value = make('span')
      line.append(label, value)
      summary.append(line)
      return [id, { label, value, line }]
    }),
  ) as unknown as PanelParts['lines']
  return { summary, lines }
}

/** East Asian wide characters: two columns each in a monospace font. */
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/u

/** How many columns of a monospace font `text` takes: a wide character two. */
const columnsOf = (text: string) => [...text].reduce((n, char) => n + (WIDE.test(char) ? 2 : 1), 0)

/** The label column's width in `ch` of the instruments' monospace font: their longest label — a
 *  summary line's (the GPU's with its last-image mark), a control row's of the panel (`rows`) or of
 *  the details window (`control.role`) —, so no label ever wraps. Set once on the frame
 *  (`--label-w`), every row of both reads it. */
function labelColumn({ labelOf }: PanelWords, rows: readonly Element[]) {
  const labels = [
    ...SUMMARY_LINES.map((id) => labelOf(`summary.${id}`)),
    `${labelOf('summary.gpu')} · ${labelOf('summary.last')}`,
    labelOf('control.role'),
    ...rows.map((row) => row.firstElementChild?.textContent ?? ''),
  ]
  return `${maxOf(labels.map(columnsOf))}ch`
}

/** The button that opens the details window: the form's last row, the whole width. */
function buildOpen({ word, labelOf }: PanelWords) {
  const open = make('button', 't3s-ctl t3s-open', `${labelOf('control.details')} \u2197`)
  open.type = 'button'
  open.title = word('control.details', 'hint')
  open.setAttribute('aria-haspopup', 'dialog')
  return open
}

/**
 * Makes the panel's elements in a frame over `parent`: the frame covers the view the panel sits
 * on, and holds the details window as well (`buildDetails`, hidden till it opens). The panel's
 * header line, then its body, one column: the sparkline and its legend, the image strip on the
 * sparkline's time axis and its legend, the summary, then the controls, each a row as a summary
 * line reads, in groups — the panel's own (the view mode, the cut's freeze, the resolution, the
 * quality), what is measured (the GPU's sampling, the still pose, the world read), the actions and
 * the instruments' state — and the button that opens the details window. Every row's label column
 * is as wide as the longest label (`labelColumn`).
 */
export function buildPanel(parent: HTMLElement, words: PanelWords): PanelParts {
  const area = make('div', 't3s-frame')
  const style = make('style')
  style.textContent = STYLE + DETAILS_STYLE
  area.append(style)
  parent.append(area)
  const panel = make('section', 't3s')
  panel.setAttribute('aria-label', words.word('panel.label', 'label'))
  panel.toggleAttribute('data-empty', true)
  const head = buildHead(words)
  const sparkCanvas = make('canvas', 't3s-spark')
  const { legend, budget } = makeLegend(
    words.labelOf('summary.gpuShort'),
    words.labelOf('summary.cpuShort'),
  )
  const { summary, lines } = buildSummary()
  const { strip, keys } = makeStrip(words, 't3s-strip')
  const controls = buildControls(words)
  const tools = buildTools(words)
  const open = buildOpen(words)
  const rows = [tools.box, controls.measure, controls.actions].flatMap((group) =>
    Array.from(group.children),
  )
  area.style.setProperty('--label-w', labelColumn(words, rows))
  const fixedBlock = make('div', 't3s-fixed')
  fixedBlock.append(
    sparkCanvas,
    legend,
    strip,
    keys,
    summary,
    tools.box,
    controls.measure,
    controls.actions,
    open,
  )
  const body = make('div', 't3s-body')
  body.append(fixedBlock)
  panel.append(head.head, body)
  const details = buildDetails(words)
  area.append(panel, details.root)
  return { area, panel, ...head, sparkCanvas, budget, lines, strip, controls, tools, open, details }
}
