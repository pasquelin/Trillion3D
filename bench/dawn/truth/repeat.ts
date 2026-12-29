// How well a truth repeats (#1573): the same `--truth` drawn `--times` times at each machine load
// asked — idle, and under a CPU-heavy job that keeps every core busy —, each drawing in its own
// folder emptied first, the 1-minute load and the processes busy logged at its start and end; then
// every camera any drawing has held to the first drawing's, to the bit: the pixels that differ and
// the largest step. A reference that repeats shows 0 everywhere.
//
//   node bench/dawn/truth/repeat.ts <page> --scenario <s> [--times 5] [--loads idle,cpu] [-- <run.ts flags>]
//
// Its drawings go under `.mesure/out/truth-repeat/<page>-<scenario>/<load>-<n>`, to delete once
// their numbers are posted.
import { spawn, spawnSync, type ChildProcess } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { availableParallelism, loadavg } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { decodePng } from '../../../packages/sdk-node/src/image/png.mts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'
import { measureOutput } from '../../core/paths.ts'
import { pixelsApart } from '../report/abPairs.ts'

const USAGE =
  'usage: repeat.ts <page> --scenario <s> [--times <n ≥ 1>] [--loads idle,cpu] [-- <run.ts flags>]'

/** The loads a drawing can be made at: the machine left alone, every core kept busy (`cpuLoad`). */
const LOADS = new Set(['idle', 'cpu'])

/** The command line read: the page, its scenario, the drawings at each load, the loads, and the
 *  flags handed on to `run.ts`; refused with the usage where any is missing or out of its range. */
export function repeatOptions(args: readonly string[]) {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      scenario: { type: 'string' },
      times: { type: 'string', default: '5' },
      loads: { type: 'string', default: 'idle,cpu' },
    },
  })
  const [page, ...flags] = positionals
  const times = Number(values.times)
  const loads = values.loads.split(',')
  if (!page || !values.scenario || !Number.isInteger(times) || times < 1) throw new Error(USAGE)
  if (!loads.every((load) => LOADS.has(load)) || new Set(loads).size !== loads.length)
    throw new Error(USAGE)
  return { page, scenario: values.scenario, times, loads, flags }
}

/** The cameras of the truth folders, by the name of their PNG: every one any of them drew. */
export const camerasOf = (drawings: readonly string[]) =>
  [
    ...new Set(
      drawings.flatMap((dir) =>
        existsSync(dir) ? readdirSync(dir).filter((file) => file.endsWith('.png')) : [],
      ),
    ),
  ].sort()

type Rgba = Parameters<typeof pixelsApart>[0]

const imageOf = (file: string) => (existsSync(file) ? decodePng(readFileSync(file)) : undefined)

/** A drawing's spread from the first on one camera, to the bit: its pixels apart and its largest
 *  step (`pixelsApart`), `missing` where it drew none, `first missing` where the first drew none,
 *  `resized` where its size differs. */
export function spreadOf(base: Rgba | undefined, other: Rgba | undefined) {
  if (!base) return 'first missing\tfirst missing'
  if (!other) return 'missing\tmissing'
  if (other.width !== base.width || other.height !== base.height) return 'resized\tresized'
  const { differing, worst } = pixelsApart(base, other)
  return `${differing}\t${worst}`
}

/** Each drawing's spread from the first, camera by camera (`spreadOf`). */
function spreads(drawings: readonly string[]) {
  const [first, ...rest] = drawings
  const rows: string[] = []
  for (const camera of camerasOf(drawings)) {
    const base = imageOf(join(first!, camera))
    for (const drawing of rest)
      rows.push(`${camera}\t${drawing}\t${spreadOf(base, imageOf(join(drawing, camera)))}`)
  }
  return rows
}

/** The program that keeps a core busy until it is stopped, or its parent `pid` is gone — a run
 *  killed at its bound —: never left turning alone. */
export const busyCore = (pid: number) => `while (process.ppid === ${pid});`

/** A job that keeps every core busy until it is stopped: the machine under load. */
function cpuLoad(): ChildProcess[] {
  return Array.from({ length: availableParallelism() }, () =>
    spawn(process.execPath, ['-e', busyCore(process.pid)], { stdio: 'ignore' }),
  )
}

/** Stops the job `cpuLoad` started: its own processes, by their PID. */
const stop = (load: ChildProcess[]) => load.forEach((child) => child.kill())

/** The processes of `ps`'s CPU column, one a line, past half a core. */
export const busyOf = (column: string) =>
  column.split('\n').filter((line) => Number(line) >= 50).length

/** How `ps` is run: a command, its arguments and its options, its output read. */
type Run = (
  command: string,
  args: string[],
  options: { encoding: 'utf8'; env: NodeJS.ProcessEnv },
) => { stdout?: string | null }

/** The processes past half a core (`busyOf`), `ps` read in the C locale: its decimal point a
 *  point whatever language the machine speaks (a comma reads as no number). */
export const processesBusy = (
  run: Run = (command, args, options) => spawnSync(command, args, options),
) =>
  busyOf(
    run('ps', ['-A', '-o', '%cpu='], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } })
      .stdout ?? '',
  )

/** The machine's load: the 1-minute average and the processes past half a core. */
const loadNow = () => `load ${loadavg()[0]!.toFixed(1)}, ${processesBusy()} processes busy`

/** The command line of `run.ts` drawing the truth into `dir`, made absolute, as a scenario given as
 *  a file is: `run.ts` runs from the repository's root, where a relative path would name another. */
export const drawArgs = (options: ReturnType<typeof repeatOptions>, dir: string) => [
  join(REPOSITORY_ROOT, 'bench/dawn/run.ts'),
  options.page,
  '--scenario',
  options.scenario.endsWith('.json') ? resolve(options.scenario) : options.scenario,
  '--truth',
  '--truth-dir',
  resolve(dir),
  ...options.flags,
]

/** Draws the truth's `n`th drawing at load `load` into its folder under `root`, emptied first,
 *  from the repository's root; returns that folder. */
function draw(options: ReturnType<typeof repeatOptions>, root: string, load: string, n: number) {
  const name = `${load}-${n}`,
    dir = join(root, name)
  rmSync(dir, { recursive: true, force: true })
  const job = load === 'cpu' ? cpuLoad() : []
  console.log(`${name}: ${loadNow()} at its start`)
  try {
    const run = spawnSync(process.execPath, drawArgs(options, dir), {
      stdio: 'inherit',
      cwd: REPOSITORY_ROOT,
    })
    if (run.status !== 0) throw new Error(`${name}: the truth was not drawn (${run.status})`)
  } finally {
    stop(job)
  }
  console.log(`${name}: ${loadNow()} at its end`)
  return dir
}

/** The name of the folder a repeat draws in: its page's, and its scenario's, that of its file where it is given as one. */
export const folderOf = ({ page, scenario }: { page: string; scenario: string }) =>
  `${page}-${basename(scenario, '.json')}`

function main() {
  const options = repeatOptions(process.argv.slice(2))
  const root = resolve(measureOutput('truth-repeat', folderOf(options)))
  const drawings: string[] = []
  for (const load of options.loads)
    for (let n = 1; n <= options.times; n++) drawings.push(draw(options, root, load, n))
  console.log('camera\tdrawing\tpixels apart from the first\tlargest step')
  for (const row of spreads(drawings)) console.log(row)
}

if (import.meta.main) main()
