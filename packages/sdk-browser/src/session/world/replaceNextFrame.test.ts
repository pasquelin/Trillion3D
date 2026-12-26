// A drawn mesh its page replaces in one frame — removed, and its rebuilt copy added before the
// frame, as an editor rebuilds an object — is in every image, never beside its copy: the change
// list that took it away and brought the copy is applied together (`leaving.ts`), the mesh drawn
// until its copy draws, then let go in the write that draws the copy, as the GPU scene applies the
// removals and the adds of one change set before the frame that draws them. The
// copy draws from the image of the next frame (`joinNextFrame.test.ts`). Frames are led as a page
// leads them, each read for the meshes it draws (`World.draws`): led faster than the copy's
// resource is cut and joins — a task between two, as a loaded page's frames come while that work
// runs —, then once it is done (`runtime.settled`). The engine's own session over the mock device
// (`engineWorld`).
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as pause } from 'node:timers/promises'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { engineWorld } from './engineWorld.fixture.ts'
import { running, type World } from './restyle.fixture.ts'
import { askedOn, drawnIn, handedOn, imagesOf, meshSeen, pageFrames } from './replaced.fixture.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import type { PlacementRows } from '../../placement/rows/rows.ts'
import { stepUntil, turns } from '../../../../../tests/kit/turns.ts'

/** `world` drawing a mesh of `shape`. */
async function drawing(world: World, shape: Geometry) {
  const mesh = object.mesh(shape, material.meshStandard())
  world.scene.add(mesh)
  await running(world, () => world.draws(mesh))
  return mesh
}

/** `mesh` replaced in `world` by a mesh of `shape`, in one frame. */
function replaced(world: World, mesh: Mesh, shape: Geometry) {
  const copy = object.mesh(shape, material.meshStandard())
  world.scene.remove(mesh)
  world.scene.add(copy)
  return copy
}

/** The meshes of `meshes` `world` draws in a frame led as a page leads it (`drawnIn`). */
const meshesIn = (world: World, meshes: readonly Mesh[]) => drawnIn(world, meshes, meshSeen(world))

/** Frames led a task apart, each read for the meshes of `meshes` it draws (`pageFrames`). */
const framesOf = (
  world: World,
  meshes: () => readonly Mesh[],
  leading?: Parameters<typeof pageFrames>[3],
) => pageFrames(world, meshes, meshSeen(world), leading)

/** Shapes a mesh is replaced by: its own content again, other content, a dynamic sheet. */
const COPIES: [string, () => Geometry][] = [
  ['the same content', () => geometry.box(1, 1, 1)],
  ['other content', () => geometry.sphere(1, 16, 8)],
  ['a dynamic sheet', () => Object.assign(geometry.plane(4, 4, 20, 20), { usage: 'dynamic' })],
]

test('a mesh replaced by its copy in one frame is in every image a loaded page draws, its copy once it draws, never both', async (t) => {
  for (const [what, shape] of COPIES) {
    const world = engineWorld(t)
    const mesh = await drawing(world, geometry.box(1, 1, 1))
    const copy = replaced(world, mesh, shape())
    const led = await framesOf(world, () => [mesh, copy])
    handedOn(led, mesh, copy, what)
    askedOn(led, copy, what)
    await world.runtime.settled()
    assert.deepEqual(meshesIn(world, [mesh, copy]), [copy], `${what}: the copy drawn once settled`)
    assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
  }
})

test('a mesh moved in the frame it is replaced is drawn as it stood until its copy draws', async (t) => {
  const world = engineWorld(t)
  const mesh = await drawing(world, geometry.box(1, 1, 1))
  mesh.position.x += 0.01
  const copy = replaced(world, mesh, geometry.sphere(1, 16, 8))
  handedOn(await framesOf(world, () => [mesh, copy]), mesh, copy, 'moved')
})

/** The pages of every source but `kept`'s answered missing while `missing` says so — a large
 *  mesh's seen from afar, a copy's landing late —: each draws all the same. */
function missingPages(world: World, kept: Mesh, missing: () => boolean = () => true) {
  const explorer = world.runtime.explorer!,
    resident = explorer.sourceResident!.bind(explorer),
    rows = world.seatOf(kept)!.batch.rows
  explorer.sourceResident = (at, row) => (at === rows || !missing()) && resident(at, row)
}

/** A mesh drawn, given another material, then replaced by `copy` as the pages of that material land;
 *  those of `copy` land at `land.copied`. `rows`, those it was drawn from before. */
async function replacedDressed(t: TestContext) {
  const world = engineWorld(t),
    mesh = await drawing(world, geometry.box(1, 1, 1)),
    copy = object.mesh(geometry.sphere(1, 16, 8), material.meshStandard())
  const explorer = world.runtime.explorer!,
    resident = explorer.sourceResident!.bind(explorer),
    asked = explorer.sourceAsked!.bind(explorer),
    rows = world.seatOf(mesh)!.batch.rows,
    land = { dressed: false, copied: false }
  const missing = (at: PlacementRows) =>
    at !== rows && !(at === world.seatOf(copy)?.batch.rows ? land.copied : land.dressed)
  explorer.sourceResident = (at, row) => !missing(at) && resident(at, row)
  explorer.sourceAsked = (at, row) => (missing(at) ? 'waiting' : asked(at, row))
  mesh.material = material.meshStandard({ color: 0xff0000 })
  await framesOf(world, () => [mesh])
  assert.equal(world.seatOf(mesh)!.batch.rows, rows, 'its new material not drawn yet')
  world.scene.remove(mesh)
  world.scene.add(copy)
  land.dressed = true
  return { world, mesh, copy, rows, land }
}

// Mutant: `keeps` out of `handOver` (`seats.ts`), red: neither mesh from the image its new
// material lands in.
test('a mesh given another material, then replaced before that material draws, stays drawn as it stood until its copy draws (#1833)', async (t) => {
  const { world, mesh, copy, land } = await replacedDressed(t)
  const led = await framesOf(world, () => [mesh, copy])
  land.copied = true
  appendAll(led, await framesOf(world, () => [mesh, copy]))
  handedOn(led, mesh, copy, 'dressed')
  assert.equal(world.seatOf(mesh), null, 'its rows let go, those it moved to too')
})

test('a mesh given another material, replaced, then back before its copy draws wears that material (#1833)', async (t) => {
  const { world, mesh, copy, rows } = await replacedDressed(t)
  await framesOf(world, () => [mesh, copy], { frames: 2 })
  assert.equal(world.seatOf(mesh)!.batch.rows, rows, 'kept as it stood')
  world.scene.remove(copy)
  world.scene.add(mesh)
  const led = await framesOf(world, () => [mesh])
  assert.ok(
    imagesOf(led).every((drawn) => drawn[0] === mesh),
    'in every image',
  )
  assert.notEqual(world.seatOf(mesh)!.batch.rows, rows, 'in its new material')
})

test('a drawn mesh moved to another parent in the frame that takes another away is in every image, no copy held', async (t) => {
  const world = engineWorld(t)
  const group = object.group()
  world.scene.add(group)
  const moved = await drawing(world, geometry.box(1, 1, 1)),
    gone = await drawing(world, geometry.sphere(1, 16, 8))
  missingPages(world, gone)
  group.add(moved)
  world.scene.remove(gone)
  const led = await framesOf(world, () => [moved])
  assert.ok(
    led.every(({ drawn, live }) => !drawn || live!.includes(moved)),
    'in every image',
  )
})

test('a mesh added and taken away before a frame draws in no image, its row let go', async (t) => {
  const world = engineWorld(t)
  const mesh = await drawing(world, geometry.box(1, 1, 1))
  // A copy of what it draws: read and seated on a row the session holds between two frames, then
  // taken away before the next.
  const flash = object.mesh(geometry.box(1, 1, 1), material.meshStandard())
  world.scene.add(flash)
  await stepUntil(() => world.seatOf(flash), 400, pause, 5)
  assert.ok(world.seatOf(flash), 'seated')
  world.scene.remove(flash)
  const led = await framesOf(world, () => [mesh, flash])
  assert.ok(led.every(({ drawn, live }) => !drawn || (live!.length === 1 && live![0] === mesh)))
  assert.ok(
    led.every(({ live }) => !live?.includes(flash)),
    'never drawn',
  )
  assert.equal(world.seatOf(flash), null, 'its row let go')
})

/** Frames led one at a time until `copy` is seated and held hidden, its row taken and not live:
 *  whether it was, 60 frames at most. */
async function heldHidden(world: World, copy: Mesh) {
  for (let frame = 0; frame < 60; frame++) {
    await pageFrames(world, () => [copy], meshSeen(world), { frames: 1 })
    const seat = world.seatOf(copy)
    if (seat && seat.row >= 0 && seat.batch.rows?.live[seat.row] === 0) return true
  }
  return false
}

test('a copy held hidden, destroyed before its pages land, throws nothing: what it replaced leaves with it', async (t) => {
  const world = engineWorld(t)
  const mesh = await drawing(world, geometry.box(1, 1, 1))
  let landed = false
  missingPages(world, mesh, () => !landed)
  const copy = replaced(world, mesh, geometry.sphere(1, 16, 8))
  assert.ok(await heldHidden(world, copy), 'seated, held hidden')
  copy.destroy()
  landed = true
  assert.doesNotThrow(() => world.runtime.render())
  await framesOf(world, () => [mesh])
  assert.deepEqual(world.said.failed, [], 'no error')
})

test('a copy held hidden, replaced in its turn, draws in no image: what it replaced does, till the last copy draws', async (t) => {
  const world = engineWorld(t)
  const mesh = await drawing(world, geometry.box(1, 1, 1))
  let landed = false
  missingPages(world, mesh, () => !landed)
  const first = replaced(world, mesh, geometry.sphere(1, 16, 8))
  assert.ok(await heldHidden(world, first), 'seated, held hidden')
  const second = replaced(world, first, geometry.box(1, 2, 1))
  const led = await framesOf(world, () => [mesh, first, second])
  assert.ok(world.seatOf(first) === null, 'the first copy let go as its change set is applied')
  assert.ok(
    led.every(({ live }) => !live?.includes(first)),
    'the first copy in no image',
  )
  // Its pages missing still, the last copy is swapped in coarse once warmed.
  handedOn(led, mesh, second, 'the last copy')
  landed = true
  const after = imagesOf(await framesOf(world, () => [mesh, second]))
  assert.deepEqual(after.at(-1), [second], 'the last copy drawn whole once its pages land')
})

test('a mesh brought in the frame that takes another away draws, coarse where its pages miss, `WARMUP_FRAMES` frames after it joined at most: what was taken away leaves in that write', async (t) => {
  for (const land of [true, false]) {
    const what = land ? 'its pages landing' : 'its pages never landing'
    const world = engineWorld(t)
    const gone = await drawing(world, geometry.box(1, 1, 1))
    missingPages(world, gone, () => !land)
    const explorer = world.runtime.explorer!,
      resident = explorer.sourceResident!.bind(explorer),
      render = world.runtime.render.bind(world.runtime)
    // The frame whose prologue first asked for its pages: joined, its warm-up begun.
    let frame = 0,
      joined = -1
    world.runtime.render = (...asked) => (frame++, render(...asked))
    const brought = object.mesh(geometry.sphere(1, 16, 8), material.meshStandard())
    brought.position.x = 3
    explorer.sourceResident = (rows, row) => {
      if (joined < 0 && rows === world.seatOf(brought)?.batch.rows) joined = frame
      return resident(rows, row)
    }
    world.scene.remove(gone)
    world.scene.add(brought)
    const led = await framesOf(world, () => [gone, brought])
    handedOn(led, gone, brought, what)
    const drawnAt = led.findIndex(({ live }) => live?.[0] === brought) + 1
    assert.equal(drawnAt - joined, land ? 0 : 5, `${what}: frames it was warmed`)
    assert.equal(meshSeen(world)(brought), land || 'part', `${what}: drawn whole, or coarse`)
  }
})

test('a session opened while a removal waits for its frame draws the mesh taken away in no image', async (t) => {
  const world = engineWorld(t)
  const mesh = await drawing(world, geometry.box(1, 1, 1))
  const copy = replaced(world, mesh, geometry.sphere(1, 16, 8))
  // Taken, its change set waiting for the next prologue: the opening comes first.
  await turns(1)
  world.runtime.renew('option')
  assert.ok(await world.runtime.opened(), 'a session opened')
  assert.ok(world.seatOf(mesh) === null, 'its row let go as the session opened')
  const led = await framesOf(world, () => [mesh, copy])
  assert.ok(
    led.every(({ live }) => !live?.includes(mesh)),
    'in no image of the next session',
  )
})

test('a mesh rebuilt every frame is in every image, the last copy drawn once the rebuilds stop; one undone is drawn throughout; one replaced by nothing to draw leaves', async (t) => {
  const world = engineWorld(t)
  const first = await drawing(world, geometry.box(1, 1, 1))
  let shown = first
  const meshes: Mesh[] = [first]
  for (let frame = 1; frame <= 8; frame++) {
    shown = replaced(world, shown, geometry.box(1, 1 + frame / 8, 1))
    meshes.push(shown)
    const drawn = meshesIn(world, meshes)
    if (drawn) assert.equal(drawn.length, 1, `frame ${frame} draws one of them`)
    await turns(1)
  }
  const settled = imagesOf(await framesOf(world, () => meshes))
  settled.forEach((drawn) => assert.equal(drawn.length, 1, 'one of them in each image'))
  assert.deepEqual(settled.at(-1), [shown], 'the last copy drawn')
  // Replaced, then undone before its copy drew: the mesh never leaves an image.
  const copy = replaced(world, shown, geometry.sphere(1, 12, 6))
  await turns(1)
  world.scene.remove(copy)
  world.scene.add(shown)
  const undone = imagesOf(await framesOf(world, () => [shown, copy]))
  assert.ok(
    undone.every((drawn) => drawn.length === 1 && drawn[0] === shown),
    'the mesh in every image',
  )
  // Replaced by a mesh with nothing to draw: let go once that one is read.
  const empty = replaced(world, shown, new Geometry())
  await world.runtime.settled()
  assert.deepEqual(meshesIn(world, [shown, empty]), [], 'nothing left to draw')
})

test('a mesh brought back while it leaves is in every image, whatever else the frame that brings it back takes away and brings', async (t) => {
  const world = engineWorld(t)
  const back = await drawing(world, geometry.box(1, 1, 1)),
    gone = await drawing(world, geometry.sphere(1, 16, 8))
  // What the frames bring misses its pages: it waits its warm-up out.
  missingPages(world, back)
  const first = replaced(world, back, geometry.box(1, 2, 1))
  await pageFrames(world, () => [back], meshSeen(world), { frames: 1 })
  world.scene.remove(gone)
  world.scene.add(back, object.mesh(geometry.box(2, 1, 1), material.meshStandard()))
  const led = await framesOf(world, () => [back, first])
  assert.ok(
    led.every(({ drawn, live }) => !drawn || live!.includes(back)),
    'the mesh in every image',
  )
})
