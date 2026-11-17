// The ratchet of `check:own-names`: today's hits counted per file and term, and the counts set
// against the baseline that falls to empty with the rename.
import type { Hit } from './own-names-hits.ts'

/** Hits counted per file and term, both in name order. */
export type Counts = Record<string, Record<string, number>>

const byName = <T>(record: Record<string, T>) =>
  Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)))

export function countsOf(hits: readonly Hit[]): Counts {
  const counts: Counts = {}
  for (const { file, term } of hits) {
    const terms = (counts[file] ??= {})
    terms[term] = (terms[term] ?? 0) + 1
  }
  const sorted = Object.entries(counts).map(([file, terms]) => [file, byName(terms)] as const)
  return byName(Object.fromEntries(sorted))
}

/** A file's count of a term against the baseline's, which stands at zero where it names none. */
type Change = { file: string; term: string; count: number; allowed: number }

/** The counts above the baseline, a new file's included, and the ones below it. */
export function ratchet(baseline: Counts, counts: Counts) {
  const risen: Change[] = []
  const fallen: Change[] = []
  for (const file of new Set([...Object.keys(baseline), ...Object.keys(counts)]))
    for (const term of Object.keys({ ...baseline[file], ...counts[file] })) {
      const count = counts[file]?.[term] ?? 0
      const allowed = baseline[file]?.[term] ?? 0
      if (count > allowed) risen.push({ file, term, count, allowed })
      else if (count < allowed) fallen.push({ file, term, count, allowed })
    }
  return { risen, fallen }
}
