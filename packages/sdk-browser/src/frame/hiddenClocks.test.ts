// A member whose graph reads the world's time, the clock running: the image moves with that clock
// while a view draws the member or its shadow, and only then (`WebgpuVisState.graphsAnimated`: the
// classes the views draw and the casters' raster outputs, `../geometry/clusters/shownPrimitives.ts`).
// Under a distant lamp: shown, the main view is drawn at every tick past every convergence it could
// draw for; hidden, it rests; shown again, it is drawn from the next tick and at every tick after.
// Hidden while it casts its shadow (`castHiddenShadow`), it is drawn at every tick.
// Played on the engine's own frame on the kit's device, as the rest grid plays it (`restGrid.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { MAIN_KEY, openGrid, type Grid } from './restGrid.fixture.ts'
import { imagesToRest } from './restGridHorizons.fixture.ts'
import { observe } from './restGridRows.fixture.ts'
import { judgeMoving, judgeStood } from './restGridJudges.fixture.ts'
import {
  FRONT_LAMP,
  MEMBERS,
  SUN,
  gridScene,
  memberOf,
  type ClockedOutput,
} from './restGridScenes.fixture.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'

/** The lamp's shadow taken at the grid's size: on views 32 pixels wide its shadow is some 17 texels
 *  across, under the fade's least (`shadowMinResolution`, 32), and the local lights' gate takes it
 *  away (`vsmLocalShadowGate`) — no map, no turn of it to watch. With no fade every size is whole. */
const LAMP_SHADOW = { shadowFadeResolution: 0 }
/** Every lamp distant: its plans read the casters' clocks too. */
const DISTANT = { ...LAMP_SHADOW, shadowDistantLightMode: 2 }
/** No lamp distant: every map kept page by page. */
const KEPT = { ...LAMP_SHADOW, shadowDistantLightMode: 0 }
/** Ticks past the slowest convergence a change could draw the view for. */
const PAST = 30

/** `change` applied to `grid`, then the main view drawn at each tick, past every image it could
 *  draw for anything but the clock (`imagesToRest`). */
async function drawnEveryTick(grid: Grid, id: string, change: () => unknown) {
  const ticks = imagesToRest(grid, 1) + PAST
  const row = judgeMoving(id, await observe(grid, change, ticks, ticks), [MAIN_KEY])
  assert.equal(row.red, false, `${id}: ${row.observed}`)
}

/** `change` applied to `grid`, then every view resting within K images, still for good. */
async function rests(grid: Grid, id: string, change: () => unknown) {
  const row = judgeStood(id, await observe(grid, change), imagesToRest(grid, 1))
  assert.equal(row.red, false, `${id}: ${row.observed}`)
}

/** A grid of the floor, the caster and a member whose `output` reads the time, under the sun and a
 *  lamp, opened with `settings`; `play` given the grid and that member; the session closed. */
async function played(
  output: ClockedOutput,
  settings: Record<string, unknown>,
  play: (grid: Grid, reader: Object3D) => Promise<void>,
) {
  const scene = gridScene([MEMBERS.floor(), MEMBERS.caster(), MEMBERS.clocked(output)])
  const grid = await openGrid(scene, { lights: [SUN, FRONT_LAMP], settings })
  try {
    await play(grid, memberOf(scene, `clocked-${output}`))
  } finally {
    await grid.engine.dispose()
  }
}

const OUTPUTS = ['worldPositionOffset', 'opacityMask'] as const

for (const output of OUTPUTS)
  test(`a member whose ${output} reads the time, a distant lamp: drawn shown, rest hidden, drawn from the next tick shown again`, async (t) => {
    t.mock.method(console, 'warn', () => {})
    t.mock.method(console, 'info', () => {})
    await played(output, DISTANT, async (grid, reader) => {
      await drawnEveryTick(grid, 'shown, the clock running', () => (grid.clock.runs = true))
      await rests(grid, 'hidden while the clock runs', () => (reader.visible = false))
      await drawnEveryTick(grid, 'shown again', () => (reader.visible = true))
    })
  })

// Under lamps whose maps are kept page by page, no distant lamp's turn draws the view again: the
// shadow of a member hidden while it casts moves only where its clock draws the view.
for (const output of OUTPUTS)
  test(`a member whose ${output} reads the time, hidden while it casts its shadow: the view drawn at every tick`, async (t) => {
    t.mock.method(console, 'warn', () => {})
    t.mock.method(console, 'info', () => {})
    await played(output, KEPT, async (grid, reader) => {
      grid.clock.runs = true
      await drawnEveryTick(grid, 'hidden while it casts its shadow', () => {
        reader.castHiddenShadow = true
        reader.visible = false
      })
    })
  })
