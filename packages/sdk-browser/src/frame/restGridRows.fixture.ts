// The rest grid's rows: what each view drew after a change applied at rest — its images, the tick of
// its first and last, the causes they named and the reasons they were drawn by —, and whether every
// view rested again, judged against the rule alone:
//   R1 REST — a settled world, a still camera, nothing written: after at most K images no image is
//      drawn for as long as the ticks go on, every view's verdict `still`.
//   R2 CHANGE — what changes the image draws it at the next tick, in every view that shows it and in
//      no other, then each view rests within K images: never none (stale), never for ever.
//   R3 NO-OP — a write of the value held, a change no view's image shows: no image, every view still
//      from the next tick on.
// Every row is kept; a test asserts once, the whole table in its message: the red rows are what a
// cure works from.
import assert from 'node:assert/strict'
import { HELD_FRAME_VERDICTS } from '../../../sdk-core/src/contracts/metrics.ts'
import type { WhyImage } from '../diagnostic/why/types.ts'
import { tick, type Grid } from './restGrid.fixture.ts'

/** The ticks a settled world is stepped to prove it rests (R1). */
export const REST_TICKS = 300
/** The ticks a view must stay still after a change to count as resting again (R2, R3). */
export const AFTER_TICKS = 30
/** The ticks not still past which a world that has not rested is taken to draw for ever: above every
 *  K the grid's scenes reach (125 at the main view's 32 x 32), twice over. */
export const FOREVER = 250

/** What one view drew over a row's ticks: its images, the ticks of its first and last, its images
 *  beyond the first in a tick, its frames held on an answer, the session image number of each
 *  image (`WhyImage.frame`), the causes its images named, the reasons they were drawn by, and its
 *  last verdict. */
export interface ViewSeen {
  drawn: number
  first: number
  last: number
  extra: number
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

/** One row of the table: what the rule asks and what the engine did. */
export interface GridRow {
  id: string
  rule: string
  expected: string
  observed: string
  red: boolean
}

const added = (list: string[], name: string | null) => {
  if (name && !list.includes(name)) list.push(name)
}

/** The images of tick `at` told to `seen`; whether every view kept its image, still. */
function tally(seen: Seen, at: number, images: readonly WhyImage[]) {
  let still = images.length > 0
  for (const image of images) {
    const key = `${image.role}:${image.view}`
    const view = (seen.views[key] ??= {
      ...{ drawn: 0, first: -1, last: -1, extra: 0, held: 0, frames: [] },
      ...{ causes: [], because: [], verdict: '' },
    })
    view.verdict = image.verdict
    for (const cause of image.causes) added(view.causes, cause)
    if (image.verdict === 'still') continue
    still = false
    if (HELD_FRAME_VERDICTS.has(image.verdict)) {
      view.held++
      continue
    }
    if (view.last === at) view.extra++
    view.drawn++
    view.last = at
    view.frames.push(image.frame)
    if (view.first < 0) view.first = at
    added(view.because, image.because)
  }
  return still
}

/** `change` applied to `grid` at rest, then its ticks until every view stayed still `window`
 *  ticks in a row: `FOREVER` ticks not still at most, and `limit` ticks in all where given. */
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
    const still = tally(seen, ++seen.ticks, await tick(grid))
    quiet = still ? quiet + 1 : 0
    if (!still) busy++
    if (quiet === 1) seen.restFrom = seen.ticks
  }
  if (quiet < window) seen.restFrom = -1
  return seen
}

/** What `seen` holds, one clause a view and the rest. */
export function described(seen: Seen) {
  const views = Object.entries(seen.views).map(([key, view]) => {
    if (!view.drawn) return `${key} 0 images (${view.held} held on an answer, last ${view.verdict})`
    const span = `t${view.first}..t${view.last}`,
      extra = view.extra ? `, ${view.extra} beyond one a tick` : '',
      held = view.held ? `, ${view.held} frames held on an answer` : ''
    return `${key} ${view.drawn} images ${span}${extra}${held}, last ${view.verdict}, because [${view.because}] causes [${view.causes}]`
  })
  const rest =
    seen.restFrom < 0 ? `never rests in ${seen.ticks} ticks` : `rests from t${seen.restFrom}`
  return `${views.join('; ')}; ${rest}`
}

const row = (id: string, rule: string, expected: string, seen: Seen, red: boolean): GridRow => ({
  ...{ id, rule, expected, red },
  observed: described(seen),
})

/** R1: every view rests within `k` images, then stays still. */
export function judgeRest(id: string, seen: Seen, k: number, rule = 'R1') {
  const over = Object.values(seen.views).some((view) => view.drawn > k)
  const expected = `every view rests within ${k} images, then still for good`
  return row(id, rule, expected, seen, over || seen.restFrom < 0)
}

/**
 * R2: each view of `shows` draws at the next tick and rests within `k` images; every other view
 * drawn draws nothing. `shows` 'all' names every view drawn: a change of what every view shows.
 */
export function judgeChange(id: string, seen: Seen, k: number, shows: readonly string[] | 'all') {
  const keys = Object.keys(seen.views)
  const showing = shows === 'all' ? keys : shows
  const wrong = keys.some((key) => {
    const view = seen.views[key]
    if (!showing.includes(key)) return view.drawn > 0
    return view.first !== 1 || view.drawn > k
  })
  const missing = showing.some((key) => !seen.views[key])
  const expected = `${shows === 'all' ? 'every view' : showing.join(', ')} drawn at t1, at most ${k} images, then still; no other view drawn`
  return row(id, 'R2', expected, seen, wrong || missing || seen.restFrom < 0)
}

/** R2, where a change makes the image move for as long as it lasts: each view of `shows` draws
 *  at every tick while it does (the rule's exception: an image that changes at every tick). */
export function judgeMoving(id: string, seen: Seen, shows: readonly string[]) {
  const wrong = shows.some((key) => (seen.views[key]?.drawn ?? 0) < seen.ticks)
  const expected = `${shows.join(', ')} drawn at every tick while the image moves`
  return row(id, 'R2 (moving)', expected, seen, wrong)
}

/** R2, once what moved the image stood still: every view rests within `k` images, the last image
 *  drawn at the tick it stood or none. */
export function judgeStood(id: string, seen: Seen, k: number) {
  return judgeRest(id, seen, k, 'R2 (stood)')
}

/** R3: no view draws an image, each still from the next tick. */
export function judgeNoOp(id: string, seen: Seen, rule = 'R3') {
  const drawn = Object.values(seen.views).some((view) => view.drawn > 0)
  const expected = 'no image in any view, every view still from t1'
  return row(id, rule, expected, seen, drawn || seen.restFrom !== 1)
}

/** A row whose body threw: the throw is what it observed. */
const thrown = (id: string, error: unknown): GridRow => ({
  ...{ id, rule: '-', expected: 'no throw', red: true },
  observed: `threw ${error instanceof Error ? error.message : String(error)}`,
})

/** The still ticks a world shows before a row's change is applied: it is at rest. */
const BEFORE_TICKS = 3

/**
 * The row `body` makes, appended to `rows`; a throw becomes a red row of its own. With `grid`, the
 * world is first brought to rest (`BEFORE_TICKS`): one that does not rest makes the row red as it
 * stands, its change never applied — the row before it left the world drawing.
 */
export async function gridRow(
  rows: GridRow[],
  id: string,
  body: () => Promise<GridRow>,
  grid?: Grid,
) {
  try {
    const before = grid && (await observe(grid, () => {}, BEFORE_TICKS))
    if (before && before.restFrom < 0) {
      const expected = 'the world at rest before the change'
      return void rows.push(row(id, '-', expected, before, true))
    }
    rows.push(await body())
  } catch (error) {
    rows.push(thrown(id, error))
  }
}

/**
 * R1 at an opening. What loads while a world opens — its first cut, its metrics, its textures, its
 * sky — lands at images the engine records as changes of each view (`changed`, `lastChanges`): a
 * view's convergence counts from its last one. Each view draws at most `k` images from its last
 * change on (the change's own image included), then stays still.
 */
export function judgeOpening(id: string, seen: Seen, k: number, changed: Record<string, number>) {
  const keys = Object.keys(changed).filter((key) => seen.views[key])
  const after = (key: string) =>
    seen.views[key].frames.filter((frame) => frame >= changed[key]).length
  const over = keys.some((key) => after(key) > k)
  const expected = `every view draws at most ${k} images from its last change, then still for good`
  const made = row(id, 'R1', expected, seen, over || seen.restFrom < 0)
  const from = keys.map(
    (key) => `${key} changed last at image ${changed[key]}, ${after(key)} from it`,
  )
  return { ...made, observed: `${made.observed}; ${from.join(', ')}` }
}

/** A row the fake device cannot play, kept in the table with its reason, never red. */
export const leftOut = (id: string, rule: string, reason: string): GridRow => ({
  ...{ id, rule, expected: 'left out', red: false },
  observed: `not played: ${reason}`,
})

/** One line of the table. */
const lineOf = ({ id, rule, expected, observed, red }: GridRow) =>
  `${red ? 'RED  ' : 'green'} | ${id} | ${rule} | expected: ${expected} | observed: ${observed}`

/** Asserts once that no row of `rows` is red, the whole table in the message. */
export function assertGrid(name: string, rows: readonly GridRow[]) {
  const red = rows.filter((made) => made.red)
  const table = [...red, ...rows.filter((made) => !made.red)].map(lineOf).join('\n')
  assert.deepEqual(
    red.map(({ id }) => id),
    [],
    `${name}: ${red.length} of ${rows.length} rows red\n${table}`,
  )
}
