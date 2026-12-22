import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import {
  environmentKey,
  foldDigest,
  heldHash,
  inputReader,
  type Input,
  type Took,
} from './inputs.ts'

// The record of green tests: for each test file last seen green in this worktree, the inputs it
// read and the digest of what they held. `check:changed` leaves out a test whose digest still
// stands (`greenAmong`); the CI never opens the record. It is a journal, a line per event, appended
// as each test ends: a run cut short keeps what it had proved. One per worktree: a test looks at
// file times, which differ from one checkout to the next.

/** Where `root` keeps its record: in a folder git ignores, gone with the installation it tells of. */
export const recordPath = (root: string) => join(root, 'node_modules/.cache/green-tests/record')

/** A test last seen green: what it stood on (`environmentKey`), the digest of its inputs, and their
 *  numbers in the record's one list, as runs of neighbours: a first number, how many follow it, and
 *  so on. One test loads thousands of files, most of them the ones another loads. */
interface Green {
  environment: string
  digest: string
  inputs: number[]
}

interface GreenRecord {
  inputs: Input[]
  tests: Map<string, Green>
  /** The time each test file last took, green or not. */
  times: Map<string, Took>
}

/** A line of the journal: an input, numbered by its rank; a green test; a test not green, or
 *  green on inputs nobody knows, and why; the time a test took. */
type Entry =
  | ['input', Input]
  | ['green', string, string, string, number[]]
  | ['not green', string, string]
  | ['took', string, Took]

/** `ranks` as runs of neighbours (`Green`). */
function runsOf(ranks: readonly number[]): number[] {
  const runs: number[] = []
  let next = -1
  for (const rank of [...ranks].sort((left, right) => left - right)) {
    if (rank === next) runs[runs.length - 1]!++
    else runs.push(rank, 1)
    next = rank + 1
  }
  return runs
}

/** The numbers `runs` stand for. */
function* ranksOf(runs: readonly number[]): Generator<number> {
  for (let at = 0; at < runs.length; at += 2)
    for (let more = 0; more < runs[at + 1]!; more++) yield runs[at]! + more
}

const text = (entries: readonly Entry[]) =>
  entries.map((entry) => `${JSON.stringify(entry)}\n`).join('')

/** The entry `line` holds; none where it holds anything else, cut short or damaged. */
function entryOf(line: string): Entry | undefined {
  let read: unknown
  try {
    read = JSON.parse(line)
  } catch {
    return undefined
  }
  if (!Array.isArray(read) || typeof read[1] !== 'string') return undefined
  const [kind, , second, , last] = read as unknown[]
  const took = second as Took | null | undefined
  const whole =
    kind === 'input' ||
    kind === 'not green' ||
    (kind === 'green' && Array.isArray(last)) ||
    (kind === 'took' && typeof took?.cpuMs === 'number' && typeof took.wallMs === 'number')
  return whole ? (read as Entry) : undefined
}

/** The record at `path`, empty where there is none. A line cut by a killed run ends the reading of
 *  that line alone. */
export function readRecord(path: string): GreenRecord {
  const record: GreenRecord = { inputs: [], tests: new Map(), times: new Map() }
  let journal: string
  try {
    journal = readFileSync(path, 'utf8')
  } catch {
    return record
  }
  for (const line of journal.split('\n')) {
    const entry = entryOf(line)
    if (!entry) continue
    if (entry[0] === 'input') record.inputs.push(entry[1])
    else if (entry[0] === 'took') record.times.set(entry[1], entry[2])
    else if (entry[0] === 'not green') {
      record.tests.delete(entry[1])
      record.times.delete(entry[1])
    } else {
      const [, test, environment, digest, inputs] = entry
      record.tests.set(test, { environment, digest, inputs })
    }
  }
  return record
}

/** Opens the record of `root` for one run to write in: first written again whole, without the lines
 *  a later one replaced, those of a test file that is gone, nor one cut short, on which the numbers
 *  of the inputs would slip. Were they to slip even so, a digest of other inputs matches nothing:
 *  the test runs. */
export function openRecord(root: string) {
  const path = recordPath(root)
  const isThere = (test: string) => existsSync(join(root, test))
  const { inputs, tests, times } = readRecord(path)
  mkdirSync(dirname(path), { recursive: true })
  const rank = new Map<Input, number>()
  const numbered = (entries: Entry[], names: readonly Input[]): number[] =>
    runsOf(
      names.map((name) => {
        let at = rank.get(name)
        if (at === undefined) {
          rank.set(name, (at = rank.size))
          entries.push(['input', name])
        }
        return at
      }),
    )
  const kept: Entry[] = []
  for (const [test, green] of tests) {
    if (!isThere(test)) continue
    const ranks = numbered(
      kept,
      Array.from(ranksOf(green.inputs), (at) => inputs[at]!),
    )
    kept.push(['green', test, green.environment, green.digest, ranks])
  }
  for (const [test, took] of times) if (isThere(test)) kept.push(['took', test, took])
  writeFileSync(`${path}.new`, text(kept))
  renameSync(`${path}.new`, path)
  const append = (entries: Entry[]) => appendFileSync(path, text(entries))
  return {
    green(test: string, environment: string, digest: string, names: readonly Input[]): void {
      const entries: Entry[] = []
      const ranks = numbered(entries, names)
      append([...entries, ['green', test, environment, digest, ranks]])
    },
    notGreen: (test: string, why: string) => append([['not green', test, why]]),
    took: (test: string, took: Took) => append([['took', test, took]]),
  }
}

/** The tests of `tests` green on what they would read now: their digest, their environment and
 *  every input stand as they were recorded. */
export function greenAmong(
  root: string,
  tests: readonly string[],
  env: NodeJS.ProcessEnv = process.env,
): Set<string> {
  const record = readRecord(recordPath(root))
  if (!record.tests.size) return new Set()
  const environment = environmentKey(root, env)
  const read = inputReader(env)
  const hashes: Uint32Array[] = []
  return new Set(
    tests.filter((test) => {
      const green = record.tests.get(test)
      if (green?.environment !== environment) return false
      const { add, digest } = foldDigest()
      for (const at of ranksOf(green.inputs)) {
        const input = record.inputs[at]
        if (input === undefined) return false
        add((hashes[at] ??= heldHash(input, read(input).state)))
      }
      return digest() === green.digest
    }),
  )
}
