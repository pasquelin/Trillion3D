import type { StatsRow, StatsSection } from '../../../../../sdk-core/src/modules/stats/report.ts'
import { detailText, fill, fillRow, format, makeRow, reached } from './dom.ts'
import type { Layout } from './layout.ts'
import type { PanelWords } from './panelWords.ts'
import { whyNameKey, type WhyNameKind } from './whyWords.ts'

/** The rows whose value is an engine name, or a list of them, the panel's words say: an image's
 *  verdict, the processor or pacing that bound it, the reason, the term, the answer, the unsettled
 *  reasons and the causes of an image (`whyNameKey`). */
const NAMED_VALUES: Readonly<Record<string, WhyNameKind | 'bound'>> = {
  'image.verdict': 'verdict',
  'image.bound': 'bound',
  'image.because': 'because',
  'image.term': 'term',
  'image.answer': 'answer',
  'why.heldOn': 'answer',
  'image.reasons': 'reason',
  'image.causes': 'cause',
}

/** The engine's name `name` of `kind` in the panel's words. */
export const nameWord = (words: PanelWords, kind: WhyNameKind | 'bound', name: string) =>
  words.labelOf(kind === 'bound' ? `bound.${name}` : whyNameKey(kind, name))

/** `row` with its value in words: a count against its target `n / target`, or reached
 *  (`row.reached`); an engine name, or a list of them, as the words say (`NAMED_VALUES`). */
function named(row: StatsRow, words: PanelWords, locale: string | undefined): StatsRow {
  if (row.target !== undefined && row.value !== null) {
    const n = format(row.value, 'count', locale),
      target = format(row.target, 'count', locale)
    const text = reached(row)
      ? fill(words.labelOf('row.reached'), { n, target })
      : `${n} / ${target}`
    return { ...row, text }
  }
  const kind = NAMED_VALUES[row.key]
  if (!kind || !row.text) return row
  const text = row.text
    .split(', ')
    .map((name) => nameWord(words, kind, name))
    .join(', ')
  return { ...row, text }
}

/** A stage of one pass is that pass: it folds nothing. */
export const folds = (row: StatsRow) => (row.children?.length ?? 0) > 1

/** The words of a row: its label, and its hint (a pass names its engine label; a stage of one pass
 *  shows that pass's name beside its own hint), then a time's precision (`StatsRow.detail`) and a
 *  value in words whole (`StatsRow.text`, which its cell may cut). `×n` when a pass sums n
 *  numbered passes of one family. */
export function rowWords(row: StatsRow, depth: number, words: PanelWords) {
  const pass = depth > 0 && row.raw ? words.passWord(row.key) : null
  const only = row.children?.length === 1 ? words.passWord(row.children[0].key) : null
  const hint = pass ? pass.hint : words.word(words.rowKey(row), 'hint')
  const label = pass
    ? row.count && row.count > 1
      ? `${pass.label} ×${row.count}`
      : pass.label
    : words.rowLabel(row)
  const said = only?.hint ? `${hint} ${only.label}: ${only.hint}` : hint
  const extra = [row.detail && detailText(row.detail), row.text].filter(Boolean)
  return { label, hint: extra.length ? [said, ...extra].join(' ') : said }
}

/**
 * The rows of a section in `rowsBox`: each an element made once, keyed by its section and key
 * (`<section>/<row>[/<pass>]`), and rewritten in place at each tick, never rebuilt. A row of
 * several children folds and unfolds them with a click (`layout.unfolded`, then `onFold`).
 */
export function createRowList(
  rowsBox: HTMLElement,
  layout: Layout,
  words: PanelWords,
  onFold: () => void,
) {
  const elements = new Map<string, HTMLElement>()
  const maxWord = () => words.labelOf('row.max')

  /** Puts `row` (and, unfolded, its passes) at `order.index` of the box. */
  const putRow = (
    section: StatsSection,
    row: StatsRow,
    key: string,
    depth: number,
    order: { index: number; seen: Set<string> },
    locale: string | undefined,
  ) => {
    const folded = folds(row) ? (layout.unfolded[key] ? 'open' : 'closed') : null
    let element = elements.get(key)
    if (!element) {
      const made = (element = makeRow(section.id, key))
      made.addEventListener('click', () => {
        if (made.dataset.fold === undefined) return
        layout.unfolded[key] = !layout.unfolded[key]
        onFold()
      })
      elements.set(key, element)
    }
    order.seen.add(key)
    if (rowsBox.children[order.index] !== element)
      rowsBox.insertBefore(element, rowsBox.children[order.index] ?? null)
    order.index++
    const shown = named(row, words, locale)
    const { label, hint } = rowWords(shown, depth, words)
    fillRow(element, shown, label, hint, folded, depth, maxWord(), locale)
    if (folded === 'open')
      for (const child of row.children!)
        putRow(section, child, `${key}/${child.key}`, depth + 1, order, locale)
  }

  return {
    /** Shows `section`'s rows in the report's order, and drops the elements of rows that are gone. */
    show(section: StatsSection, locale: string | undefined) {
      const order = { index: 0, seen: new Set<string>() }
      for (const row of section.rows)
        putRow(section, row, `${section.id}/${row.key}`, 0, order, locale)
      while (rowsBox.children.length > order.index) rowsBox.lastElementChild!.remove()
      for (const key of elements.keys()) if (!order.seen.has(key)) elements.delete(key)
    },
  }
}
