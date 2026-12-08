// The rest grid's row makers on an open grid: each applies one case at rest — the opening, the
// world's clock set running, a change, a write of what is held, a change made in motion — observes
// the ticks after it and judges them by the rule (`restGridJudges.fixture.ts`), K read after it.
import {
  MAIN_KEY,
  lastChanges,
  openGrid,
  sideKey,
  tick,
  type Grid,
  type GridOptions,
} from './restGrid.fixture.ts'
import { MEMBERS, gridScene, type ClockedOutput } from './restGridScenes.fixture.ts'
import { imagesToRest } from './restGridHorizons.fixture.ts'
import {
  AFTER_TICKS,
  REST_TICKS,
  gridRow,
  isDrawn,
  observe,
  type GridRow,
} from './restGridRows.fixture.ts'
import {
  judgeAnimated,
  judgeChange,
  judgeMoving,
  judgeNoOp,
  judgeOpening,
  judgeStood,
} from './restGridJudges.fixture.ts'
import { families } from '../session/host/families.ts'
import { PASS_SLOTS } from './slots/table.ts'

/** The families of the pass slots' rows whose code has not arrived in the process. */
const absentCodes = () =>
  PASS_SLOTS.map(({ family }) => family).filter((family) => !families[family].arrived)

/** The ticks a moving image is watched drawn at every tick. */
export const MOVING_TICKS = 20

/** The opening of `grid`, nothing drawn yet, judged by R1 (`judgeOpening`, K read once it rests,
 *  `distant` lamps among its lights), then still `REST_TICKS` ticks. */
export async function openingJudged(grid: Grid, id: string, distant = 0) {
  const seen = await observe(grid, () => {}, REST_TICKS)
  return judgeOpening(id, seen, imagesToRest(grid, distant), lastChanges(grid))
}

/** R1 at the opening of `grid` (`openingJudged`). */
export function openedRow(rows: GridRow[], grid: Grid, id: string, distant = 0) {
  return gridRow(rows, id, () => openingJudged(grid, id, distant))
}

/** R1's exception: the world's clock set running with a member in view that reads it, the main
 *  view drawn at each of `MOVING_TICKS` ticks (`judgeMoving`). */
export function runningRow(rows: GridRow[], grid: Grid, id: string) {
  return gridRow(
    rows,
    id,
    async () =>
      judgeMoving(
        id,
        await observe(grid, () => (grid.clock.runs = true), MOVING_TICKS, MOVING_TICKS),
        [MAIN_KEY],
      ),
    grid,
  )
}

/** `apply` at rest, every view resting again within K images (`judgeStood`, K read after it,
 *  `distant` lamps among the lights). */
export function stoodRow(
  rows: GridRow[],
  grid: Grid,
  id: string,
  apply: () => unknown,
  distant = 0,
) {
  return gridRow(rows, id, async () =>
    judgeStood(id, await observe(grid, apply), imagesToRest(grid, distant)),
  )
}

/** The rows of a member whose graph drives `output` by the world's time, named `name`, on a grid
 *  of `options`, `distant` lamps among its lights: at rest while the clock stands, drawn at every
 *  tick while it runs, then `last` (its id and its change) resting every view again within K. */
export async function clockedRows(
  rows: GridRow[],
  output: ClockedOutput,
  name: string,
  options: GridOptions,
  distant: number,
  [last, apply]: readonly [string, (grid: Grid) => unknown],
) {
  const members = [MEMBERS.floor(), MEMBERS.caster(), MEMBERS.clocked(output)]
  const grid = await openGrid(gridScene(members), options)
  try {
    await openedRow(rows, grid, `${name}: opened, clock standing`, distant)
    await runningRow(rows, grid, `${name}: clock running`)
    await stoodRow(rows, grid, `${name}: ${last}`, () => apply(grid), distant)
  } finally {
    await grid.engine.dispose()
  }
}

/** R1 with the world's clock set running at rest, nothing in view reading it: no image for
 *  `REST_TICKS` ticks. */
export function clockRow(rows: GridRow[], grid: Grid, id: string) {
  return noOpRow(rows, grid, id, () => (grid.clock.runs = true), {
    rule: 'R1',
    window: REST_TICKS,
  })
}

/** R2 for `apply` (`judgeChange`): the views of `shows` draw it, each resting within K
 *  (`imagesToRest`, read after the change, `distant` lamps among the lights) and the `settle` images
 *  the write's meaning bounds its own settle by (`restGridDeclared.fixture.ts`), an image listed
 *  apart for each row's code that arrived during the ticks; resting means still `window` ticks.
 *  At rest first unless `before` is false: a write that sets back what the row before wrote is
 *  applied whatever that row left. */
export function changeRow(
  rows: GridRow[],
  grid: Grid,
  id: string,
  apply: () => unknown,
  shows: readonly string[] | 'all',
  { distant = 0, window = AFTER_TICKS, settle = 0, before = true } = {},
) {
  return gridRow(
    rows,
    id,
    async () => {
      const absent = absentCodes()
      const seen = await observe(grid, apply, window)
      const arrived = absent.filter((family) => families[family].arrived)
      return judgeChange(id, seen, imagesToRest(grid, distant) + settle, shows, arrived)
    },
    grid,
    { before },
  )
}

/** R3 for `apply` at rest, `rule` naming the case: no view draws an image, still `window` ticks. */
export function noOpRow(
  rows: GridRow[],
  grid: Grid,
  id: string,
  apply: () => unknown,
  { rule = 'R3', window = AFTER_TICKS } = {},
) {
  return gridRow(
    rows,
    id,
    async () => judgeNoOp(id, await observe(grid, apply, window), rule),
    grid,
  )
}

/** The ticks an animated image is watched past K. */
const ANIMATED_TICKS = 20

/** RA for `apply` (`judgeAnimated`): what it writes animates the image for `term`, so every view is
 *  drawn at every tick, by `term` alone from K on — K read before the write, which reshapes no
 *  history —, watched `ANIMATED_TICKS` ticks past it; at rest first unless `before` is false.
 *  `again`: the value written again, the world already animating: `term` alone from the first
 *  tick, nothing asked at rest before. */
export function animatedRow(
  rows: GridRow[],
  grid: Grid,
  id: string,
  apply: () => unknown,
  term: string,
  { again = false, before = !again }: { again?: boolean; before?: boolean } = {},
) {
  const body = async () => {
    const k = again ? 0 : imagesToRest(grid)
    const seen = await observe(grid, apply, Infinity, k + ANIMATED_TICKS)
    return judgeAnimated(id, seen, k, term)
  }
  return gridRow(rows, id, body, grid, { before })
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
          // A tick with no image names the verdict, the answer it was held on and the compile waited for.
          const held = own[0]
            ? [own[0].verdict, own[0].answer, own[0].compile].filter(Boolean).join(' ')
            : 'none'
          if (!own.some(isDrawn)) missed.get(key)!.push(`t${at} ${held}`)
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
