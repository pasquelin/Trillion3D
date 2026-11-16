// THE REST GRID under distant lamps — a lamp whose map is kept and drawn again on its turn
// (`shadowDistantLightMode` 2: every lamp distant). Two views drawn in turn, each seeing its own
// distant lamp: they rest, and a member moved under one lamp has that lamp's shadow drawn again after
// the move (its map's last draw later than the change), the view showing it drawn and the other not.
// A member whose vertex offset or cutout reads the world's time, under a distant lamp: drawn at every
// tick while the clock runs, then hidden while the clock still runs — nothing in view reads the time
// any more — the view rests within K. A capture drawn aside under them draws its own view alone.
import test from 'node:test'
import { MAIN_KEY, addSide, openGrid, sideKey, type Grid } from './restGrid.fixture.ts'
import { imagesToRest } from './restGridHorizons.fixture.ts'
import { assertGrid, gridRow, leftOut, observe, type GridRow } from './restGridRows.fixture.ts'
import { gridTest } from './restGridRun.fixture.ts'
import { judgeChange, judgeMoving, judgeStood } from './restGridJudges.fixture.ts'
import { changeRow, clockRow, openedRow } from './restGridCases.fixture.ts'
import {
  BACK_LAMP,
  FRONT_LAMP,
  LAMP_SHADOWS,
  MEMBERS,
  SUN,
  backCamera,
  gridScene,
  memberOf,
  type ClockedOutput,
} from './restGridScenes.fixture.ts'

/** Every lamp distant, each with its map (`LAMP_SHADOWS`). */
const DISTANT = { ...LAMP_SHADOWS, shadowDistantLightMode: 2 }
/** The ticks a moving image is watched drawn at every tick. */
const MOVING_TICKS = 20

/** What a probe holds from before a move: the shadow set's cache then — a pool regrown or a new list
 *  of lights makes another set, its plan stamps from 0 again (`pagedShadowRegrow.ts`, `pagedShadowGrant.ts`) —, the
 *  plan stamp it last set up (`PagedShadowCacheManager.frameStamp`, the set's, no entry's), -1 with no
 *  maps, and whether lamp `id` held a map in it (an entry): a row on a lamp with none tests nothing. */
function beforeMove(grid: Grid, id: string) {
  const cache = grid.rt.lights.pagedShadow?.state.cache
  const had = [...(cache?.entries.values() ?? [])].some((entry) => entry.lightId === id)
  return { cache, stamp: cache?.frameStamp ?? -1, had }
}

/** Whether lamp `id`'s shadow was drawn after the move (`PagedShadowLightCache.renderedFrame`): by the set of
 *  before, at a plan after its stamp, or by a set made since — made after the move, its every draw
 *  is after it. With what the probe read, for a red row: whether the lamp held a map before the
 *  move, the set kept or remade, the world watch's `changedAt`, and each entry of the lamp's drawn
 *  plan, whether it is fully cached and owes a turn. */
function drawnAfter(grid: Grid, id: string, before: ReturnType<typeof beforeMove>) {
  const cache = grid.rt.lights.pagedShadow?.state.cache
  const kept = cache === before.cache,
    after = kept ? before.stamp : -1
  const entries = [...(cache?.entries.values() ?? [])].filter((entry) => entry.lightId === id)
  const changedAt = cache?.world.changedAt ?? Number.NaN
  const each = entries.map(
    (entry) =>
      `rendered ${entry.renderedFrame}, fullyCached ${entry.isFullyCached()}, owes ${entry.owesTurn(changedAt)}`,
  )
  const set = !cache ? 'gone' : kept ? 'kept' : 'remade'
  return {
    drawn: entries.some((entry) => entry.renderedFrame > after),
    read: `a map before the move ${before.had}; set ${set}; set stamp before ${before.stamp}; changedAt ${changedAt}; ${each.join(' | ') || 'no entry'}`,
  }
}

/** R2 for a member moved under lamp `lamp`, shown by the views `shows`: the rule's row, and red
 *  too where that lamp's shadow was not drawn again after the move. */
async function underLamp(
  rows: GridRow[],
  grid: Grid,
  id: string,
  member: string,
  lamp: string,
  shows: string[],
) {
  await gridRow(
    rows,
    id,
    async () => {
      const before = beforeMove(grid, lamp),
        at = memberOf(grid.scene, member).position
      const seen = await observe(grid, () => (at.x += 0.1))
      const made = judgeChange(id, seen, imagesToRest(grid, 2), shows)
      const { drawn, read } = drawnAfter(grid, lamp, before)
      const red = made.red || !before.had || !drawn
      return {
        ...made,
        expected: `${made.expected}; lamp ${lamp} with a map before the move, its shadow drawn after it, by any set`,
        observed: `${made.observed}; lamp ${lamp} drawn after the move: ${drawn}${red ? `; probe: ${read}` : ''}`,
        red,
      }
    },
    grid,
  )
}

/** Two views drawn in turn, each seeing a distant lamp of its own (`FRONT_LAMP`, `BACK_LAMP`). */
async function twoLampRows(rows: GridRow[]) {
  const scene = gridScene([MEMBERS.floor(), MEMBERS.caster(), MEMBERS.behind()])
  const grid = await openGrid(scene, { lights: [SUN, FRONT_LAMP, BACK_LAMP], settings: DISTANT })
  try {
    await addSide(grid, { eye: backCamera() })
    const name = 'two views, a distant lamp each'
    await openedRow(rows, grid, `${name}: opened, clock standing`, 2)
    await clockRow(rows, grid, `${name}: clock running, nothing in view reads it`)
    grid.clock.runs = false
    await underLamp(
      rows,
      grid,
      `${name}: the caster moved under the main view's lamp`,
      'caster',
      FRONT_LAMP.id,
      [MAIN_KEY],
    )
    await underLamp(
      rows,
      grid,
      `${name}: the member behind moved under the page view's lamp`,
      'behind',
      BACK_LAMP.id,
      [sideKey(0)],
    )
    // As a page asks one (`captureView`): the main camera, drawn aside at a size of its own.
    const aside = () => grid.session.reads.captureView(16, 16)
    await changeRow(rows, grid, `${name}: a capture drawn aside`, aside, ['aside:-1'], {
      distant: 2,
    })
  } finally {
    await grid.engine.dispose()
  }
}

/** A member whose `output` reads the time, under a distant lamp: drawn at every tick while the
 *  clock runs; hidden while it runs, the view rests. */
async function hiddenReaderRows(rows: GridRow[], output: ClockedOutput) {
  const members = [MEMBERS.floor(), MEMBERS.caster(), MEMBERS.clocked(output)]
  const grid = await openGrid(gridScene(members), { lights: [SUN, FRONT_LAMP], settings: DISTANT })
  const name = `a member whose ${output} reads the time, a distant lamp`
  try {
    await openedRow(rows, grid, `${name}: opened, clock standing`, 1)
    const running = `${name}: clock running`
    await gridRow(
      rows,
      running,
      async () =>
        judgeMoving(
          running,
          await observe(grid, () => (grid.clock.runs = true), MOVING_TICKS, MOVING_TICKS),
          [MAIN_KEY],
        ),
      grid,
    )
    const hidden = `${name}: hidden while the clock runs`
    const reader = memberOf(grid.scene, `clocked-${output}`)
    await gridRow(rows, hidden, async () => {
      const seen = await observe(grid, () => (reader.visible = false))
      return judgeStood(hidden, seen, imagesToRest(grid, 1))
    })
  } finally {
    await grid.engine.dispose()
  }
}

/** What the fake device cannot play here, and why. */
const LEFT_OUT = [
  ...[
    'a looped track',
    'a one-shot track that ends',
    'a track that ends while frames are held',
    'two views on either side of its screen size',
    'its time scale 0',
  ].map((row) =>
    leftOut(
      `a compiled crowd with animation banks: ${row}`,
      'R1/R2',
      "banks reach a session only through a compiled scene's placement rows (`rows.banks`, deformation/session.ts); the grid's scenes have none, and the bank units drive the deformation on a stand-in runtime (deformation/bank*.test.ts)",
    ),
  ),
  leftOut(
    'a captured-scene sky light',
    'R1/R2',
    'its faces are drawn by the sky module (`applySky`) from a resolved sky, which the grid does not build; the faces are persistent views (encodeSkyMeshes.ts)',
  ),
]

test('the rest grid under distant lamps: two views each with its own lamp rest and draw each lamp after a change under it; a time-reading member hidden while the clock runs lets the view rest', async (t) => {
  gridTest(t)
  const rows: GridRow[] = [...LEFT_OUT]
  await twoLampRows(rows)
  for (const output of ['worldPositionOffset', 'opacityMask'] as const)
    await hiddenReaderRows(rows, output)
  assertGrid('restGridDistant: distant lamps', rows)
})
