// THE REST GRID, R1 — a settled world rests, scene by scene, on one view: from the last change of its
// opening it draws at most K images (`judgeOpening`) and then none for `REST_TICKS` ticks, its clock standing, and
// none either once its clock runs with nothing in view that reads it. Scenes: opaque members under a
// sun; a lamp near the view, none distant; the same lamp distant; a translucent pane drawn sorted;
// single-layer water; a reflection capture. A member whose graph reads the world's time — its colour
// alone, its cutout, its vertex offset — moves the image while the clock runs: it is drawn at every
// tick then (the rule's one exception), and the world rests again within K once the clock stands.
// The engine's frame entry on the fake device (`restGrid.fixture.ts`); every row from the rule
// (`restGridRows.fixture.ts`), the whole table asserted once.
import test from 'node:test'
import { MAIN_KEY, imagesToRest, openGrid, type GridOptions } from './restGrid.fixture.ts'
import { assertGrid, gridRow, observe, type GridRow } from './restGridRows.fixture.ts'
import { judgeMoving, judgeStood } from './restGridJudges.fixture.ts'
import { clockRow, openedRow } from './restGridCases.fixture.ts'
import {
  FRONT_LAMP,
  MEMBERS,
  SUN,
  gridScene,
  type ClockedOutput,
  type GridMember,
} from './restGridScenes.fixture.ts'

/** The ticks a moving image is watched drawn at every tick. */
const MOVING_TICKS = 20

/** The still scenes: their members, how they open, and the distant lamps among their lights. */
const STILL_SCENES: Record<
  string,
  { members: () => GridMember[]; options: GridOptions; distant?: number; capture?: string }
> = {
  'opaque members under a sun': {
    members: () => [MEMBERS.floor(), MEMBERS.caster()],
    options: { lights: [SUN] },
  },
  'a lamp near the view, none distant': {
    members: () => [MEMBERS.floor(), MEMBERS.caster()],
    options: { lights: [SUN, FRONT_LAMP], settings: { shadowDistantLightMode: 0 } },
  },
  'the lamp distant': {
    members: () => [MEMBERS.floor(), MEMBERS.caster()],
    options: { lights: [SUN, FRONT_LAMP], settings: { shadowDistantLightMode: 2 } },
    distant: 1,
  },
  'a translucent pane drawn sorted': {
    members: () => [MEMBERS.floor(), MEMBERS.caster(), MEMBERS.pane()],
    options: { lights: [SUN] },
  },
  'single-layer water': {
    members: () => [MEMBERS.floor(), MEMBERS.caster(), MEMBERS.water()],
    options: { lights: [SUN] },
  },
  'a reflection capture': {
    members: () => [MEMBERS.floor(), MEMBERS.caster()],
    options: { lights: [SUN] },
    capture: 'hall',
  },
}

/** The R1 rows of one still scene: its opening, then its clock running. */
async function stillScene(rows: GridRow[], name: string) {
  const { members, options, distant = 0, capture } = STILL_SCENES[name]
  const grid = await openGrid(gridScene(members()), options)
  try {
    // A capture the scene holds before its first image, as a page adds it (`addReflectionCapture`).
    if (capture) {
      grid.context.sceneReflectionCapture!.add({ id: capture, influenceRadius: 5 })
      grid.engine.refreshFogVolumes()
    }
    await openedRow(rows, grid, `${name}: opened, clock standing`, distant)
    await clockRow(rows, grid, `${name}: clock running, nothing in view reads it`)
  } finally {
    await grid.engine.dispose()
  }
}

/** The rows of a member whose graph drives `output` by the world's time: at rest while the clock
 *  stands, drawn at every tick while it runs, at rest again within K once it stands. */
async function clockedScene(rows: GridRow[], output: ClockedOutput) {
  const name = `a member whose ${output} reads the time`
  const members = [MEMBERS.floor(), MEMBERS.caster(), MEMBERS.clocked(output)]
  const grid = await openGrid(gridScene(members), { lights: [SUN] })
  try {
    await openedRow(rows, grid, `${name}: opened, clock standing`)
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
    const stood = `${name}: clock stood again`
    await gridRow(rows, stood, async () => {
      const seen = await observe(grid, () => (grid.clock.runs = false))
      return judgeStood(stood, seen, imagesToRest(grid))
    })
  } finally {
    await grid.engine.dispose()
  }
}

test('the rest grid, R1: a settled world draws nothing past K images on one view, its clock standing or running, scene by scene', async (t) => {
  t.mock.method(console, 'warn', () => {})
  // Each session closed names the stand-ins made once on its device that its handle sweeps
  // (`sessionSweep.ts`): an engine's line by design, no row of this table.
  t.mock.method(console, 'info', () => {})
  const rows: GridRow[] = []
  for (const name of Object.keys(STILL_SCENES)) await stillScene(rows, name)
  for (const output of ['baseColor', 'opacityMask', 'worldPositionOffset'] as const)
    await clockedScene(rows, output)
  assertGrid('R1, one view', rows)
})
