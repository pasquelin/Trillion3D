// A world's contents are the session's code (#1652): until it arrives the world holds who its scene
// draws and what changed; then the contents are made on that, read through the object the world was
// given, and miss nothing of what was told meanwhile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import { worldContents } from './contentsAhead.ts'
import { contentsOn } from './contents.ts'
import { loadedModel, meshLinks } from './models/models.fixture.ts'
import { placeModel, placementIndex } from './models/loadedModel.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

type Family = NonNullable<Parameters<typeof worldContents>[4]>

/** The family of the contents' code, landing once `land` is called. */
function lateFamily() {
  const told: (() => void)[] = []
  let landed = () => {}
  const landing = new Promise<void>((resolve) => (landed = resolve))
  const family: Family = {
    arrived: false,
    load: () => landing.then(() => ({ contentsOn })),
    waitArrival: (holder, tell) => void told.push(() => tell(holder, { contentsOn })),
  }
  const land = () => {
    family.arrived = true
    for (const tell of told) tell()
    landed()
  }
  return { family, land }
}

/** A scene of `nodes` and its contents, their code on its way. */
function ahead(nodes: Parameters<ReturnType<typeof object.group>['add']>) {
  const scene = object.group()
  for (const node of nodes) scene.add(node)
  const { family, land } = lateFamily()
  const { contents, code } = worldContents(scene, createWorldNotices(), undefined, {}, family)
  let asked = 0
  contents.watch.asked = () => void asked++
  contents.changed(scene)
  return { scene, contents, code, land, asks: () => asked }
}

const box = (size: number) =>
  object.mesh(geometry.box(size, size, size), material.meshStandard()) as Mesh

test('a mesh added, written, moved or removed before the code arrives is drawn as it stands once it has', async () => {
  const [kept, gone] = [box(1), box(2)]
  const { scene, contents, code, land } = ahead([kept, gone])
  assert.equal(code.cut(), 2, 'both read for their cut before the code is there')
  const loading = code.load()
  assert.equal(contents.meshes.size, 2)
  assert.equal(contents.seats.size, 0)
  assert.equal(contents.handOver(), false, 'nothing waits on a frame')
  scene.remove(gone)
  contents.changed(scene)
  contents.stale(kept)
  assert.equal(code.cut(), 1, 'the mesh that left is read no more')
  kept.position.x = 3
  contents.moved(kept)
  assert.equal(contents.writeValues(kept), false, 'read again: no entry holds it')
  land()
  await loading
  assert.equal(code.arrived, true)
  assert.equal(contents.poses.pending, true, 'the move is owed')
  await contents.resolve()
  assert.equal(
    contents.cuts.counts.cuts,
    2,
    'each content cut once: the resolve found them under way',
  )
  contents.seat()
  assert.deepEqual([...contents.seats.keys()], [kept])
  const [batch] = contents.plan().batches
  const { row } = contents.seats.get(kept)!
  assert.equal(batch.rows!.matrices[row * 16 + 12], 3, 'its row written where it stands')
  contents.cuts.dispose()
})

for (const arrives of [true, false])
  test(`a model destroyed before the code arrives gives its rank back, the code ${arrives ? 'arrived' : 'absent'} at the world's end`, async () => {
    const first = loadedModel(meshLinks(1)).loaded,
      second = placeModel(first)
    const { contents, code, land, asks } = ahead([first, second])
    const loading = code.load()
    code.cut()
    contents.handOver()
    assert.equal(contents.loaded.size, 2)
    second.destroy()
    assert.equal(contents.loaded.has(second), false)
    assert.ok(asks() > 0, 'the reconcile that forgets it asked')
    if (arrives) {
      land()
      await loading
      assert.equal(contents.plan().models.length, 1)
    }
    contents.dispose()
    assert.equal(placementIndex(placeModel(first)), 1, 'its rank given back')
  })

test('a world disposed before the code arrives makes no contents', async () => {
  const { contents, code, land } = ahead([box(1)])
  const loading = code.load()
  contents.dispose()
  land()
  await loading
  assert.equal(contents.resolve, undefined)
})

// Mutant: `held.cutting.clear()` dropped from `arrive` (`contentsAhead.ts`), red: the world keeps
// each mesh it cut before its code arrived.
test('a mesh cut before the code arrived, removed since, is kept by the world no more', async () => {
  const { scene, contents, code, land } = ahead([])
  const removed = await (async () => {
    const mesh = box(1)
    scene.add(mesh)
    contents.changed(scene)
    assert.equal(code.cut(), 1, 'cut before the code is there')
    land()
    await contents.resolve()
    contents.seat()
    assert.equal(contents.seats.size, 1)
    scene.remove(mesh)
    contents.changed(scene)
    await contents.resolve()
    contents.handOver()
    return new WeakRef(mesh)
  })()
  assert.equal(contents.seats.size, 0)
  await collectUntil(() => !removed.deref())
  assert.equal(removed.deref(), undefined, 'let go with the scene')
  contents.dispose()
})
