/**
 * WHICH FUNCTIONS MAY STAY OVER THE BOUND, and on what terms.
 *
 * A few functions cannot be split without hiding what they do: a shader assembled in one piece, a
 * table of passes walked in order. Such a function is named in `check-cohesion-baseline.json`, by
 * hand, with the size it may not pass and the reason it stays. Only a function named once in its
 * file can be: one whose name repeats (`~2` and on) or that has none (`line N`) is named first. An
 * entry with no reason, a size that is not a number or such a key is refused.
 *
 * The list is a ratchet. Each measure may reach the larger of its entry and the bound, never more;
 * a function that shrank on a measure over the bound, came under it, or went is reported until its
 * entry is lowered or removed, so the list only ever falls.
 */
import { join } from 'node:path'
import { readJson } from '../git/repository-files.ts'
import type { Fn } from './check-cohesion-measure.ts'

/** The list, from the repository's root. */
export const BASELINE = 'scripts/check/check-cohesion-baseline.json'

/** A function allowed over a bound: `function` is `<file>::<name>`, then the size it may not pass. */
export interface CohesionException {
  function: string
  lines: number
  complexity: number
  reason: string
}

/** A function measured over a bound, keyed as an exception names it; `touched` when the branch
 *  changed one of its lines (or the whole tree is read). */
export interface OverFunction extends Fn {
  file: string
  key: string
  touched: boolean
}

/** The two bounds a function answers to. */
export type Bound = { lines: number; complexity: number }

/** What the gate has to say of the functions over the bound against the exceptions. */
export interface ExceptionReport {
  /** Touched, over the bound and named nowhere. */
  fresh: OverFunction[]
  /** Named, and grown past its entry. */
  grown: { fn: OverFunction; entry: CohesionException }[]
  /** Named in a file read, and now smaller than its entry, under the bound, or gone. */
  stale: CohesionException[]
  /** Entries the gate cannot hold a function to, each with why. */
  refused: { entry: CohesionException; why: string }[]
}

/** The exceptions `root` allows. */
export const readExceptions = (root: string): CohesionException[] =>
  readJson(join(root, BASELINE)) as CohesionException[]

/** The file part of an exception's key. */
const fileOf = (key: string) => key.slice(0, key.indexOf('::'))

/** Why an entry cannot hold a function, or null when it can. */
function refusalOf(entry: CohesionException): string | null {
  const { function: key, lines, complexity, reason } = entry
  if (typeof key !== 'string' || !key.includes('::')) return 'it names no `<file>::<name>`'
  if (/~\d+$|::line \d+$/.test(key))
    return 'its function has no name of its own in its file: name it first'
  if (!Number.isFinite(lines) || !Number.isFinite(complexity)) return 'its size is not two numbers'
  if (typeof reason !== 'string' || !reason.trim()) return 'it gives no reason'
  return null
}

/** The functions over `bound` of the files `read` holds beside the exceptions: an exception of a
 *  file not read is neither checked nor stale, and only a touched function is fresh. */
export function judgeExceptions(
  over: readonly OverFunction[],
  exceptions: readonly CohesionException[],
  bound: Bound,
  read: (file: string) => boolean,
): ExceptionReport {
  const refused = exceptions.flatMap((entry) => {
    const why = refusalOf(entry)
    return why ? [{ entry, why }] : []
  })
  const held = exceptions.filter((entry) => !refusalOf(entry))
  const allowed = new Map(held.map((entry) => [entry.function, entry]))
  const measured = new Map(over.map((fn) => [fn.key, fn]))
  const grown: ExceptionReport['grown'] = []
  for (const fn of over) {
    const entry = allowed.get(fn.key)
    if (!entry) continue
    if (
      fn.lines > Math.max(entry.lines, bound.lines) ||
      fn.complexity > Math.max(entry.complexity, bound.complexity)
    )
      grown.push({ fn, entry })
  }
  // A measure the entry holds over the bound that fell, or a function no longer over at all.
  const shrank = (fn: OverFunction | undefined, entry: CohesionException) =>
    !fn ||
    (entry.lines > bound.lines && fn.lines < entry.lines) ||
    (entry.complexity > bound.complexity && fn.complexity < entry.complexity)
  return {
    fresh: over.filter((fn) => fn.touched && !allowed.has(fn.key)),
    grown,
    stale: held.filter(
      (entry) => read(fileOf(entry.function)) && shrank(measured.get(entry.function), entry),
    ),
    refused,
  }
}
