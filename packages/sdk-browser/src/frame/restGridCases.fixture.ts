// The rest grid's row makers on an open grid: each applies one case at rest — the opening, the
// world's clock set running, a change, a write of what is held — observes the ticks after it
// (`observe`) and judges them by the rule (`restGridRows.fixture.ts`), K read after the change.
import { imagesToRest, lastChanges, type Grid } from './restGrid.fixture.ts'
import {
  AFTER_TICKS,
  REST_TICKS,
  gridRow,
  judgeChange,
  judgeNoOp,
  judgeOpening,
  observe,
  type GridRow,
} from './restGridRows.fixture.ts'

/** R1 at the opening of `grid`, nothing drawn yet (`judgeOpening`, K read once it rests,
 *  `distant` lamps among its lights), then still `REST_TICKS` ticks. */
export async function openedRow(rows: GridRow[], grid: Grid, id: string, distant = 0) {
  await gridRow(rows, id, async () => {
    const seen = await observe(grid, () => {}, REST_TICKS)
    return judgeOpening(id, seen, imagesToRest(grid, distant), lastChanges(grid))
  })
}

/** R1 with the world's clock set running at rest, nothing in view reading it: no image for
 *  `REST_TICKS` ticks. */
export async function clockRow(rows: GridRow[], grid: Grid, id: string) {
  await gridRow(
    rows,
    id,
    async () =>
      judgeNoOp(id, await observe(grid, () => (grid.clock.runs = true), REST_TICKS), 'R1'),
    grid,
  )
}

/** R2 for `apply` at rest: the views of `shows` drawn at the next tick, each resting within K
 *  (`imagesToRest`, read after the change, `distant` lamps among the lights), no other view drawn;
 *  resting means still `window` ticks. */
export async function changeRow(
  rows: GridRow[],
  grid: Grid,
  id: string,
  apply: () => unknown,
  shows: readonly string[] | 'all',
  { distant = 0, window = AFTER_TICKS } = {},
) {
  await gridRow(
    rows,
    id,
    async () => {
      const seen = await observe(grid, apply, window)
      return judgeChange(id, seen, imagesToRest(grid, distant), shows)
    },
    grid,
  )
}

/** R3 for `apply` at rest, `rule` naming the case: no view draws an image, still `window` ticks. */
export async function noOpRow(
  rows: GridRow[],
  grid: Grid,
  id: string,
  apply: () => unknown,
  { rule = 'R3', window = AFTER_TICKS } = {},
) {
  await gridRow(rows, id, async () => judgeNoOp(id, await observe(grid, apply, window), rule), grid)
}
