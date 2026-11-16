// A member whose graph reads the world's time, the clock running: the image moves with that clock
// while a view draws the member or its shadow, and only then (`WebgpuVisState.graphsAnimated`: the
// classes the views draw and the casters' raster outputs, `../geometry/clusters/shownPrimitives.ts`).
// Each scene first opens and rests, the clock standing. Shown, the clock running, the main view is
// drawn at every tick, for the member's clock (`graphsAnimated`); hidden, it rests, the clock no
// reason; shown again, it is drawn from the next tick, for the clock again. Under a distant lamp
// whose map is drawn, a hidden member's clock owes that lamp no turn: the clock run, no image. Hidden
// while it casts its shadow (`castHiddenShadow`), the view is drawn at every tick, for the clock.
// Played on the engine's own frame on the kit's device, as the rest grid plays it (`restGrid.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { MAIN_KEY, lastChanges, openGrid, type Grid } from './restGrid.fixture.ts'
import { imagesToRest } from './restGridHorizons.fixture.ts'
import { REST_TICKS, observe, type GridRow, type Seen } from './restGridRows.fixture.ts'
import { judgeMoving, judgeNoOp, judgeOpening, judgeStood } from './restGridJudges.fixture.ts'
import {
  FRONT_LAMP,
  MEMBERS,
  SUN,
  gridScene,
  memberOf,
  type ClockedOutput,
} from './restGridScenes.fixture.ts'
import type { SceneLight } from '../../../sdk-core/src/scene/light/contracts.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'

/** The lamp's shadow taken at the grid's size: on views 32 pixels wide its shadow is some 17 texels
 *  across, under the fade's least (`shadowMinResolution`, 32), and the local lights' gate takes it
 *  away (`pagedShadowLocalShadowGate`) — no map, no turn of it to watch. With no fade every size is whole. */
const LAMP_SHADOW = { shadowFadeResolution: 0 }
/** Every lamp distant, its map drawn: its plans read the casters' clocks too. */
const DISTANT = { ...LAMP_SHADOW, shadowDistantLightMode: 2 }
/** No lamp distant: every map kept page by page. */
const KEPT = { ...LAMP_SHADOW, shadowDistantLightMode: 0 }
/** Ticks past the slowest convergence a change could draw the view for. */
const PAST = 30
/** The reason a view is drawn at every image for a graph on a running clock (`EVERY_IMAGE_TERMS`). */
const CLOCK = 'graphsAnimated'

/** `row` green, or the assertion that names it. */
const green = (row: GridRow) => assert.equal(row.red, false, `${row.id}: ${row.observed}`)

/** Whether the main view's images of `seen` were drawn, one at least, for the member's clock. */
const forClock = (seen: Seen) => seen.views[MAIN_KEY]?.drawnBy.includes(CLOCK) ?? false

/** `grid` opened, nothing drawn yet, the clock standing: every view rests (`judgeOpening`, K read
 *  once it rests, `distant` lamps among its lights), as the grid's opening row judges it. */
async function opened(grid: Grid, distant: number) {
  const seen = await observe(grid, () => {}, REST_TICKS)
  green(
    judgeOpening('opened, clock standing', seen, imagesToRest(grid, distant), lastChanges(grid)),
  )
}

/** `change` applied to `grid` at rest, then the main view drawn at each tick, past every image it
 *  could draw for anything but the clock (`imagesToRest`), and drawn for the clock. */
async function drawnEveryTick(grid: Grid, id: string, change: () => unknown, clock = true) {
  const ticks = imagesToRest(grid, 1) + PAST
  const seen = await observe(grid, change, ticks, ticks)
  green(judgeMoving(id, seen, [MAIN_KEY]))
  const main = seen.views[MAIN_KEY]
  const told = `${id}: drawn for [${main?.because}], image by image ${main?.drawnBy.join(' ')}`
  if (clock) assert.ok(forClock(seen), told)
}

/** `change` applied to `grid`, then every view resting within K images, still for good, none of
 *  its images drawn for the clock. */
async function rests(grid: Grid, id: string, change: () => unknown) {
  const seen = await observe(grid, change)
  green(judgeStood(id, seen, imagesToRest(grid, 1)))
  assert.ok(!forClock(seen), `${id}: drawn for the clock`)
}

/** How a scene is lit: its lights, the settings it opens with, and how many of its lamps are
 *  distant. */
interface Lit {
  lights: readonly SceneLight[]
  settings: Record<string, unknown>
  distant: number
}

/** A grid of the floor, the caster and a member whose `output` reads the time, `lit` so, opened
 *  and rested; `play` given the grid and that member; the session closed. */
async function played(
  output: ClockedOutput,
  { lights, settings, distant }: Lit,
  play: (grid: Grid, reader: Object3D) => Promise<void>,
) {
  const scene = gridScene([MEMBERS.floor(), MEMBERS.caster(), MEMBERS.clocked(output)])
  const grid = await openGrid(scene, { lights, settings })
  try {
    await opened(grid, distant)
    await play(grid, memberOf(scene, `clocked-${output}`))
  } finally {
    await grid.engine.dispose()
  }
}

const OUTPUTS = ['worldPositionOffset', 'opacityMask'] as const

/** The sun alone, every setting its default: the virtual maps. */
const UNDER_SUN: Lit = { lights: [SUN], settings: {}, distant: 0 }
/** The sun and a distant lamp over the caster, its map drawn. */
const DISTANT_LAMP: Lit = { lights: [SUN, FRONT_LAMP], settings: DISTANT, distant: 1 }
/** The sun and that lamp, its map kept page by page. */
const KEPT_LAMP: Lit = { lights: [SUN, FRONT_LAMP], settings: KEPT, distant: 0 }

for (const output of OUTPUTS)
  test(`a member whose ${output} reads the time, under the sun: drawn for the clock shown, rests hidden, drawn for it from the next tick shown again`, async (t) => {
    t.mock.method(console, 'warn', () => {})
    t.mock.method(console, 'info', () => {})
    await played(output, UNDER_SUN, async (grid, reader) => {
      await drawnEveryTick(grid, 'shown, the clock running', () => (grid.clock.runs = true))
      await rests(grid, 'hidden while the clock runs', () => (reader.visible = false))
      await drawnEveryTick(grid, 'shown again', () => (reader.visible = true))
    })
  })

// A distant lamp whose map is drawn: a hidden member's clock is no caster's (it casts nothing), so
// the lamp owes no turn for it. Shown again, the lamp's shadow follows the clock: the view is drawn
// at every tick, its shadow's redraw (`shadowsPending`) the first reason the hold names.
for (const output of OUTPUTS)
  test(`a member whose ${output} reads the time, a distant lamp drawn: hidden, the clock run draws no image; shown, drawn at every tick`, async (t) => {
    t.mock.method(console, 'warn', () => {})
    t.mock.method(console, 'info', () => {})
    await played(output, DISTANT_LAMP, async (grid, reader) => {
      await rests(grid, 'hidden, the clock standing', () => (reader.visible = false))
      const seen = await observe(grid, () => (grid.clock.runs = true), REST_TICKS)
      green(judgeNoOp('the clock run while hidden', seen, 'R1'))
      await drawnEveryTick(grid, 'shown, the clock running', () => (reader.visible = true), false)
    })
  })

// Under lamps whose maps are kept page by page, no distant lamp's turn draws the view again: the
// shadow of a member hidden while it casts moves only where its clock draws the view.
for (const output of OUTPUTS)
  test(`a member whose ${output} reads the time, hidden while it casts its shadow: the view drawn at every tick, for the clock`, async (t) => {
    t.mock.method(console, 'warn', () => {})
    t.mock.method(console, 'info', () => {})
    await played(output, KEPT_LAMP, async (grid, reader) => {
      await drawnEveryTick(grid, 'hidden while it casts its shadow', () => {
        grid.clock.runs = true
        reader.castHiddenShadow = true
        reader.visible = false
      })
    })
  })
