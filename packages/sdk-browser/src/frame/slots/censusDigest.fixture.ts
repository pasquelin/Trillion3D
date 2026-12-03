// The census's digest: a run's record cut into its parts — each frame's lists, the programs, the live
// list, the metrics… —, each held as the hash of its canonical JSON and its count, what the committed
// golden holds; and which parts moved between two digests. Read by the golden's check
// (`census.fixture.ts`) and the census's proofs.
import { asJson, hashOfData, isRecord } from './censusData.fixture.ts'

/** The items of a part: a list's entries, a record's keys, one for a value. */
const countOf = (value: unknown) =>
  Array.isArray(value) ? value.length : isRecord(value) ? Object.keys(value).length : 1

/**
 * The parts of a run's record, each by its path: an element of a list of records (a session's frames,
 * an occlusion's images) gives a part for each of its lists (`frames[2].commands`) and one of its
 * other values (`frames[2]`: its name, verdict, what it owes); a record of lists gives a part for each
 * (`opening.commands`); anything else is one part (`pipelines`, `metrics`).
 */
function partsOf(record: unknown): [string, unknown][] {
  if (!isRecord(record)) return [['record', record]]
  const parts: [string, unknown][] = []
  for (const key of Object.keys(record).sort()) {
    const value = record[key]
    if (Array.isArray(value) && value.length > 0 && value.every(isRecord))
      value.forEach((item, at) => {
        const values: Record<string, unknown> = {}
        for (const field of Object.keys(item).sort())
          if (Array.isArray(item[field])) parts.push([`${key}[${at}].${field}`, item[field]])
          else values[field] = item[field]
        parts.push([`${key}[${at}]`, values])
      })
    else if (isRecord(value) && countOf(value) > 0 && Object.values(value).every(Array.isArray))
      for (const field of Object.keys(value).sort()) parts.push([`${key}.${field}`, value[field]])
    else parts.push([key, value])
  }
  return parts
}

/** A run's digest: for each part of its record (`partsOf`), the hash of the part's canonical JSON and
 *  its count of items, as `<hash> <count>`. */
export type CensusDigest = Record<string, string>

/** The digest of a run's record (`CensusDigest`), read as the golden holds it. */
export const digestOf = (record: unknown): CensusDigest =>
  Object.fromEntries(
    partsOf(asJson(record)).map(([part, value]) => [
      part,
      `${hashOfData(value)} ${countOf(value)}`,
    ]),
  )

/** Every part whose digest moved between `recorded` and `now`, each a sentence naming it under
 *  `path`: moved, gone or new. */
export function digestDifferences(recorded: CensusDigest, now: CensusDigest, path: string) {
  const out: string[] = []
  for (const part of [...new Set([...Object.keys(recorded), ...Object.keys(now)])].sort()) {
    const was = recorded[part],
      is = now[part]
    if (was === is) continue
    out.push(`${path}.${part}: ${was ?? 'absent'} recorded, ${is ?? 'absent'} now`)
  }
  return out
}
