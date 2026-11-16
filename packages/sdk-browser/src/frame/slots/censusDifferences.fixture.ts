// The comparison of two records of the census: every fact that differs, named by where it stands —
// a value changed, a list's facts lost, gained or put in another order. Read where a digest moved and a
// detail of the golden is there (`census.fixture.ts`), and by the census's proofs.
import { isObject } from './censusData.fixture.ts'

/** Shows a fact in a difference: a text as it is, anything else as its JSON. */
const shown = (value: unknown) =>
  typeof value === 'string' ? value : (JSON.stringify(value) ?? 'nothing')

/** The first `few` of `items`, and how many more. */
function fewOf(items: readonly string[], few = 6) {
  const listed = items.slice(0, few).map((item) => `"${item}"`)
  return items.length > few
    ? `${listed.join(', ')} and ${items.length - few} more`
    : listed.join(', ')
}

/** The items of `a` that `b` lacks, counted as a multiset. */
function lacking(a: readonly string[], b: readonly string[]) {
  const left = new Map<string, number>()
  for (const item of b) left.set(item, (left.get(item) ?? 0) + 1)
  return a.filter((item) => {
    const count = left.get(item) ?? 0
    if (count) left.set(item, count - 1)
    return count === 0
  })
}

/** The difference of two lists at `path`: of records, element by element; of facts, what one lacks
 *  and the other holds, or, the same facts, the first place their order parts. */
function listDifferences(path: string, recorded: unknown[], now: unknown[], out: string[]) {
  if (recorded.some(isObject) || now.some(isObject)) {
    if (recorded.length !== now.length)
      out.push(`${path}: ${recorded.length} recorded, ${now.length} now`)
    for (let at = 0; at < Math.min(recorded.length, now.length); at++)
      censusDifferences(recorded[at], now[at], `${path}[${at}]`, out)
    return
  }
  const was = recorded.map(shown),
    is = now.map(shown)
  const lost = lacking(was, is),
    gained = lacking(is, was)
  if (lost.length || gained.length) {
    const parts = [
      lost.length ? `lost ${fewOf(lost)}` : '',
      gained.length ? `gained ${fewOf(gained)}` : '',
    ]
    out.push(`${path}: ${parts.filter(Boolean).join('; ')}`)
    return
  }
  const at = was.findIndex((item, i) => item !== is[i])
  if (at >= 0)
    out.push(
      `${path}: the same facts in another order, first at [${at}]: "${was[at]}" recorded, "${is[at]}" now`,
    )
}

/**
 * Every fact of `now` that differs from `recorded`, each a sentence naming where (`path`): a key
 * present on one side alone, a value changed, a list's facts lost, gained or reordered (`listDifferences`).
 * None when the census holds.
 */
export function censusDifferences(
  recorded: unknown,
  now: unknown,
  path = 'census',
  out: string[] = [],
): string[] {
  if (Array.isArray(recorded) && Array.isArray(now)) {
    listDifferences(path, recorded, now, out)
    return out
  }
  if (isObject(recorded) && isObject(now) && !Array.isArray(recorded) && !Array.isArray(now)) {
    for (const key of [...new Set([...Object.keys(recorded), ...Object.keys(now)])].sort())
      censusDifferences(recorded[key], now[key], `${path}.${key}`, out)
    return out
  }
  if (JSON.stringify(recorded) !== JSON.stringify(now))
    out.push(`${path}: ${shown(recorded)} recorded, ${shown(now)} now`)
  return out
}
