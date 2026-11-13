import type { FrameBound } from '../../../../../../sdk-core/src/diagnostic/frameTime.ts'
import type {
  StatsReport,
  StatsRow,
  StatsSection,
} from '../../../../../../sdk-core/src/modules/stats/report.ts'
import { fill, format, make, put, setClass, setTitle } from '../dom.ts'
import type { PanelWords } from '../panelWords.ts'
import { keyedChildren } from './keyed.ts'
import { localeNow } from './sectionHead.ts'
import { STAGE_GROUP_IDS, stageColour, stageGroupOf } from './stageGroups.ts'
import type { PaneContext, PaneView } from './tabs.ts'
import { appendAll } from '../../../../../../math/src/sequence/lists.ts'

/** A stage on the diagram: its row, its section, and its stage's name (`gpu.<stage>` →
 *  `<stage>`). */
interface Stage {
  readonly row: StatsRow
  readonly section: 'gpu' | 'cpu'
  readonly stage: string
}

/** The stages of `section` the frame's bar lays end to end: every row of the section's sum (its
 *  stages and its remainder), neither the views beside nor the `?profile` measures. */
function stagesOf(section: StatsSection | undefined): Stage[] {
  if (!section || (section.id !== 'gpu' && section.id !== 'cpu')) return []
  const id = section.id
  return section.rows
    .filter((row) => row.share !== null && !row.profile)
    .map((row) => ({ row, section: id, stage: row.key.slice(row.key.indexOf('.') + 1) }))
}

/** One bar of the diagram: its label, the track its segments stand on and the budget's line. */
function makeBar(label: string) {
  const line = make('div', 't3x-bar')
  const track = make('div', 't3x-track')
  const budget = make('i', 't3x-budget')
  track.append(budget)
  const segments = make('div', 't3x-segs')
  track.append(segments)
  line.append(make('span', '', label), track)
  return { line, segments, budget }
}

/** A stage's hint: its figures (`overview.stage`), then what it is. */
function stageHint(words: PanelWords, { row }: Stage, locale: string | undefined) {
  const figures = fill(words.labelOf('overview.stage'), {
    name: words.labelOf(row.key),
    ms: format(row.value, 'ms', locale),
    share: row.share === null ? '—' : (row.share * 100).toFixed(1),
  })
  return `${figures} — ${words.word(row.key, 'hint')}`
}

/** @internal The sentence of each bound of the frame (`FrameBound`): one sentence of words each, so
 *  each language says "limited by the GPU" its own way, never a word set into another's. */
export const SAID_KEYS: Readonly<Record<FrameBound, string>> = {
  gpu: 'overview.said.gpu',
  cpu: 'overview.said.cpu',
  display: 'overview.said.display',
  pace: 'overview.said.pace',
  drain: 'overview.said.drain',
  saturated: 'overview.said.saturated',
  cap: 'overview.said.cap',
  browser: 'overview.said.browser',
}

/** The frame in one sentence: what holds it (the instrument's bound, the panel's "Limited by"
 *  too, the pace's rule with it), the processors' times, the frame beyond the busier. */
function saidOf({ labelOf }: PanelWords, report: StatsReport, budgetMs: number) {
  const s = report.summary
  if (s.frameMs === null && s.gpuMs === null && s.cpuMs === null) return labelOf('overview.unread')
  const { bound, cadence } = s.details,
    rule = cadence?.pace?.refusal?.rule
  return fill(labelOf(bound ? SAID_KEYS[bound] : 'overview.said'), {
    frame: format(s.frameMs, 'ms'),
    gpu: format(s.gpuMs, 'ms'),
    cpu: format(s.cpuMs, 'ms'),
    wait: format(s.waitMs, 'ms'),
    budget: format(budgetMs, 'ms'),
    rule: rule ? labelOf(`paceRule.${rule}`) : '—',
  })
}

/** The keys of the legend: each group that holds a stage drawn, then its stages. */
function legendKeys(stages: readonly Stage[]) {
  const keys: string[] = []
  for (const group of STAGE_GROUP_IDS) {
    const held = stages.filter(({ stage }) => stageGroupOf(stage) === group)
    if (held.length) {
      keys.push(`group:${group}`)
      appendAll(
        keys,
        held.map(({ row }) => `${row.key}`),
      )
    }
  }
  return keys
}

/** What a bar and the legend draw with: the words, the language, the stages by key, the scale's
 *  milliseconds across a bar and the budget's. */
interface Drawing {
  readonly words: PanelWords
  readonly locale: string | undefined
  readonly byKey: ReadonlyMap<string, Stage>
  readonly scale: number
  readonly budgetMs: number
}

/** Draws `stages` on `bar`: each stage of a time a segment as long as it (`elements` keeps them
 *  by key, `makeSegment` makes one), the budget's line across. */
function drawBar(
  bar: ReturnType<typeof makeBar>,
  stages: readonly Stage[],
  [elements, makeSegment]: readonly [Map<string, HTMLElement>, (key: string) => HTMLElement],
  { words, locale, scale, budgetMs }: Drawing,
) {
  // From the line's start, as the segments run: right to left on a page written so.
  bar.budget.style.insetInlineStart = `${((100 * budgetMs) / scale).toFixed(2)}%`
  const shown = stages.filter(({ row }) => (row.value ?? 0) > 0)
  const keys = shown.map(({ row }) => row.key)
  const made = keyedChildren(bar.segments, elements, keys, makeSegment)
  shown.forEach((stage, i) => {
    const element = made[i]
    element.style.width = `${((100 * stage.row.value!) / scale).toFixed(2)}%`
    element.style.background = stage.row.remainder ? '' : stageColour(stage.stage)
    setClass(element, stage.row.remainder ? 't3x-seg t3x-rest' : 't3x-seg')
    put(element, words.labelOf(stage.row.key))
    setTitle(element, stageHint(words, stage, locale))
  })
}

/** Draws the legend's `keys` (`legendKeys`) in `legend`: a group's name, a stage's swatch, name and
 *  time, a stage of no time greyed. */
function drawLegend(
  legend: HTMLElement,
  keys: readonly string[],
  [elements, makeItem]: readonly [Map<string, HTMLElement>, (key: string) => HTMLElement],
  { words, locale, byKey }: Drawing,
) {
  const made = keyedChildren(legend, elements, keys, makeItem)
  keys.forEach((key, i) => {
    const element = made[i]
    if (key.startsWith('group:')) {
      const group = key.slice('group:'.length)
      put(element, words.labelOf(`stageGroup.${group}`))
      setTitle(element, words.word(`stageGroup.${group}`, 'hint'))
      return
    }
    const stage = byKey.get(key)!
    element.style.setProperty('--swatch', stageColour(stage.stage))
    put(element, `${words.labelOf(key)} · ${format(stage.row.value, 'ms', locale)}`)
    setClass(element, stage.row.value ? 't3x-item' : 't3x-item t3x-dim')
    setTitle(element, stageHint(words, stage, locale))
  })
}

/**
 * The Overview tab: the frame as a diagram. One sentence says what holds the frame (the frame's
 * own bound, as the panel's "Limited by" says it) and how long it waits on the display; under it the GPU's bar, each stage of the image a segment as long as
 * its mean time, laid end to end in the pipeline's order and coloured by its group
 * (`stageGroups.ts`), the time no pass timed grey; the CPU's bar under it on the same scale; the
 * refresh budget a line across both. The legend lists each group and its GPU stages with their
 * times. A click on a stage, on a bar or in the legend, opens its rows (`pick`).
 */
export function overviewPane(
  pane: HTMLElement,
  words: PanelWords,
  pick: PaneContext['pick'],
): PaneView {
  const said = make('p', 't3x-said')
  const gpu = makeBar(words.labelOf('summary.gpuShort')),
    cpu = makeBar(words.labelOf('summary.cpuShort'))
  const legend = make('div', 't3x-legend')
  pane.append(said, gpu.line, cpu.line, legend)
  // Each bar keeps its own segments: one map of keys a list, as `keyedChildren` forgets the rest.
  const gpuSegments = new Map<string, HTMLElement>(),
    cpuSegments = new Map<string, HTMLElement>(),
    items = new Map<string, HTMLElement>()
  const byKey = new Map<string, Stage>()
  const clickable = (element: HTMLElement, key: string) => {
    element.addEventListener('click', () => {
      const stage = byKey.get(key)
      if (stage) pick(stage.section, stage.row.key)
    })
    return element
  }
  const makeSegment = (key: string) => clickable(make('button', 't3x-seg'), key)
  const makeItem = (key: string) =>
    key.startsWith('group:') ? make('b', 't3x-group') : clickable(make('button', 't3x-item'), key)
  return {
    render(report, budgetMs) {
      const sections = ['gpu', 'cpu'].map((id) => report.sections.find((one) => one.id === id))
      const [gpuStages, cpuStages] = sections.map(stagesOf)
      byKey.clear()
      for (const stage of [...gpuStages, ...cpuStages]) byKey.set(stage.row.key, stage)
      put(said, saidOf(words, report, budgetMs))
      const longest = Math.max(budgetMs, sections[0]?.total ?? 0, sections[1]?.total ?? 0)
      const drawing = { words, locale: localeNow(), byKey, scale: longest * 1.08 || 1, budgetMs }
      drawBar(gpu, gpuStages, [gpuSegments, makeSegment], drawing)
      drawBar(cpu, cpuStages, [cpuSegments, makeSegment], drawing)
      const keys = legendKeys(gpuStages.filter(({ row }) => !row.remainder))
      drawLegend(legend, keys, [items, makeItem], drawing)
    },
  }
}
