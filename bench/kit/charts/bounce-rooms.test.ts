// The indirect light's hard chart (`bounce-rooms.ts`): its walls cut round their holes and nothing
// more, its load laying one building and its repeats up and down, what moves in it moving on the
// world's clock — every building's, a pure function of time — and standing when paused, its
// repeats placed along the street and across the yard, the lamps of a late building following the
// shadows' switch; all of it dressed by the families of a headless world, which hands no pictures
// made by code and no compiler.
import test from 'node:test'
import assert from 'node:assert/strict'
import { controls, pressControl } from '../controls.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { object } from '../../../packages/sdk-browser/src/api/objectFamily.ts'
import type { ChartEngine } from './chart.ts'
import { dressed, freshPanels } from './charts.fixture.ts'
import { bounceRooms } from './bounce-rooms.ts'
import { bounceRoomsPieces, type Hole } from './bounceRoomsShell.ts'
import {
  BAYS,
  bounceRoomsBuilding,
  bounceRoomsVariant,
  FIRST,
  LENGTH,
  streetPlace,
  YARD,
} from './bounceRoomsStreet.ts'

/** The families a headless world has, none of a page's own: no pictures, no compiler. */
const ENGINE: ChartEngine = { geometry, light, material, math, object }

const areaOf = (pieces: readonly Hole[]) =>
  pieces.reduce((sum, [u0, u1, v0, v1]) => sum + (u1 - u0) * (v1 - v0), 0)

// Mutants: the lintel over a hole left out, red on the area; a hole's sill laid full height, red
// on the overlap.
test('a wall is cut round its holes: its pieces cover it all but the holes, once', () => {
  const holes: Hole[] = [
    [3, 4, 1, 2],
    [0.5, 1.5, 0, 2.1],
  ]
  const pieces = bounceRoomsPieces(6, 3, holes)
  assert.equal(areaOf(pieces), 6 * 3 - 1 - 2.1)
  for (const [u0, u1, v0, v1] of pieces) {
    assert.ok(u0 < u1 && v0 < v1, 'no empty piece')
    for (const [h0, h1, k0, k1] of holes)
      assert.ok(u1 <= h0 || u0 >= h1 || v1 <= k0 || v0 >= k1, 'no piece over a hole')
  }
  assert.deepEqual(bounceRoomsPieces(4, 3, []), [[0, 4, 0, 3]], 'a wall without hole is one box')
})

// Mutant: the gap between bays dropped, red on the bays' overlap.
test('the bays stand in a row, apart, inside the building’s length', () => {
  const bays = [...BAYS.values()]
  assert.equal(bays.length, 10)
  for (const [k, bay] of bays.entries()) {
    const next = bays[k + 1]
    if (next) assert.ok(bay.x0 + bay.width + 0.4 < next.x0, 'outer faces apart')
  }
  assert.ok(bays.at(-1)!.x0 + bays.at(-1)!.width < LENGTH)
})

// Mutant: the facing row not shifted by the length, red on its span.
test('the repeats stand along the row and across the yard, turned to face it', () => {
  const across = streetPlace(0)
  assert.deepEqual([across.x - LENGTH, across.z, across.turn], [0, YARD, Math.PI])
  const along = streetPlace(1)
  assert.equal(along.z, 0)
  assert.ok(along.x >= LENGTH, 'past the first building')
  assert.deepEqual(bounceRoomsVariant(3), bounceRoomsVariant(3), 'one variant a repeat')
  assert.notDeepEqual(bounceRoomsVariant(3), bounceRoomsVariant(4), 'each its own')
})

/** The place and turn of every node of `group`, deep. */
function poses(group: { children: readonly unknown[] }): number[] {
  const out: number[] = []
  const walk = (node: {
    position: { x: number; y: number; z: number }
    rotation: { y: number }
    children: readonly unknown[]
  }) => {
    out.push(node.position.x, node.position.y, node.position.z, node.rotation.y)
    for (const child of node.children) walk(child as typeof node)
  }
  for (const child of group.children) walk(child as Parameters<typeof walk>[0])
  return out
}

// Mutant: a mover reading a clock of its own (a counter) instead of the time, red on the pose at
// one time twice.
test('a building’s motions are a pure function of the time, and they move', () => {
  const kit = bounceRoomsBuilding(ENGINE, FIRST, () => true)
  const at = (time: number) => {
    for (const move of kit.movers) move(time)
    return poses(kit.group)
  }
  assert.equal(kit.movers.length, 2, 'the lamp, and the door with the panel')
  const one = at(2.5)
  at(7)
  assert.deepEqual(at(2.5), one, 'one pose at one time')
  assert.notDeepEqual(at(4), one, 'the door, the lamp and the panel move')
})

// Mutants: `load - 1` written `load`, red on the counts; the repeats left out of `animate`, red on
// the repeat that stands while the clock runs; a mover that writes a pose of its own on a paused
// frame, red on the pause.
test('the load lays the repeats up and down, every building moves, and the pause stands them', async (t) => {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, bounceRooms)
  const before = world.scene.children.length
  controls(bounceRooms.controls!, chart.onChange)
  const built = world.scene.children.length
  assert.equal(built, before + 2, 'at the page’s load of three, two repeats')
  for (const [load, repeats] of [
    [12, 11],
    [5, 4],
    [1, 0],
    [3, 2],
  ] as const) {
    pressControl('load', load)
    assert.equal(world.scene.children.length, before + repeats, `load ${load}`)
  }
  const repeat = world.scene.children.at(-1)!
  const first = world.scene.children.at(-3)!
  world.render()
  const [firstPose, repeatPose] = [poses(first), poses(repeat)]
  for (let tick = 0; tick < 6; tick++) world.render()
  assert.notDeepEqual(poses(first), firstPose, 'the first building moves')
  assert.notDeepEqual(poses(repeat), repeatPose, 'a repeat moves')
  pressControl('pause', true)
  world.render()
  const paused = poses(repeat)
  for (let tick = 0; tick < 3; tick++) world.render()
  assert.deepEqual(poses(repeat), paused, 'paused, nothing moves')
})

// Mutant: a late building's lamps cast whatever the switch, red on the repeat laid with the
// shadows off.
test('a building laid with the shadows off casts none', async (t) => {
  freshPanels(t)
  const { world, dressed: chart } = await dressed(t, bounceRooms)
  controls(bounceRooms.controls!, chart.onChange)
  pressControl('shadows', false)
  pressControl('load', 6)
  const lamps: { castShadow?: boolean; isLight?: boolean }[] = []
  world.scene.traverse((node) => {
    if ((node as { isLight?: boolean }).isLight) lamps.push(node as (typeof lamps)[number])
  })
  assert.ok(lamps.length > 6 * 3, 'every building’s lamps stand in the scene')
  assert.ok(
    lamps.every(({ castShadow }) => castShadow === false),
    'none casts',
  )
  pressControl('shadows', true)
  assert.ok(
    lamps.every(({ castShadow }) => castShadow === true),
    'all cast again',
  )
})
