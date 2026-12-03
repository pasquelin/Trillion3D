// The shadow yard's own facts (`shadow-yard.ts`): what each load lays, up then down — the lights
// that cast under the roof and the blocks of the ring —; what moves moves on the world's clock and
// stands on a paused one; its world dressed with a page's five families alone, no vertex lists, no
// pictures, no compiler; its motions pure functions of time; the chain-link's wires inside their
// fence; the tour's cuts where its header puts them and its glides through air alone; every lamp
// that moves `movable`; the bolts and pebbles out of every column's shadow.
import test from 'node:test'
import assert from 'node:assert/strict'
import { controls, pressControl } from '../controls.ts'
import { object } from '../../../packages/sdk-browser/src/api/objectFamily.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import type { ChartWorld } from './chart.ts'
import { dressed, freshPanels, headlessWorld } from './charts.fixture.ts'
import { SHADOW_YARD_STATIONS, shadowYard } from './shadow-yard.ts'
import {
  BASE_HEIGHT,
  BASE_SIDE,
  BOLTS_AT,
  COLONNADE_COLUMNS,
  COLONNADE_SPACING,
  COLONNADE_X,
  COLONNADE_Z,
  COLUMN_HEIGHT,
  COLUMN_RADIUS,
  shadowYardSmallThings,
} from './shadowYardFar.ts'
import { SUN_AT } from './shadowYardKit.ts'
import { cutsOf, stillLampsThatMove, tourThroughSolids } from './tourCheck.fixture.ts'
import { LIGHTS_PER_LOAD, MOST_LIGHTS, lampAt, circles } from './shadowYardHall.ts'
import { shadowYardDiamonds } from './shadowYardKit.ts'
import { BLOCKS_PER_LOAD, ringPlace, fanTurn, gateSwing, bobHeight } from './shadowYardMoving.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'

/** The local lights standing in `world`'s scene, and every node at its top. */
function counted(world: ChartWorld) {
  const { children } = world.scene
  const lamps = children.filter((node) => {
    const kind = (node as { kind?: string }).kind
    return kind === 'spot' || kind === 'point'
  })
  return { lamps: lamps.length, nodes: children.length }
}

/** Where every node that moves stands and how it is turned, and every local light's place. */
function poses(world: ChartWorld) {
  return world.scene.children
    .filter((node) => node.mobility === 'movable')
    .map(({ position: p, rotation: r }) =>
      [p.x, p.y, p.z, r.x, r.y].map((v) => v.toFixed(6)).join(),
    )
}

// Mutants: the lights shown as `load` and not `load * LIGHTS_PER_LOAD`, red on the lamps; the ring's
// blocks left in the scene when the load goes down (`shownNodes` not told), red on the nodes.
test('each load lays four lights that cast and six blocks of the ring, up then down', async (t) => {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, shadowYard)
  controls(shadowYard.controls!, chart.onChange)
  const opened = counted(world)
  assert.equal(opened.lamps, 3 * LIGHTS_PER_LOAD, 'the load a page opens at: 3')
  const laid = (load: number) => {
    pressControl('load', load)
    return counted(world)
  }
  const least = laid(1),
    most = laid(12),
    back = laid(3)
  assert.equal(least.lamps, LIGHTS_PER_LOAD)
  assert.equal(most.lamps, MOST_LIGHTS, 'the most: every light made ahead')
  assert.equal(most.nodes - least.nodes, 11 * (LIGHTS_PER_LOAD + BLOCKS_PER_LOAD))
  assert.deepEqual(back, opened, 'down again, the world the page opened on')
})

// Mutant: `animate` left unwritten for the ring (its blocks stood where `lay` made them), red on
// the moved poses; a mover placed from a clock of its own (`Date.now()`), red on the paused one.
test('what moves moves on the world’s clock and stands on a paused one', async (t) => {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, shadowYard)
  controls(shadowYard.controls!, chart.onChange)
  world.render()
  const first = poses(world)
  for (let tick = 0; tick < 6; tick++) world.render()
  const later = poses(world)
  assert.ok(first.length >= 3 * BLOCKS_PER_LOAD + 3, 'the ring, the fan, the gate and the bob')
  assert.ok(
    later.every((pose, k) => pose !== first[k]),
    'every mover moved',
  )
  pressControl('pause', true)
  world.render()
  const paused = poses(world)
  for (let tick = 0; tick < 6; tick++) world.render()
  assert.deepEqual(poses(world), paused, 'paused, nothing moves')
})

// Mutant: a bay reaching for `engine.buffer` or `engine.texture` unguarded, red on the dress.
test('the yard dresses with a page’s five families alone', async (t) => {
  freshPanels(t)
  const world = await headlessWorld(t)
  const chart = shadowYard.dress(world, { geometry, light, material, math, object })
  controls(shadowYard.controls!, chart.onChange)
  for (let tick = 0; tick < 3; tick++) world.render()
  assert.ok(counted(world).nodes > 100, 'the yard stands')
})

// Mutants: a ring walked by a draw of its own, red on the repeat; every ring walking one way, red
// on the second ring's sense; a lamp circling from a phase of the frame, red on the repeat.
test('the motions are pure functions of time', () => {
  assert.deepEqual(ringPlace(5, 3.2), ringPlace(5, 3.2))
  const turn = (k: number) => {
    const at = (time: number) =>
      Math.atan2(ringPlace(k, time).at[2] - 4, ringPlace(k, time).at[0] - 13)
    return Math.sin(at(0.1) - at(0))
  }
  assert.ok(turn(0) > 0 && turn(24) < 0, 'each ring walks the other way from the one inside it')
  assert.deepEqual(lampAt(3, 7.5), lampAt(3, 7.5))
  assert.ok(circles(0) && !circles(1))
  assert.deepEqual(lampAt(1, 0), lampAt(1, 9), 'a lamp that does not circle stands')
  for (const motion of [fanTurn, gateSwing, bobHeight]) assert.equal(motion(2.5), motion(2.5))
})

// Mutant: a wire clipped at its line's whole length (`v1` not held to the width), red on its ends.
test('the chain-link’s wires stay inside their fence', () => {
  const width = 4,
    height = 1.8
  const wires = shadowYardDiamonds(width, height, 0.06)
  assert.ok(wires.length > 100)
  for (const {
    middle: [u, v],
    length,
  } of wires) {
    const half = length / 2 / Math.SQRT2
    assert.ok(u - half >= -1e-9 && u + half <= width + 1e-9, `across: ${u} ± ${half}`)
    assert.ok(v - half >= -1e-9 && v + half <= height + 1e-9, `up: ${v} ± ${half}`)
  }
})

// Mutants: the cut set on the station a cut arrives at (`glide: 0` on the bolts' view, as it
// stood), red: the yard glided down to the bolts and cut away from them; a passing point stood at.
test('the tour cuts to the bolts and to the view straight down, and nowhere else', () => {
  const stations = SHADOW_YARD_STATIONS
  const bolts = stations.findIndex(
    ({ target }) => target[0] === BOLTS_AT[0] && target[2] === BOLTS_AT[2],
  )
  const down = stations.findIndex(
    ({ eye, target }) => Math.hypot(eye[0] - target[0], eye[2] - target[2]) < 0.1,
  )
  const before = (k: number) => (k + stations.length - 1) % stations.length
  assert.deepEqual(
    cutsOf(stations),
    [before(bolts), before(down)].sort((a, b) => a - b),
  )
})

// Mutant: the stations as they stood, gliding through the wire grid's post, the hall's west wall,
// the wall between its bays and its roof: red on the first, named.
test('no glide of the tour carries the eye into a solid or a mover, at any load and any instant', async (t) => {
  const { crossed, movers } = await tourThroughSolids(t, shadowYard, SHADOW_YARD_STATIONS)
  assert.deepEqual(crossed, [])
  // The ring's blocks, more at each load, the fan, the gate and the bobbing block.
  assert.ok(
    movers.every((count, k) => count > 0 && (k === 0 || count > movers[k - 1]!)),
    `the movers the sweep saw: ${movers}`,
  )
})

// Mutant: a circling lamp left `stationary`, red, named.
test('every lamp the yard moves is movable', async (t) => {
  assert.deepEqual(await stillLampsThatMove(t, shadowYard), [])
})

// Mutant: the bolts' patch where it stood, 0.6 m north of the first column: a third of it in the
// column's shadow, red.
test('no bolt or pebble lies in the shadow of a column or its base', () => {
  const run = [-SUN_AT[0], -SUN_AT[2]]
  const across = Math.hypot(run[0]!, run[1]!)
  const [along, side] = [run.map((v) => v / across), [-run[1]! / across, run[0]! / across]]
  const rise = SUN_AT[1] / Math.hypot(SUN_AT[0], SUN_AT[2])
  const casters = Array.from({ length: COLONNADE_COLUMNS }, (_, k) => [
    { z: COLONNADE_Z - k * COLONNADE_SPACING, radius: COLUMN_RADIUS, height: COLUMN_HEIGHT },
    // A base's half diagonal: the widest it is across the light.
    { z: COLONNADE_Z - k * COLONNADE_SPACING, radius: BASE_SIDE / Math.SQRT2, height: BASE_HEIGHT },
  ]).flat()
  const { bolts, pebbles } = shadowYardSmallThings()
  for (const { at, size = [1, 1, 1] } of [...bolts, ...pebbles]) {
    const reach = maxOf(size)
    for (const { z, radius, height } of casters) {
      const d = [at[0] - COLONNADE_X, at[2] - z]
      const down = d[0]! * along[0]! + d[1]! * along[1]!
      const off = Math.abs(d[0]! * side[0]! + d[1]! * side[1]!)
      const shaded = down > -radius && down < height / rise + radius && off < radius + reach
      assert.ok(!shaded, `the thing at ${at.map((v) => v.toFixed(2))} lies in the shadow of z ${z}`)
    }
  }
})
