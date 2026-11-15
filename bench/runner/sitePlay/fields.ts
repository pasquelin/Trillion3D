// The fields of the panel's records the play does not read by name: a field the engine adds to an
// image or a window of its frame's time (the pace's spacing, its delay, why a refresh was left out,
// whatever it is called) is summarised where it stands, by its path, never looked up by its name.
import { sum, summaryOf } from '../../../packages/math/src/scalar/quantile.ts'
import { appendTo, countBy, entryOf } from '../../../packages/math/src/sequence/counts.ts'

/** How deep a record is walked: a value deeper is left out. */
const DEPTH = 6

/** What a walk gathers: each path's numbers, and each path's other values counted by their text. */
interface Gathered {
  numbers: Map<string, number[]>
  words: Map<string, Map<string, number>>
}

const newCounts = () => new Map<string, number>()

type Known = ReadonlySet<string>

/** `value` at `path` gathered into `into`, a path `known` names left out with all under it; an
 *  object's fields at `<path>.<key>`, an array's items pooled at `<path>[]`. */
function walk(value: unknown, path: string, depth: number, into: Gathered, known: Known) {
  if (known.has(path)) return
  if (typeof value === 'number') {
    if (Number.isFinite(value)) appendTo(into.numbers, path, value)
    return
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    countBy(entryOf(into.words, path, newCounts), String(value), 1)
    return
  }
  if (depth >= DEPTH || typeof value !== 'object') return
  if (Array.isArray(value)) {
    for (const item of value) walk(item, `${path}[]`, depth + 1, into, known)
    return
  }
  for (const [key, child] of Object.entries(value))
    walk(child, path ? `${path}.${key}` : key, depth + 1, into, known)
}

/**
 * The fields of `records` (the images, or the windows, of a path) at every path `known` does not
 * name nor hold, pooled over the records: per path its numbers summarised (`summaryOf`, and their
 * sum: a count a window holds adds up over a path), its texts, flags and nulls counted. Empty while
 * the records hold nothing beyond what the play reads.
 */
export function fieldsBeyond(records: readonly object[], known: Known) {
  const into: Gathered = { numbers: new Map(), words: new Map() }
  for (const record of records) walk(record, '', 0, into, known)
  const numbers = [...into.numbers].map(([path, values]) => {
    const { n, mean, p50, p95, max } = summaryOf(values)!
    return [path, { n, sum: sum(values), mean, p50, p95, max }] as const
  })
  const words = [...into.words].map(([path, counts]) => [path, Object.fromEntries(counts)] as const)
  return { numbers: Object.fromEntries(numbers), words: Object.fromEntries(words) }
}
