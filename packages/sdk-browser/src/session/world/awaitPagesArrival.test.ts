// `world.awaitPages()` settles once every mesh the view shows draws with its pages (#1785). What lands after it is the merged mesh of a
// cell of still placements (`worldAssemblies.ts`), which no image waits for: its placements draw themselves until it stands in for them.

import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { Batch } from './batches.ts'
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

/** `world.awaitPages()` on the runtime of `world`, `heard` told its progress. */
const awaited = (world: EngineWorld, heard?: Parameters<typeof awaitViewPages>[2]) =>
  awaitViewPages(world.runtime, () => world.runtime.explorer, heard)

/** The merged meshes of cells that join the session `world` has open, from now on. */
function mergedOf(t: TestContext, world: EngineWorld) {
  const explorer = world.runtime.explorer!,
    joins = t.mock.method(explorer, 'addPlacements')
  return () =>
    joins.mock.calls
      .map((call) => call.arguments[0] as unknown as Batch)
      .filter((batch) => batch.cut.key.startsWith('assembly:'))
}

/** How many of `meshes` the last image drawn leaves out. */
const missing = (world: EngineWorld, meshes: readonly Mesh[]) =>
  meshes.filter((mesh) => !world.inImage(mesh)).length

test('every mesh of the view draws as the wait settles; no cell stands in for its tiles before its pages land', async (t) => {
  // The world's clock stands still through the wait: no cell is quiet before it moves, however slow
  // the machine.
  const clock = new Float64Array(1)
  const world = engineWorld(t, undefined, undefined, { clock })
  // The session is open first: the tiles join it, as those of a page that adds them while it draws.
  world.scene.add(tile(0, 0.4))
  await awaited(world)
  const cells = mergedOf(t, world)
  const tiles = pairsIn(world)
  await awaited(world)
  assert.equal(missing(world, tiles), 0, 'the tiles the image leaves out as the wait settles')
  const merged = () => tiles.filter((mesh) => world.runtime.assemblyOf(mesh)?.givesWay).length
  assert.equal(merged(), 0, 'no tile has given way to its cell yet')
  // Mutant: the merged mesh's pages not waited for (`assemblies/stepping.ts`, `stepCell`), red.
  const { sourceResident } = world.runtime.explorer!
  let early = 0
  await framesUntil(async () => {
    clock[0] += 100
    world.runtime.render()
    for (const { rows } of cells()) if (rows?.live[0] === 1 && !sourceResident!(rows, 0)) early++
    await pause(16)
  })(() => merged() === tiles.length, 'the pairs are merged after the wait')
  world.runtime.render()
  // Read from the image itself, not from the engine's own word on its pages.
  const standing = cells().filter((batch) => world.seatInImage({ batch, row: 0 })).length
  assert.equal(standing, PAIRS, 'each cell stands in for its pair')
  assert.equal(early, 0, 'a cell that stands in for its tiles has its pages')
})

test('a mesh added as the wait starts draws as it settles; one removed holds nothing', async (t) => {
  const world = engineWorld(t)
  const [kept, gone, came] = [tile(-1), tile(0, 0.3), tile(1, 0.4)]
  // Another tile shares its rows' batch, which stays in the image when it leaves.
  const twin = object.mesh(gone.geometry, gone.material)
  twin.position.set(0, 1, -6)
  world.scene.add(tile(0, 0.5), gone, twin)
  await awaited(world)
  // The row it draws from is read after it lost its seat: one left in the image would show.
  const row = { ...world.seatOf(gone)! }
  assert.ok(world.seatInImage(row), 'drawn before it is removed')
  const passing = tile(2, 0.6)
  world.scene.add(kept, passing)
  const wait = awaited(world)
  world.scene.add(came)
  world.scene.remove(gone, passing)
  await wait
  assert.equal(missing(world, [kept, came, twin]), 0)
  assert.equal(world.seatInImage(row), false, 'its row left the image')
  assert.equal(world.seatOf(passing), null, 'one removed before its pages landed is not drawn')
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

test('a world disposed while its pages are waited for ends the wait, opens no session and fails nothing', async (t) => {
  const world = engineWorld(t)
  world.scene.add(tile(0))
  // The session is open first: the wait under test is the one for its pages.
  await awaited(world)
  const opened = world.runtime.explorer
  world.scene.add(tile(1, 0.3))
  let ended = false
  const pages = createDeferred<void>()
  const wait = awaited(world, ({ phase }) => void (phase === 'pages' && pages.resolve())).then(
    () => (ended = true),
  )
  await pages.promise
  assert.equal(ended, false, 'its pages are waited for as the world is disposed')
  world.runtime.dispose()
  await wait
  assert.ok(!(await world.runtime.drawable()), 'a world disposed draws no more')
  assert.deepEqual(world.said.failed, [])
  for (let turn = 0; turn < 5; turn++) await pause(0)
  assert.ok(world.runtime.explorer === opened, 'no session opened since')
})
