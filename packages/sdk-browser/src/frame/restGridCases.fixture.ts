// The rest grid's row makers on an open grid: each applies one case at rest — the opening, the
// world's clock set running, a change, a write of what is held, a change made in motion — observes
// the ticks after it and judges them by the rule (`restGridJudges.fixture.ts`), K read after it.
import { MAIN_KEY, lastChanges, sideKey, tick, type Grid } from './restGrid.fixture.ts'
import { imagesToRest } from './restGridHorizons.fixture.ts'
import {
  AFTER_TICKS,
  REST_TICKS,
  gridRow,
  isDrawn,
  observe,
  type GridRow,
} from './restGridRows.fixture.ts'
import { judgeChange, judgeNoOp, judgeOpening } from './restGridJudges.fixture.ts'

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

/** R2 for `apply` at rest (`judgeChange`): the views of `shows` draw it, each resting within K
 *  (`imagesToRest`, read after the change, `distant` lamps among the lights); resting means still
 *  `window` ticks. */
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

/** The primitive a page names the member `name` of `grid`'s scene by (`assignMaterial`): its
 *  mesh's rank, its one primitive (`gridScene`'s associations). */
export function primitiveOf(grid: Grid, name: string) {
  const rank = grid.scene.meshes.findIndex((mesh) => mesh.name === name)
  if (rank < 0) throw new Error(`no member ${name}`)
  return `${rank}/0`
}

/** The ticks a change made in motion is watched. */
const MOTION_TICKS = 30

/** Every drawn view's camera moved a step, as a camera a page flies. */
function flown(grid: Grid) {
  const eyes = [grid.camera, ...grid.sides.flatMap((side) => (side.drawn ? [side.camera] : []))]
  for (const eye of eyes) {
    eye.position.y += 0.002
    eye.updateMatrixWorld()
  }
}

/**
 * R2 in motion, for a change that needs something made (a program, a target, a capture): every
 * drawn view's camera moves at every tick, the change applied after the first, and every tick has
 * an image of every drawn view, through the change and after: a view is never held for what the
 * change asks. RED where a tick has none, how many said, with the verdicts they had.
 */
export async function motionRow(rows: GridRow[], grid: Grid, id: string, apply: () => unknown) {
  await gridRow(
    rows,
    id,
    async () => {
      const keys = [MAIN_KEY, ...grid.sides.flatMap((side, k) => (side.drawn ? [sideKey(k)] : []))]
      const missed = new Map(keys.map((key) => [key, [] as string[]]))
      for (let at = 1; at <= MOTION_TICKS; at++) {
        if (at === 2) await apply()
        flown(grid)
        const images = await tick(grid)
        for (const key of keys) {
          const own = images.filter((image) => `${image.role}:${image.view}` === key)
          if (!own.some(isDrawn)) missed.get(key)!.push(`t${at} ${own[0]?.verdict ?? 'none'}`)
        }
      }
      const lacking = [...missed].filter(([, ticks]) => ticks.length)
      const observed = keys
        .map(
          (key) =>
            `${key}: ${missed.get(key)!.length} ticks of ${MOTION_TICKS} without an image [${missed.get(key)}]`,
        )
        .join('; ')
      const expected = `every drawn view has an image at every tick of ${MOTION_TICKS}, the change applied at the second`
      return {
        id,
        rule: 'R2 (in motion)',
        expected,
        observed,
        red: lacking.length > 0,
        listed: false,
      }
    },
    grid,
  )
}
