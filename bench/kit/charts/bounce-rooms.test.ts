// The indirect light's hard chart (`bounce-rooms.ts`): its walls cut round their holes and nothing
// more, its load laying one building and its repeats up and down, what moves in it moving on the
// world's clock — every building's, a pure function of time — and standing when paused, its
// repeats placed along the street and across the yard, the lamps of a late building following the
// shadows' switch; all of it dressed by the families of a headless world, which hands no pictures
// made by code and no compiler.
import { cross2 } from '../../../packages/math/src/vector/vector.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { controls, pressControl } from '../controls.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { object } from '../../../packages/sdk-browser/src/api/objectFamily.ts'
import type { ChartEngine } from './chart.ts'
import { freshPanels } from '../controls.fixture.ts'
import { dressed, panelled } from './charts.fixture.ts'
import { bounceRooms } from './bounce-rooms.ts'
import { bounceRoomsPieces, type Hole } from './bounceRoomsShell.ts'
import { AJAR } from './bounceRoomsSealed.ts'
import {
  BAYS,
  bayAt,
  bounceRoomsBuilding,
  bounceRoomsVariant,
  FIRST,
  LENGTH,
  streetPlace,
  YARD,
} from './bounceRoomsStreet.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'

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
  const { world } = await panelled(t, bounceRooms)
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

/** A point of the ground plane, x and z. */
type Flat = readonly [x: number, z: number]

/** The corners of `mesh`'s box seen from above, in the building's frame. */
function footprint(mesh: {
  geometry: {
    computeBoundingBox(): { min: { x: number; z: number }; max: { x: number; z: number } }
  }
  matrixWorld: Parameters<ReturnType<typeof math.vector3>['applyMatrix4']>[0]
}): Flat[] {
  const { min, max } = mesh.geometry.computeBoundingBox()
  return [
    [min.x, min.z],
    [max.x, min.z],
    [max.x, max.z],
    [min.x, max.z],
  ].map(([x, z]) => {
    const at = math.vector3(x, 0, z).applyMatrix4(mesh.matrixWorld)
    return [at.x, at.z] as const
  })
}

/** How far the point `p` stands from the segment `a`–`b`. */
function toSegment([px, pz]: Flat, [ax, az]: Flat, [bx, bz]: Flat) {
  const [dx, dz] = [bx - ax, bz - az]
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz)))
  return Math.hypot(px - ax - t * dx, pz - az - t * dz)
}

/** Whether `p` stands inside the convex polygon `poly`, its corners in turn. */
const inside = (p: Flat, poly: readonly Flat[]) => {
  const sides = poly.map((a, k) => {
    const b = poly[(k + 1) % poly.length]!
    return Math.sign(cross2(b[0] - a[0], b[1] - a[1], p[0] - a[0], p[1] - a[1]))
  })
  return sides.every((s) => s >= 0) || sides.every((s) => s <= 0)
}

/** The narrowest gap between two convex footprints, 0 where they meet. */
function gapBetween(a: readonly Flat[], b: readonly Flat[]) {
  if (a.some((p) => inside(p, b)) || b.some((p) => inside(p, a))) return 0
  let gap = Infinity
  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const)
    for (const p of from)
      for (const [k, q] of to.entries())
        gap = Math.min(gap, toSegment(p, q, to[(k + 1) % to.length]!))
  return gap
}

/** The clear opening the door left ajar leaves, metres: the narrowest gap between its leaf and the
 *  jamb it leaves, read from the meshes the building lays. */
function ajarOpening(variant: Parameters<typeof bounceRoomsBuilding>[1]) {
  const kit = bounceRoomsBuilding(ENGINE, variant, () => true)
  kit.group.updateMatrixWorld(true)
  const { x0, width } = bayAt('ajar')
  const meshes: Parameters<typeof footprint>[0][] = []
  const leaves: Parameters<typeof footprint>[0][] = []
  kit.group.traverse((node) => {
    if (!(node as { isMesh?: boolean }).isMesh) return
    const mesh = node as unknown as Parameters<typeof footprint>[0]
    const xs = footprint(mesh).map(([x]) => x)
    if (minOf(xs) < x0 - 1e-9 || maxOf(xs) > x0 + width + 1e-9) return
    ;(node.parent === (kit.group as unknown) ? meshes : leaves).push(mesh)
  })
  assert.equal(leaves.length, 1, 'one hinged leaf in the bay')
  const jamb = meshes.filter((mesh) => {
    const box = mesh.geometry.computeBoundingBox()
    const [x, z] = footprint(mesh).reduce(([mx, mz], [px, pz]) => [
      Math.min(mx, px),
      Math.min(mz, pz),
    ])
    return (
      Math.abs(x - (x0 + AJAR.from + AJAR.width)) < 1e-9 &&
      Math.abs(z - AJAR.partition) < 1e-9 &&
      box.max.x - box.min.x < width
    )
  })
  assert.equal(jamb.length, 1, 'the partition’s piece beside the doorway')
  return gapBetween(footprint(leaves[0]!), footprint(jamb[0]!))
}

/** The slit the door ajar's head promises, metres: three to sixteen centimetres. */
const SLIT = { min: 0.03, max: 0.16 }

// Mutant: the leaf hinged on the partition's centre line, inside the wall's thickness, red on the
// opening of a few millimetres it leaves.
test('the door ajar leaves a slit of a few centimetres, at every building', () => {
  const variants = [FIRST, ...Array.from({ length: 11 }, (_, k) => bounceRoomsVariant(k))]
  for (const [k, variant] of variants.entries()) {
    const opening = ajarOpening(variant)
    assert.ok(
      opening >= SLIT.min && opening <= SLIT.max,
      `building ${k}: a slit of ${(opening * 100).toFixed(2)} cm`,
    )
  }
})
