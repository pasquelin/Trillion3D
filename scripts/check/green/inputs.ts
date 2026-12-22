import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { availableParallelism, release } from 'node:os'
import { dirname, join, sep } from 'node:path'
import type { Look } from './fs-calls.ts'
import type { Line } from './log-lines.ts'

// The inputs of a test: what it read as it ran, named, and what each holds now. A test whose every
// input holds what it held when it was last green does the same thing again: a program that reads
// the same takes the same path, so it reads nothing new either. That is why the inputs a run read
// are enough, and no graph of imports has to be guessed: barrels, dynamic imports and fixtures are
// among them because the run loaded them.

/** An input: `env NAME`, or a look and an absolute path (`content /repository/package.json`). */
export type Input = string

const hash = (text: string | Buffer) => createHash('sha256').update(text).digest('hex').slice(0, 32)

/** What an input holds, and when that last changed, in milliseconds. */
interface Held {
  state: string
  since: number
}

/** What cannot be told, refused or a loop of links: changed at every reading, so never recorded. */
const UNREADABLE: Held = { state: 'unreadable', since: Infinity }

const missing = (error: unknown) =>
  ['ENOENT', 'ENOTDIR'].includes(String((error as NodeJS.ErrnoException).code))

const changedAt = (path: string): number =>
  Math.max(fs.lstatSync(path).ctimeMs, fs.statSync(path).ctimeMs)

/** A path that is not there: its folder tells since when, or the nearest one above that is. */
function absent(path: string): Held {
  let folder = dirname(path)
  while (!fs.existsSync(folder) && folder !== dirname(folder)) folder = dirname(folder)
  return { state: 'absent', since: fs.statSync(folder).ctimeMs }
}

/** The names under `path`, each folder's marked, and the last change of a folder read. */
function names(path: string, deep: boolean): Held {
  let since = changedAt(path)
  const found = fs
    .readdirSync(path, { withFileTypes: true })
    .sort((left, right) => (left.name < right.name ? -1 : 1))
    .map((entry) => {
      if (!entry.isDirectory()) return entry.name
      if (!deep) return `${entry.name}/`
      const under = names(join(path, entry.name), true)
      since = Math.max(since, under.since)
      return `${entry.name}/${under.state}`
    })
  return { state: hash(JSON.stringify(found)), since }
}

/** Reads what inputs hold. A file's bytes are read once for as long as its times and size stand. */
export function inputReader(env: NodeJS.ProcessEnv = process.env) {
  const contents = new Map<string, { stamp: string; state: string }>()
  const content = (path: string): Held => {
    const stats = fs.statSync(path)
    if (stats.isDirectory()) {
      const tree = names(path, true)
      const files = fs
        .readdirSync(path)
        .sort()
        .map((name) => content(join(path, name)))
      return {
        state: hash([tree.state, ...files.map(({ state }) => state)].join()),
        since: files.reduce((last, { since }) => Math.max(last, since), tree.since),
      }
    }
    // A pipe or a device gives no bytes twice.
    if (!stats.isFile()) return UNREADABLE
    const stamp = [stats.size, stats.ctimeMs, stats.mtimeMs, stats.ino].join()
    const known = contents.get(path)
    const state = known?.stamp === stamp ? known.state : hash(fs.readFileSync(path))
    if (state !== known?.state || stamp !== known.stamp) contents.set(path, { stamp, state })
    return { state, since: changedAt(path) }
  }
  const times = ({ mtimeMs, size, mode }: fs.Stats) => [mtimeMs, size, mode].join()
  const looks: Record<Look, (path: string) => Held> = {
    content,
    stat: (path) => ({ state: times(fs.statSync(path)), since: changedAt(path) }),
    lstat: (path) => ({ state: times(fs.lstatSync(path)), since: changedAt(path) }),
    exists: (path) => ({
      state: fs.statSync(path).isDirectory() ? 'folder' : 'file',
      since: changedAt(path),
    }),
    // Seen absent by the test: still so, nothing came and went that could matter.
    absent: (path) =>
      fs.existsSync(path) ? { state: 'there', since: Infinity } : { state: 'absent', since: 0 },
    names: (path) => names(path, false),
    tree: (path) => names(path, true),
    real: (path) => ({ state: fs.realpathSync(path), since: fs.lstatSync(path).ctimeMs }),
  }
  return (input: Input): Held => {
    const space = input.indexOf(' ')
    const kind = input.slice(0, space)
    const named = input.slice(space + 1)
    if (kind === 'env') return { state: hash(JSON.stringify(env[named] ?? null)), since: 0 }
    try {
      return looks[kind as Look](named)
    } catch (error) {
      if (missing(error)) return absent(named)
      return UNREADABLE
    }
  }
}

type InputReader = ReturnType<typeof inputReader>

/** Folds what inputs hold into one digest, whatever order they come in: the bits of each one's
 *  hash, name and state together, added without carry. No input may come twice. */
export function foldDigest() {
  const words = new Uint32Array(4)
  return {
    add(hashed: Uint32Array): void {
      for (let at = 0; at < 4; at++) words[at]! ^= hashed[at]!
    },
    digest: () => [...words].map((word) => word.toString(16).padStart(8, '0')).join(''),
  }
}

/** The hash of `input` holding `state`, for `foldDigest`. */
export const heldHash = (input: Input, state: string): Uint32Array =>
  new Uint32Array(createHash('sha256').update(`${input}\n${state}`).digest().buffer.slice(0, 16))

/** The packages installed for `root`: the lockfile stands for them (`environmentKey`). A link to
 *  one of the repository's own packages is no such file. */
const installed = (root: string, path: string) =>
  path.startsWith(join(root, 'node_modules') + sep) &&
  !/[\\/]node_modules[\\/](?:@trillion3d[\\/]|\.(?!pnpm[\\/]))/.test(path)

/** What a test file took, in milliseconds: of processor, in its own process, and from its start to
 *  its end. */
export interface Took {
  cpuMs: number
  wallMs: number
}

/** What a finished run of a test tells: its inputs, the digest of what they hold and the time it
 *  took; or why they cannot be known. */
type RunRead = { inputs: Input[]; digest: string; took: Took } | { unknown: string; took?: Took }

/** A file written this near the start of a run may carry a time from before it: the clock of a
 *  file system is coarser than the process's. */
const CLOCK_MARGIN_MS = 100

/** Reads the log of one run of a test (`observe.ts`): its inputs as `read` finds them now, each
 *  refused when it changed since the run began, for the run may have read what it held before. */
export function runRead(root: string, lines: readonly Line[], read: InputReader): RunRead {
  const start = lines.find((line) => line[0] === 'start')?.[1]
  const exit = lines.find((line) => line[0] === 'exit')
  if (start === undefined || !exit) return { unknown: 'its process did not end by itself' }
  const [, code, cpuMs, wallMs] = exit
  const took = { cpuMs, wallMs }
  const unknown = (why: string) => ({ unknown: why, took })
  if (code !== 0) return unknown(`its process ended with ${code}`)
  const count = (kind: Line[0]) => lines.filter((line) => line[0] === kind).length
  if (count('worker') !== count('thread')) return unknown('a worker thread nobody watched')
  // An input, and whether the test had made it before it looked: its own product then.
  const inputs = new Map<Input, boolean>()
  const made = new Set<string>()
  const folders: string[] = []
  const add = (kind: Look, path: string) => {
    if (installed(root, path) || inputs.has(`${kind} ${path}`)) return
    const own = made.has(path) || folders.some((folder) => path.startsWith(folder + sep))
    inputs.set(`${kind} ${path}`, own)
  }
  for (const line of lines)
    if (line[0] === 'unknown') return unknown(line[1])
    else if (line[0] === 'env') inputs.set(`env ${line[1]}`, false)
    else if (line[0] === 'made') made.add(line[1])
    else if (line[0] === 'fresh') folders.push(line[1])
    else if (line[0] === 'look') add(line[1], line[2])
  const kept: Input[] = []
  const { add: fold, digest } = foldDigest()
  for (const [input, own] of inputs) {
    const { state, since } = read(input)
    const during = since >= start - CLOCK_MARGIN_MS
    // Its own product, gone or made by this run: what the run did decides it, not the disk.
    if (own && (during || state === 'absent')) continue
    if (during) return unknown(`changed as it ran: ${input}`)
    kept.push(input)
    fold(heldHash(input, state))
  }
  return { inputs: kept, digest: digest(), took }
}

/** Variables Node.js itself reads before any program runs, so that no log names them. */
const EARLY_VARIABLES = /^(?:NODE_|TZ$|LANG$|LC_)/

/** What every test of a run stands on: Node.js, the machine, the installed packages, and the code
 *  that watches the tests, whose fix makes what it had recorded worthless. */
export function environmentKey(
  root: string,
  env: NodeJS.ProcessEnv = process.env,
  node = process.version,
): string {
  const read = inputReader(env)
  const files = ['pnpm-lock.yaml', 'node_modules/.pnpm/lock.yaml', 'scripts/check/green']
  return hash(
    JSON.stringify([
      [node, process.platform, process.arch, release(), availableParallelism()],
      Object.entries(env)
        .filter(([name]) => EARLY_VARIABLES.test(name))
        .sort(([left], [right]) => (left < right ? -1 : 1)),
      files.map((file) => read(`content ${join(root, file)}`).state),
    ]),
  )
}
