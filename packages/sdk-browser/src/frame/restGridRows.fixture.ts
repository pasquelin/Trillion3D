// The rest grid's rows: what each view drew after a change applied at rest — its images, the tick of
// its first and last, the causes they named and the reasons they were drawn by —, and whether every
// view rested again; judged by the rule (`restGridJudges.fixture.ts`). Every row is kept, RED (the
// rule broken), LISTED (a cost or a delay the table shows without judging, or a row not played and
// why) or green; a test asserts once that none is red, the whole table in its message: the red rows
// are what a cure works from. A row that finds the world drawing before its write is red once, and
// the rows after it that ask the world at rest are listed, not played: one red, never a cascade.
import assert from 'node:assert/strict'
import { HELD_FRAME_VERDICTS } from '../../../sdk-core/src/contracts/metrics.ts'
import type { WhyImage } from '../diagnostic/why/types.ts'
import { tick, type Grid } from './restGrid.fixture.ts'
import { imagesToRest } from './restGridHorizons.fixture.ts'
import {
  HEAP_BOUND,
  HEAP_EVERY,
  allocatesWithoutEnd,
  begun,
  heldByRunner,
  mb,
  playing,
  say,
  spent,
} from './restGridRun.fixture.ts'
import { turns } from '../../../../tests/kit/turns.ts'

/** The ticks a settled world is stepped to prove it rests (R1). */
export const REST_TICKS = 300
/** The ticks a view must stay still after a change to count as resting again (R2, R3). */
export const AFTER_TICKS = 30
/** The ticks not still past which a world that has not rested is taken to draw for ever: above every
 *  K the grid's scenes reach (125 at the main view's 32 x 32, 187 a light shape's fade in). */
const FOREVER = 250
/** The still ticks a world shows before a row's change is applied: it is at rest. */
const BEFORE_TICKS = 3
/** The ticks past K a world is given to rest before a row's write (`played`), or once a family is
 *  written back. */
export const REST_MARGIN = 10

/** What one view drew over a row's ticks: its images, the ticks of its first and last, its images
 *  beyond the first in a tick and the tick of the first such, its frames held on an answer and the
 *  answers they were held on (`heldOn`: `WhyImage.answer`, with the compile waited for where one
 *  is named, each once), the number of each image among the view's own (`WhyImage.viewImage`, the
 *  scale its noise's clock records its last change on, `lastChanges`), the tick and
 *  the reason of each image (`drawnAt`, `drawnBy`), the causes its images named, the reasons they
 *  were drawn by, and its last verdict. */
export interface ViewSeen {
  drawn: number
  first: number
  last: number
  extra: number
  extraAt: number
  held: number
  heldOn: string[]
  viewImages: number[]
  drawnAt: number[]
  drawnBy: string[]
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
 *  listed where it shows a cost or a delay the rule does not judge; `rested` false where a view was
 *  still drawing when its ticks ended. */
export interface GridRow {
  id: string
  rule: string
  expected: string
  observed: string
  red: boolean
  listed: boolean
  rested?: boolean
}

const added = (list: string[], name: string | null) => {
  if (name && !list.includes(name)) list.push(name)
}

/** A view's record before its first image of a row. */
const unseen = (): ViewSeen => ({
  ...{ drawn: 0, first: -1, last: -1, extra: 0, extraAt: -1, held: 0, heldOn: [], viewImages: [] },
  ...{ drawnAt: [], drawnBy: [], causes: [], because: [], verdict: '' },
})

/** Whether `image` was drawn: neither still nor held on an answer. */
export const isDrawn = (image: WhyImage) => !HELD_FRAME_VERDICTS.has(image.verdict)

/** What a held `image` waited for: the answer, and the compile it waited for where one is named
 *  (`WhyImage.compile`); its verdict where it names no answer. */
const heldOnOf = ({ answer, compile, verdict }: WhyImage) =>
  answer ? (compile ? `${answer}: ${compile}` : answer) : verdict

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
      added(view.heldOn, heldOnOf(image))
      continue
    }
    if (view.last === at && view.extra++ === 0) view.extraAt = at
    view.drawn++
    view.last = at
    view.viewImages.push(image.viewImage)
    view.drawnAt.push(at)
    view.drawnBy.push(String(image.because))
    if (view.first < 0) view.first = at
    added(view.because, image.because)
  }
  return still
}

/** `change` applied to `grid` at rest, then its ticks until every view stayed still `window`
 *  ticks in a row: `FOREVER` ticks not still at most, `limit` ticks in all where given, none past a
 *  heap grown without end (`allocatesWithoutEnd`, read every `HEAP_EVERY` ticks) nor past the
 *  runner's time limit (`heldByRunner`). */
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
    heldByRunner(`at tick ${seen.ticks + 1} of the row "${playing.id}"`)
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
    if (!view.drawn)
      return `${key} 0 images (${view.held} held on an answer [${view.heldOn}], last ${view.verdict})`
    const span = `t${view.first}..t${view.last}`,
      extra = view.extra ? `, ${view.extra} beyond one a tick from t${view.extraAt}` : '',
      held = view.held ? `, ${view.held} frames held on an answer [${view.heldOn}]` : ''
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
  ...{ id, rule, expected, red, listed, rested: seen.restFrom >= 0 },
  observed: [described(seen), ...notes].join('; '),
})

/** A throw in a row: the harness stops there, one line naming the row, the rows made before it
 *  counted — never a table of rows that never ran. */
const thrown = (id: string, done: number, error: unknown) =>
  new Error(
    `the harness threw at row "${id}" (after ${done} rows): ${error instanceof Error ? error.message : String(error)}`,
    { cause: error },
  )

/** The row `body` makes; with `grid` and `before`, the world first brought to rest — `BEFORE_TICKS`
 *  still, within K and `REST_MARGIN` ticks —: one that does not rest makes the row red as it
 *  stands, its write not applied, and the rows after it that ask the world at rest are not played on
 *  that session (`Grid.unrested`). */
async function played(id: string, body: () => Promise<GridRow>, grid?: Grid, before = true) {
  if (!grid || !before) return body()
  const within = imagesToRest(grid) + REST_MARGIN
  const seen = await observe(grid, () => {}, BEFORE_TICKS, within + BEFORE_TICKS)
  if (seen.restFrom >= 0) return body()
  grid.unrested = `the world did not rest before the row "${id}"`
  const expected = `the world at rest before the change, within ${within} ticks`
  const notes = ['its write not applied; no row that asks the world at rest plays after it here']
  return rowOf(id, '-', expected, seen, { red: true, notes })
}

/** The row `id` not played on `grid`, and why; none where it may play. */
function notPlayed(id: string, grid: Grid | undefined, before: boolean) {
  const why = grid?.stopped ?? (before ? grid?.unrested : undefined)
  return why ? leftOut(id, '-', `its session stopped: ${why}`) : undefined
}

/**
 * The row `body` makes, appended to `rows` and returned (`played`, `before` asking the world at
 * rest first); a throw stops the test there (`thrown`), and so does the runner's time limit. The
 * event loop is let turn before it. Its name goes to the error stream before it plays, with the heap
 * then, and its line once made: a process that dies leaves the row it died on. A row whose heap
 * grows without end is stopped red (`allocatesWithoutEnd`), its session with it.
 */
export async function gridRow(
  rows: GridRow[],
  id: string,
  body: () => Promise<GridRow>,
  grid?: Grid,
  { before = true } = {},
) {
  heldByRunner(`before the row "${id}" (after ${rows.length} rows)`)
  await turns(1)
  const left = notPlayed(id, grid, before)
  if (left) return told(rows, left)
  begun(id)
  try {
    const made = await played(id, body, grid, before)
    const row = playing.stopped
      ? {
          ...{ ...made, red: true, listed: false },
          expected: `${made.expected}; the heap within ${mb(HEAP_BOUND)} MB of the row's start`,
          observed: `${playing.stopped}; ${made.observed}`,
        }
      : made
    return told(rows, row)
  } catch (error) {
    throw thrown(id, rows.length, error)
  }
}

/** `row` appended to `rows`, its line said; returned. */
export function told(rows: GridRow[], row: GridRow) {
  rows.push(row)
  say(`rest grid: ${lineOf(row)}`)
  return row
}

/** A row the grid does not play, kept in the table with its reason, never red. */
export const leftOut = (id: string, rule: string, reason: string): GridRow => ({
  ...{ id, rule, expected: 'left out', red: false, listed: true },
  observed: `not played: ${reason}`,
})

/** One line of the table. */
const lineOf = ({ id, rule, expected, observed, red, listed }: GridRow) =>
  `${red ? 'RED   ' : listed ? 'LISTED' : 'green '} | ${id} | ${rule} | expected: ${expected} | observed: ${observed}`

/** Asserts once that no row of `rows` is red, the whole table in the message: the red rows, then
 *  the listed ones, then the green; the file's last line said before (`spent`). */
export function assertGrid(name: string, rows: readonly GridRow[]) {
  const red = rows.filter((made) => made.red),
    listed = rows.filter((made) => !made.red && made.listed)
  spent(name, rows.length, red.length, listed.length)
  const table = [...red, ...listed, ...rows.filter((made) => !made.red && !made.listed)]
  assert.deepEqual(
    red.map(({ id }) => id),
    [],
    `${name}: ${red.length} of ${rows.length} rows red, ${listed.length} listed\n${table.map(lineOf).join('\n')}`,
  )
}
