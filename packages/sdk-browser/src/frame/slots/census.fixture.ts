// THE FRAME CENSUS'S FILES: the committed golden, the digest of every run (`censusDigest`), and the
// untracked detail beside it, today's whole records folded, under the same digest; a run checked
// against them — recorded, or compared, the parts that moved named, then the facts where the detail of
// that golden is there. What pins a frame before a pass moves into a module, and proves after the move
// that nothing of the frame did (`census.test.ts`); the facts a run records are `censusFacts`'.
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { asJson, isRecord, stableOf } from './censusData.fixture.ts'
import { censusDifferences } from './censusDifferences.fixture.ts'
import { digestDifferences, digestOf, type CensusDigest } from './censusDigest.fixture.ts'

/** Whether two records hold the same facts, their names aside. */
const sameFacts = (a: Record<string, unknown>, b: Record<string, unknown>) =>
  JSON.stringify(stableOf({ ...a, name: undefined })) ===
  JSON.stringify(stableOf({ ...b, name: undefined }))

/**
 * A run's record as the detail holds it: in each list of records, an element whose facts are those of
 * the element before it, its name aside, is held as its name and `sameAs` that one's (a still frame
 * that repeats the frame before). Nothing is lost: `unfoldRecord` gives the record back.
 */
export function foldRecord(record: unknown): unknown {
  if (!isRecord(record)) return record
  const folded: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record))
    folded[key] =
      Array.isArray(value) && value.every(isRecord)
        ? value.map((item, at) =>
            at > 0 && sameFacts(item, value[at - 1])
              ? { name: item.name, sameAs: value[at - 1].name }
              : item,
          )
        : value
  return folded
}

/** The record `foldRecord` folded, whole again: each element held `sameAs` the one before is that
 *  one, its own name kept. */
export function unfoldRecord(record: unknown): unknown {
  if (!isRecord(record)) return record
  const whole: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(record)) {
    if (!Array.isArray(value)) {
      whole[key] = value
      continue
    }
    const items: unknown[] = []
    for (const item of value) {
      const before = items.at(-1)
      items.push(
        isRecord(item) && 'sameAs' in item && isRecord(before)
          ? { ...before, name: item.name }
          : item,
      )
    }
    whole[key] = items
  }
  return whole
}

/** Where a census is kept: the committed golden, the digest of every run (`digestOf`), and the detail
 *  beside it, today's whole records, which a record run writes and git never tracks. */
export interface CensusFiles {
  golden: URL
  detail: URL
}

/** The detail a record run writes beside the golden: the digest of each run it holds, which says
 *  which golden it details, and each run's record, folded (`foldRecord`). */
interface CensusDetail {
  digest: Record<string, Record<string, CensusDigest>>
  runs: Record<string, Record<string, unknown>>
}

/** This folder's census files. */
const CENSUS_FILES: CensusFiles = {
  golden: new URL('./census.golden.json', import.meta.url),
  detail: new URL('./census.detail.json', import.meta.url),
}

/** Whether this run records the census (`CENSUS_RECORD=1`) rather than compares with it. */
export const CENSUS_RECORDING = process.env.CENSUS_RECORD === '1'

/** The command that records the census, said where it is missing or behind. */
const RECORD =
  'CENSUS_RECORD=1 node --experimental-strip-types --test packages/sdk-browser/src/frame/slots/census.test.ts'

/** What a failure says where no detail of the golden is there to name the facts that moved. */
const NO_DETAIL = `No detail of this golden is here to name the facts that moved: on the commit that last wrote census.golden.json (git log -1 -- packages/sdk-browser/src/frame/slots/census.golden.json), record it with ${RECORD}, then run the census again on your change.`

/** The JSON `file` holds, none where it is missing. */
const readJson = <T>(file: URL) =>
  existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : undefined

/** `value` written into `file` as the formatter lays JSON out. */
const writeJson = (file: URL, value: unknown) =>
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`)

/** `table` with `section`'s run `name` set to `value`, its sections and their runs sorted. */
function withRun<T>(
  table: Record<string, Record<string, T>>,
  section: string,
  name: string,
  value: T,
) {
  const sortedBy = <V>(of: Record<string, V>) =>
    Object.fromEntries(
      Object.keys(of)
        .sort()
        .map((key) => [key, of[key]]),
    )
  return sortedBy({ ...table, [section]: sortedBy({ ...table[section], [name]: value }) })
}

/** The golden's runs, as `<section>: <name>`, sorted; none where it is missing. */
export function recordedRuns(files: CensusFiles = CENSUS_FILES) {
  const golden = readJson<Record<string, Record<string, CensusDigest>>>(files.golden)
  return (
    golden &&
    Object.entries(golden)
      .flatMap(([section, runs]) => Object.keys(runs).map((name) => `${section}: ${name}`))
      .sort()
  )
}

/**
 * The census `record` of `section`'s run `name` against `files`. While `recording`: its digest written
 * into the golden and its record, folded, into the detail with the same digest. Otherwise its digest
 * compared with the golden's: a golden that is missing, or holds no such run, fails saying how to
 * record it; one that differs fails naming every part that moved (`digestDifferences`), then, where
 * the detail beside it holds this run under the golden's digest, every fact that moved
 * (`censusDifferences`) — a detail of another golden is never read —, else how to get such a detail.
 */
export function checkCensus(
  files: CensusFiles,
  recording: boolean,
  section: string,
  name: string,
  record: unknown,
) {
  const now = asJson(record)
  const digest = digestOf(now)
  const golden = readJson<Record<string, Record<string, CensusDigest>>>(files.golden)
  if (recording) {
    const detail = readJson<CensusDetail>(files.detail) ?? { digest: {}, runs: {} }
    writeJson(files.golden, withRun(golden ?? {}, section, name, digest))
    writeJson(files.detail, {
      digest: withRun(detail.digest, section, name, digest),
      runs: withRun(detail.runs, section, name, foldRecord(now)),
    })
    return
  }
  if (!golden)
    assert.fail(
      `No frame census at ${fileURLToPath(files.golden)}: record it on today's code with ${RECORD}`,
    )
  const recorded = golden[section]?.[name]
  if (recorded === undefined)
    assert.fail(`The frame census holds no ${section} "${name}": record it with ${RECORD}`)
  const moved = digestDifferences(recorded, digest, `${section}.${name}`)
  if (!moved.length) return
  const detail = readJson<CensusDetail>(files.detail)
  const detailDigest = detail?.digest[section]?.[name]
  const detailed =
    detailDigest !== undefined && digestDifferences(detailDigest, recorded, '').length === 0
  const lines = [
    `${section} "${name}" differs from its census in ${moved.length} parts:`,
    ...moved.slice(0, 40),
  ]
  if (detailed) {
    const exact = censusDifferences(
      unfoldRecord(detail?.runs[section]?.[name]),
      now,
      `${section}.${name}`,
    )
    lines.push('The facts that moved, from the detail of this golden:')
    for (const fact of exact.slice(0, 40)) lines.push(fact)
  } else lines.push(NO_DETAIL)
  assert.fail(lines.join('\n'))
}

/** The census `record` of `section`'s run `name` against this folder's files, as this run asks
 *  (`CENSUS_RECORDING`). */
export const assertCensus = (section: string, name: string, record: unknown) =>
  checkCensus(CENSUS_FILES, CENSUS_RECORDING, section, name, record)
