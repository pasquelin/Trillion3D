// The rest grid's rows: what each view drew after a change applied at rest — its images, the tick of
// its first and last, the causes they named and the reasons they were drawn by —, and whether every
// view rested again; judged by the rule (`restGridJudges.fixture.ts`). Every row is kept, RED (the
// rule broken), LISTED (a cost or a delay the table shows without judging) or green; a test asserts
// once that none is red, the whole table in its message: the red rows are what a cure works from.
import assert from 'node:assert/strict'
import { writeSync } from 'node:fs'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { HELD_FRAME_VERDICTS } from '../../../sdk-core/src/contracts/metrics.ts'
import type { WhyImage } from '../diagnostic/why/types.ts'
import { tick, type Grid } from './restGrid.fixture.ts'

/** The heap a row may grow by over its start: past it, read again after a full collection, the row
 *  stops — it allocates without end — and its session with it. */
const HEAP_BOUND = 512 * 2 ** 20
/** The ticks between two readings of the heap. */
const HEAP_EVERY = 10
// A full collection on demand, to tell garbage not yet collected from what a row holds: run only
// where a reading is past the bound.
setFlagsFromString('--expose-gc')
const collect = runInNewContext('gc') as () => void
const heapUsed = () => process.memoryUsage().heapUsed
const mb = (bytes: number) => Math.round(bytes / 2 ** 20)

/** The row being played: its name, the heap at its start, and what stopped it, if anything did. */
const playing = { id: '', start: 0, stopped: '' }

/** `line` to the error stream at once: a process that dies of its heap leaves it. */
function say(line: string) {
  try {
    writeSync(2, `${line}\n`)
  } catch {
    process.stderr.write(`${line}\n`)
  }
}

/** Whether the heap grew past the bound over the row's start, a full collection run: then the row
 *  stops and `grid`'s session with it, the images of its last tick (`last`, at `at`) named. */
function allocatesWithoutEnd(grid: Grid, at: number, last: readonly WhyImage[]) {
  if (heapUsed() - playing.start <= HEAP_BOUND) return false
  collect()
  const grown = heapUsed() - playing.start
  if (grown <= HEAP_BOUND) return false
  const images = last.map(
    (image) =>
      `${image.role}:${image.view} ${image.verdict} because ${image.because} [${image.reasons}]`,
  )
  playing.stopped = `allocates without end: the heap ${mb(grown)} MB over the row's start at t${at}, past ${mb(HEAP_BOUND)} MB; its last tick: ${images.join('; ') || 'no image'}`
  grid.spentAt = playing.id
  return true
}

/** The ticks a settled world is stepped to prove it rests (R1). */
export const REST_TICKS = 300
/** The ticks a view must stay still after a change to count as resting again (R2, R3). */
export const AFTER_TICKS = 30
/** The ticks not still past which a world that has not rested is taken to draw for ever: above every
 *  K the grid's scenes reach (125 at the main view's 32 x 32), twice over. */
const FOREVER = 250

/** What one view drew over a row's ticks: its images, the ticks of its first and last, its images
 *  beyond the first in a tick and the tick of the first such, its frames held on an answer, the
 *  session image number of each image (`WhyImage.frame`), the causes its images named, the reasons
 *  they were drawn by, and its last verdict. */
export interface ViewSeen {
  drawn: number
  first: number
  last: number
  extra: number
  extraAt: number
  held: number
  frames: number[]
  causes: string[]
  because: string[]
  verdict: string
}

/** What a row's ticks drew, by view key (`role:index`); the tick from which every view stayed
 *  still, -1 where none did. */
export interface Seen {
  views: Record<string, ViewSeen>
  ticks: number
  restFrom: number
}

/** One row of the table: what the rule asks and what the engine did, red where it breaks the rule,
 *  listed where it shows a cost or a delay the rule does not judge. */
export interface GridRow {
  id: string
  rule: string
  expected: string
  observed: string
  red: boolean
  listed: boolean
}

const added = (list: string[], name: string | null) => {
  if (name && !list.includes(name)) list.push(name)
}

/** A view's record before its first image of a row. */
const unseen = (): ViewSeen => ({
  ...{ drawn: 0, first: -1, last: -1, extra: 0, extraAt: -1, held: 0, frames: [] },
  ...{ causes: [], because: [], verdict: '' },
})

/** Whether `image` was drawn: neither still nor held on an answer. */
export const isDrawn = (image: WhyImage) => !HELD_FRAME_VERDICTS.has(image.verdict)

/** The images of tick `at` told to `seen`; whether every view kept its image, still. */
function tally(seen: Seen, at: number, images: readonly WhyImage[]) {
  let still = images.length > 0
  for (const image of images) {
    const view = (seen.views[`${image.role}:${image.view}`] ??= unseen())
    view.verdict = image.verdict
    for (const cause of image.causes) added(view.causes, cause)
    if (image.verdict === 'still') continue
    still = false
    if (!isDrawn(image)) {
      view.held++
      continue
    }
    if (view.last === at && view.extra++ === 0) view.extraAt = at
    view.drawn++
    view.last = at
    view.frames.push(image.frame)
    if (view.first < 0) view.first = at
    added(view.because, image.because)
  }
  return still
}

/** `change` applied to `grid` at rest, then its ticks until every view stayed still `window`
 *  ticks in a row: `FOREVER` ticks not still at most, `limit` ticks in all where given, and none
 *  past a heap grown without end (`allocatesWithoutEnd`, read every `HEAP_EVERY` ticks). */
export async function observe(
  grid: Grid,
  change: () => unknown,
  window = AFTER_TICKS,
  limit = Infinity,
): Promise<Seen> {
  await change()
  const seen: Seen = { views: {}, ticks: 0, restFrom: -1 }
  let quiet = 0,
    busy = 0
  while (seen.ticks < limit && quiet < window && busy < FOREVER) {
    const images = await tick(grid)
    const still = tally(seen, ++seen.ticks, images)
    quiet = still ? quiet + 1 : 0
    if (!still) busy++
    if (quiet === 1) seen.restFrom = seen.ticks
    if (seen.ticks % HEAP_EVERY === 0 && allocatesWithoutEnd(grid, seen.ticks, images)) break
  }
  if (quiet < window) seen.restFrom = -1
  return seen
}

/** What `seen` holds, one clause a view and the rest. */
function described(seen: Seen) {
  const views = Object.entries(seen.views).map(([key, view]) => {
    if (!view.drawn) return `${key} 0 images (${view.held} held on an answer, last ${view.verdict})`
    const span = `t${view.first}..t${view.last}`,
      extra = view.extra ? `, ${view.extra} beyond one a tick from t${view.extraAt}` : '',
      held = view.held ? `, ${view.held} frames held on an answer` : ''
    return `${key} ${view.drawn} images ${span}${extra}${held}, last ${view.verdict}, because [${view.because}] causes [${view.causes}]`
  })
  const rest =
    seen.restFrom < 0 ? `never rests in ${seen.ticks} ticks` : `rests from t${seen.restFrom}`
  return `${views.join('; ')}; ${rest}`
}

/** The row of `seen` for case `id`, what the rule asks `expected`, its verdict and its notes. */
export const rowOf = (
  id: string,
  rule: string,
  expected: string,
  seen: Seen,
  { red = false, listed = false, notes = [] as readonly string[] } = {},
): GridRow => ({
  ...{ id, rule, expected, red, listed },
  observed: [described(seen), ...notes].join('; '),
})

/** A throw in a row: the harness stops there, one line naming the row, the rows made before it
 *  counted — never a table of rows that never ran. */
const thrown = (id: string, done: number, error: unknown) =>
  new Error(
    `the harness threw at row "${id}" (after ${done} rows): ${error instanceof Error ? error.message : String(error)}`,
    { cause: error },
  )

/** The still ticks a world shows before a row's change is applied: it is at rest. */
const BEFORE_TICKS = 3

/** The row `body` makes; with `grid`, the world first brought to rest (`BEFORE_TICKS`): one that
 *  does not rest makes the row red as it stands, its change never applied — the row before it left
 *  the world drawing. */
async function played(id: string, body: () => Promise<GridRow>, grid?: Grid) {
  const before = grid && (await observe(grid, () => {}, BEFORE_TICKS))
  if (before && before.restFrom < 0)
    return rowOf(id, '-', 'the world at rest before the change', before, { red: true })
  return body()
}

/**
 * The row `body` makes, appended to `rows` (`played`); a throw stops the test there (`thrown`). Its
 * name goes to the error stream before it plays, with the heap then, and its line once made: a
 * process that dies leaves the row it died on. A row whose heap grows without end is stopped red
 * (`allocatesWithoutEnd`), its session with it: a row on a session stopped is not played.
 */
export async function gridRow(
  rows: GridRow[],
  id: string,
  body: () => Promise<GridRow>,
  grid?: Grid,
) {
  if (grid?.spentAt) {
    const reason = `its session stopped at the row "${grid.spentAt}", which allocated without end`
    return void rows.push(leftOut(id, '-', reason))
  }
  say(`rest grid: ON ${id} (heap ${mb(heapUsed())} MB)`)
  Object.assign(playing, { id, start: heapUsed(), stopped: '' })
  try {
    const made = await played(id, body, grid)
    const row = playing.stopped
      ? {
          ...{ ...made, red: true, listed: false },
          expected: `${made.expected}; the heap within ${mb(HEAP_BOUND)} MB of the row's start`,
          observed: `${playing.stopped}; ${made.observed}`,
        }
      : made
    rows.push(row)
    say(`rest grid: ${lineOf(row)}`)
  } catch (error) {
    throw thrown(id, rows.length, error)
  }
}

/** A row the fake device cannot play, kept in the table with its reason, never red. */
export const leftOut = (id: string, rule: string, reason: string): GridRow => ({
  ...{ id, rule, expected: 'left out', red: false, listed: true },
  observed: `not played: ${reason}`,
})

/** One line of the table. */
const lineOf = ({ id, rule, expected, observed, red, listed }: GridRow) =>
  `${red ? 'RED   ' : listed ? 'LISTED' : 'green '} | ${id} | ${rule} | expected: ${expected} | observed: ${observed}`

/** Asserts once that no row of `rows` is red, the whole table in the message: the red rows, then
 *  the listed ones, then the green. */
export function assertGrid(name: string, rows: readonly GridRow[]) {
  const red = rows.filter((made) => made.red),
    listed = rows.filter((made) => !made.red && made.listed)
  const table = [...red, ...listed, ...rows.filter((made) => !made.red && !made.listed)]
  assert.deepEqual(
    red.map(({ id }) => id),
    [],
    `${name}: ${red.length} of ${rows.length} rows red, ${listed.length} listed\n${table.map(lineOf).join('\n')}`,
  )
}
