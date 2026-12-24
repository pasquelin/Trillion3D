// `world.awaitPages()` settles once every mesh the view shows draws with its pages (#1785). What lands after it is the merged mesh of a
// cell of still placements (`worldAssemblies.ts`), which no image waits for: its placements draw themselves until it stands in for them.

import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { engineWorld, framesUntil } from './engineWorld.fixture.ts'
import { awaitViewPages } from './session.ts'

type EngineWorld = ReturnType<typeof engineWorld>

/** The pairs of tiles of a scene, the two of a pair of one shape and one material: a cell each. */
const PAIRS = 24

/** A tile of `side`, worn grey, at `(x, 0, -6)`. */
function tile(x: number, side = 0.2, worn = material.meshBasic({ color: 0x808080 })) {
  const mesh = object.mesh(geometry.plane(side, side), worn)
  mesh.position.set(x, 0, -6)
  return mesh
}

/** `PAIRS` pairs of tiles added to `world`, each pair of its own size and material. */
function pairsIn(world: EngineWorld) {
  const tiles = Array.from({ length: PAIRS }, (_, k) => {
    const worn = material.meshBasic({ color: [k / PAIRS, 0.5, 0.5] })
    return [-1, 1].map((side) => tile(side * (0.1 + k * 0.05), 0.1 + k * 0.01, worn))
  }).flat()
  tiles.forEach((mesh) => world.scene.add(mesh))
  return tiles
}

/** `world.awaitPages()` on the runtime of `world`. */
const awaited = (world: EngineWorld) => awaitViewPages(world.runtime, () => world.runtime.explorer)

/** How many of `meshes` the last image drawn leaves out. */
const missing = (world: EngineWorld, meshes: readonly Mesh[]) =>
  meshes.filter((mesh) => !world.inImage(mesh)).length

test('every mesh of the view draws as the wait settles, and still does while its cells merge', async (t) => {
  const world = engineWorld(t)
  // The session is open first: the tiles join it, as those of a page that adds them while it draws.
  world.scene.add(tile(0, 0.4))
  await awaited(world)
  const tiles = pairsIn(world)
  await awaited(world)
  assert.equal(missing(world, tiles), 0, 'the tiles the image leaves out as the wait settles')
  const merged = () => tiles.filter((mesh) => world.runtime.assemblyOf(mesh)?.givesWay).length
  assert.equal(merged(), 0, 'no tile has given way to its cell yet')
  let lost = 0
  await framesUntil(async () => {
    world.runtime.render()
    lost += missing(world, tiles)
    await pause(16)
  })(() => merged() === tiles.length, 'the pairs are merged after the wait')
  assert.equal(lost, 0, 'no frame lost a tile to a merge')
})

test('a mesh added as the wait starts draws as it settles; one removed holds nothing', async (t) => {
  const world = engineWorld(t)
  const [kept, gone, came] = [tile(-1), tile(0, 0.3), tile(1, 0.4)]
  world.scene.add(tile(0, 0.5))
  await awaited(world)
  world.scene.add(kept, gone)
  const wait = awaited(world)
  world.scene.add(came)
  world.scene.remove(gone)
  await wait
  assert.equal(missing(world, [kept, came]), 0)
  assert.equal(world.inImage(gone), false)
})

test('a mesh whose geometry cannot be read holds no wait: the others draw', async (t) => {
  const world = engineWorld(t)
  const [good, bad] = [tile(-1), tile(1, 0.3)]
  Object.defineProperty(bad.geometry.attributes, 'position', {
    get() {
      throw new Error('unreadable')
    },
  })
  world.scene.add(good, bad)
  await awaited(world)
  assert.ok(world.inImage(good))
  assert.equal(world.inImage(bad), false)
})

test('a world disposed during the wait ends it', async (t) => {
  const world = engineWorld(t)
  world.scene.add(tile(0))
  // The session is open first: the wait under test is the one for its pages.
  await awaited(world)
  world.scene.add(tile(1, 0.3))
  let ended = false
  const wait = awaited(world).then(() => (ended = true))
  await pause(0)
  assert.equal(ended, false, 'the wait runs as the world is disposed')
  world.runtime.dispose()
  await wait
})
