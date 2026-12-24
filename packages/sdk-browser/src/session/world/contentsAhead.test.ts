// A world's contents are the session's code (#1652): until it arrives the world holds who its scene
// draws and what changed; then the contents are made on that, read through the object the world was
// given, and miss nothing of what was told meanwhile.
import test, { type TestContext } from 'node:test'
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
import { until } from '../../geometry/streaming/eventually.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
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
  const notices = createWorldNotices()
  const { contents, code } = worldContents(scene, notices, undefined, {}, family)
  let asked = 0
  contents.watch.asked = () => void asked++
  contents.changed(scene)
  return { scene, contents, code, land, notices, asks: () => asked }
}

const box = (size: number) =>
  object.mesh(geometry.box(size, size, size), material.meshStandard()) as Mesh

test('a mesh added, written, moved or removed before the code arrives is drawn as it stands once it has', async () => {
  const [kept, gone] = [box(1), box(2)]
  const { scene, contents, code, land } = ahead([kept, gone])
  const said: number[][] = []
  code.cut((completed, total) => said.push([completed, total]))
  assert.deepEqual(said, [[0, 2]], 'both read for their cut before the code is there')
  const loading = code.load()
  assert.equal(contents.meshes.size, 2)
  assert.equal(contents.seats.size, 0)
  assert.equal(contents.handOver(), false, 'nothing waits on a frame')
  scene.remove(gone)
  contents.changed(scene)
  contents.stale(kept)
  assert.equal(code.owes, true, 'a mesh to read')
  kept.position.x = 3
  contents.moved(kept)
  assert.equal(contents.writeValues(kept), false, 'read again: no entry holds it')
  land()
  await loading
  assert.equal(code.arrived, true)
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

// Mutant: `held.ahead = noneAhead()` dropped from `takeAhead`, red with `dropAhead` out of `forget`
// (`contents.ts`): the world keeps each mesh it cut before its code arrived.
test('a mesh cut before the code arrived, removed since, is kept by the world no more', async () => {
  const { scene, contents, code, land } = ahead([])
  const removed = await (async () => {
    const mesh = box(1)
    scene.add(mesh)
    contents.changed(scene)
    code.cut()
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

/** The digests of the page held (`crypto.subtle.digest`), each let through by the test: the read of
 *  a mesh's content waits for its own. */
function heldDigests(t: TestContext) {
  const real = crypto.subtle.digest.bind(crypto.subtle)
  const held: (() => void)[] = []
  t.mock.method(crypto.subtle, 'digest', async (name: string, data: BufferSource) => {
    await new Promise<void>((through) => held.push(through))
    return real(name, data)
  })
  return held
}

/** The width of the resource `mesh` wears: which of its geometries it was cut from. */
const widthOf = (drawn: { positions: ArrayLike<number> }) => {
  let most = 0
  for (let at = 0; at < drawn.positions.length; at += 3)
    most = Math.max(most, drawn.positions[at] * 2)
  return most
}

// One cut under way for a mesh at most (`cutAhead`). Mutant: a mesh written while its cut is under
// way cut again at once, red: 31 reads, the oldest worn last.
test('a mesh written thirty times while it is cut is cut once more, and draws its last geometry', async (t) => {
  const held = heldDigests(t)
  const mesh = box(1)
  const { contents, code, land } = ahead([mesh])
  code.cut()
  await until(() => held.length === 1)
  for (let write = 0; write < 30; write++) {
    mesh.geometry = geometry.box(2 + write, 1, 1)
    contents.stale(mesh)
    code.cut()
  }
  await turns(20)
  assert.equal(held.length, 1, 'no second cut while the first is under way')
  held.shift()!()
  await until(() => held.length === 1)
  held.shift()!()
  t.mock.restoreAll()
  land()
  await contents.resolve()
  contents.seat()
  assert.equal(contents.cuts.counts.cuts, 2)
  assert.equal(widthOf(contents.seats.get(mesh)!.batch.cut.drawn), 31)
  contents.cuts.dispose()
})

// Mutant: `endAhead` out of the world's end, red: the mesh is read again.
test('a mesh written while it is cut is cut no more once its world is gone', async (t) => {
  const held = heldDigests(t)
  const mesh = box(1)
  const { contents, code } = ahead([mesh])
  const cut = t.mock.method(contents.cuts, 'of')
  code.cut()
  await until(() => held.length === 1)
  mesh.geometry = geometry.box(2, 1, 1)
  contents.stale(mesh)
  contents.dispose()
  let landed = false
  void cut.mock.calls[0].result!.then(() => (landed = true))
  await until(() => (held.splice(0).forEach((through) => through()), landed))
  await turns(20)
  assert.equal(cut.mock.callCount(), 1)
})

// The code arrives while the first cut of a mesh written since is still under way: the resolve waits
// for it. Mutant: `takeAhead` answering `cuts.of(mesh)` alone, red: the old
// geometry worn last, the resource the session opens on released.
test('a cut still under way as the code arrives never lands after the one that follows it', async (t) => {
  const held = heldDigests(t)
  const mesh = box(1)
  const { contents, code, land } = ahead([mesh])
  const { cuts } = contents,
    of = cuts.of.bind(cuts),
    asked: Promise<unknown>[] = []
  t.mock.method(cuts, 'of', (cutMesh: typeof mesh) => {
    const cut = of(cutMesh)
    asked.push(cut)
    return cut
  })
  code.cut()
  await until(() => held.length === 1)
  mesh.geometry = geometry.box(5, 1, 1)
  contents.stale(mesh)
  land()
  const resolved = contents.resolve()
  await turns(20)
  // Whatever read the resolve began beside the first ends before it.
  const [first, ...beside] = held.splice(0)
  t.mock.restoreAll()
  for (const through of beside) through()
  await Promise.all(asked.slice(1))
  first()
  await resolved
  await Promise.all(asked)
  contents.seat()
  const { cut } = contents.seats.get(mesh)!.batch
  assert.equal(widthOf(cut.drawn), 5)
  assert.ok(!cut.released, 'the resource it draws is held, its pages readable')
  contents.cuts.dispose()
})

// Mutant: `takeAhead` asking again a cut that landed on nothing, red: said twice.
test('a mesh whose read is refused before the code arrives is said once', async (t) => {
  t.mock.method(crypto.subtle, 'digest', async () => {
    throw new Error('no digest here')
  })
  const { contents, code, land, notices } = ahead([box(1)])
  const refusals: string[] = []
  const say = notices.say
  notices.say = (kind, message, context) => {
    if (kind === 'content-refused') refusals.push(message)
    return say(kind, message, context)
  }
  code.cut()
  await until(() => refusals.length > 0)
  land()
  await contents.resolve()
  assert.equal(refusals.length, 1)
  contents.dispose()
})

// Mutant: `tellAhead` out of `landedAhead`, red: the count stays at none of three.
test('each mesh cut before the code arrives is counted as it lands', async () => {
  const { contents, code } = ahead([box(1), box(2), box(3)])
  const said: number[][] = []
  code.cut((completed, total) => said.push([completed, total]))
  await until(() => said.at(-1)![0] === 3)
  assert.deepEqual(said, [
    [0, 3],
    [1, 3],
    [2, 3],
    [3, 3],
  ])
  contents.dispose()
})

// A headless world's code never arrives. Mutant: the moved nodes kept till it does, red.
test('an object moved then removed is kept by no world whose code never arrives', async () => {
  const { scene, contents } = ahead([])
  const removed = (() => {
    const node = object.group()
    scene.add(node)
    contents.changed(scene)
    contents.handOver()
    contents.moved(node)
    scene.remove(node)
    contents.changed(scene)
    contents.handOver()
    return new WeakRef(node)
  })()
  await collectUntil(() => !removed.deref())
  assert.equal(removed.deref(), undefined)
  contents.dispose()
})
