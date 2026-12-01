// The reflection hall's own facts (`reflection-hall.ts`): what each load lays, up then down, in a
// headless world dressed without the pictures made by code or the compiler run in a page; what
// moves moves on the world's clock and stands on a paused one; the tour gliding through air alone,
// never cutting; every lamp that moves `movable`.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { controls, pressControl } from '../controls.ts'
import { dressed, freshPanels } from './charts.fixture.ts'
import { REFLECTION_HALL_STATIONS, reflectionHall } from './reflection-hall.ts'
import { cutsOf, stillLampsThatMove, tourThroughSolids } from './tourCheck.fixture.ts'
import { REFLECTION_HALL_LOAD, reflectionHallCounts } from './reflectionHallKit.ts'

const [LEAST, MOST, START] = REFLECTION_HALL_LOAD
/** The nodes a unit of load adds: three chrome spheres, a hovering block's three parts four
 *  times, an orbiter and a racer. */
const NODES_A_LOAD = 3 + 3 * 4 + 2

/** The hall dressed in a headless world, its panel told, at the load a page opens at. */
async function hall(t: TestContext) {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, reflectionHall)
  controls(reflectionHall.controls!, chart.onChange)
  return world
}

type Child = {
  position: { x: number; y: number; z: number }
  instanceMatrix?: { count: number }
  count?: number
}

/** The counts of the beads' three kinds: the nodes of many copies whose capacity is the most's. */
const beadsOf = (children: readonly Child[]) =>
  children
    .filter(({ instanceMatrix }) => instanceMatrix?.count === reflectionHallCounts(MOST).beads)
    .map(({ count }) => count)

// Mutants: a part of the hovering blocks shown at another count, red on the nodes; the beads' count
// left at the load a page opens at, red on the beads.
test('each load lays its spheres, blocks, beads and movers, up then down, the bays staying', async (t) => {
  const world = await hall(t)
  const children = () => world.scene.children as unknown as Child[]
  const atStart = children().length
  assert.deepEqual(beadsOf(children()), [50 * START, 50 * START, 50 * START])
  const laid: Record<number, number> = {}
  for (const load of [LEAST, MOST, LEAST, START]) {
    pressControl('load', load)
    world.render()
    laid[load] ??= children().length
    assert.equal(children().length, laid[load], `load ${load} lays the same nodes each time`)
    assert.equal(children().length - atStart, NODES_A_LOAD * (load - START), `load ${load}`)
    assert.deepEqual(beadsOf(children()), Array(3).fill(reflectionHallCounts(load).beads))
  }
})

/** Each child's place, as a key. */
const places = (children: readonly Child[]) =>
  children.map(({ position: { x, y, z } }) => `${x},${y},${z}`)

// Mutants: the animation written from a time carried over frames, or the lamp left unwritten, red on
// the count moved; the pause not standing the clock, red on the paused frames.
test('the orbiters, the racers and the swinging lamp move on the clock and stand on a paused one', async (t) => {
  const world = await hall(t)
  pressControl('load', 2)
  for (let tick = 0; tick < 3; tick++) world.render()
  const children = () => world.scene.children as unknown as Child[]
  const before = places(children())
  for (let tick = 0; tick < 3; tick++) world.render()
  const moved = places(children()).filter((place, k) => place !== before[k]).length
  // Two orbiters, two racers, the lamp and its bulb.
  assert.equal(moved, 2 * 2 + 2)
  pressControl('pause', true)
  world.render()
  const paused = places(children())
  for (let tick = 0; tick < 3; tick++) world.render()
  assert.deepEqual(places(children()), paused, 'a paused clock moves nothing')
})

// Mutant: a cut where the header calls none, red.
test('the tour never cuts: its header calls no cut', () => {
  assert.deepEqual(cutsOf(REFLECTION_HALL_STATIONS), [])
})

// Mutants: the stations as they stood, gliding past a strip's pole, through the bars' black wall,
// the corridor's mirror and the wall mirror of the hidden block: red on the first, named; the eye
// leaving the strips low, through a racer's lane (no rise first), red from load 3 on.
test('no glide of the tour carries the eye into a solid or a mover, at any load and any instant', async (t) => {
  const { crossed, movers } = await tourThroughSolids(t, reflectionHall, REFLECTION_HALL_STATIONS)
  assert.deepEqual(crossed, [])
  // The orbiters and the racers, more at each load, and the swinging lamp's bulb.
  assert.ok(
    movers.every((count, k) => count > 0 && (k === 0 || count > movers[k - 1]!)),
    `the movers the sweep saw: ${movers}`,
  )
})

// Mutant: the swinging lamp left `stationary`, red, named.
test('every lamp the hall moves is movable', async (t) => {
  assert.deepEqual(await stillLampsThatMove(t, reflectionHall), [])
})
