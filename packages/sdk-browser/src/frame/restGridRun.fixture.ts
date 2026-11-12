// THE REST GRID'S RUN: what a grid test holds of its runner and of its process. The runner's signal
// — its time limit fired, the file stops at the next row or tick, where a row's ticks would run on
// past it —; the row being played and the heap at its start — a row whose heap grows without end is
// stopped, its session with it —; the time and the ticks the file spent, printed at its end; and the
// lines a row writes to the error stream at once, so that a process that dies leaves its row.
import type { TestContext } from 'node:test'
import { writeSync } from 'node:fs'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import type { WhyImage } from '../diagnostic/why/types.ts'
import { ticked, type Grid } from './restGrid.fixture.ts'

/** The heap a row may grow by over its start: past it, read again after a full collection, the row
 *  stops — it allocates without end — and its session with it. */
export const HEAP_BOUND = 512 * 2 ** 20
/** The ticks between two readings of the heap. */
export const HEAP_EVERY = 10
// A full collection on demand, to tell garbage not yet collected from what a row holds: run only
// where a reading is past the bound.
setFlagsFromString('--expose-gc')
const collect = runInNewContext('gc') as () => void
const heapUsed = () => process.memoryUsage().heapUsed
export const mb = (bytes: number) => Math.round(bytes / 2 ** 20)

/** The row being played — its name, the heap at its start, what stopped it — and the file's run:
 *  the runner's signal, the time and the ticks at its start (`gridTest`). */
export const playing = {
  ...{ id: '', start: 0, stopped: '' },
  ...{ signal: undefined as AbortSignal | undefined, since: performance.now(), ticks: 0 },
}

/** `line` to the error stream at once: a process that dies of its heap leaves it. */
export function say(line: string) {
  try {
    writeSync(2, `${line}\n`)
  } catch {
    process.stderr.write(`${line}\n`)
  }
}

/** A grid test begun under `t`: the engine's warnings and the line each session closed names (its
 *  stand-ins swept, `sessionSweep.ts`: an engine's line by design, no row) silenced; the runner's
 *  signal held, so that its time limit stops the file at the next row or tick; its time and its
 *  ticks counted from here. */
export function gridTest(t: TestContext) {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(console, 'info', () => {})
  Object.assign(playing, { signal: t.signal, since: performance.now(), ticks: ticked.count })
}

/** Throws where the runner's time limit fired (`gridTest`), `where` named: the file stops there,
 *  its session closed by the caller's `finally`. */
export function heldByRunner(where: string) {
  if (playing.signal?.aborted)
    throw new Error(`the runner's time limit fired ${where}: the file stops here`)
}

/** Row `id` begun: its name and the heap said before it plays. */
export function begun(id: string) {
  say(`rest grid: ON ${id} (heap ${mb(heapUsed())} MB)`)
  Object.assign(playing, { id, start: heapUsed(), stopped: '' })
}

/** Whether the heap grew past the bound over the row's start, a full collection run: then the row
 *  stops and `grid`'s session with it, the images of its last tick (`last`, at `at`) named. */
export function allocatesWithoutEnd(grid: Grid, at: number, last: readonly WhyImage[]) {
  if (heapUsed() - playing.start <= HEAP_BOUND) return false
  collect()
  const grown = heapUsed() - playing.start
  if (grown <= HEAP_BOUND) return false
  const images = last.map(
    (image) =>
      `${image.role}:${image.view} ${image.verdict} because ${image.because} [${image.reasons}]`,
  )
  playing.stopped = `allocates without end: the heap ${mb(grown)} MB over the row's start at t${at}, past ${mb(HEAP_BOUND)} MB; its last tick: ${images.join('; ') || 'no image'}`
  grid.stopped = `the row "${playing.id}" allocated without end`
  return true
}

/** The file's last line: its rows by verdict, the ticks it drew and the seconds it took. */
export function spent(name: string, rows: number, red: number, listed: number) {
  const seconds = Math.round((performance.now() - playing.since) / 1000)
  const green = rows - red - listed
  say(
    `rest grid: ${name} — ${rows} rows, ${green} green, ${red} RED, ${listed} LISTED, ${ticked.count - playing.ticks} ticks, ${seconds} s`,
  )
}
