import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { createWorldCuts } from './cuts.ts'
import { memoryCutStore, withCutStore } from '../../geometry/runtime/cutStore.fixture.ts'
import { countingLink } from '../../../../sdk-core/src/world/object/sceneLink.fixture.ts'
import { served } from '../../geometry/streaming/served.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import '../../wasm/sdkWasm.fixture.ts'

// A cut encodes its pages in the SDK module (`runtimeCut.ts`), which the fixture instantiates from
// the bytes the repository ships.

// A line worn by a dashed material is read with its distance along the line; the same line
// worn solid is read without it, into a resource of its own.
test('a dashed line is read with its distance along the line, a solid one without', async () => {
  const cuts = createWorldCuts()
  const path = geometry.createBuffer({
    position: new BufferAttribute(new Float32Array([0, 0, 0, 4, 0, 0]), 3),
  })
  const dashed = await cuts.of(object.line(path, material.lineDashed({ dashSize: 0.3 })))
  const solid = await cuts.of(object.line(path, material.line()))
  assert.deepEqual(Array.from(dashed!.drawn.uvs!), [0, 0, 0, 0, 4, 0, 4, 0])
  assert.equal(solid!.drawn.uvs, null)
  assert.notEqual(dashed!.key, solid!.key)
  cuts.dispose()
})

// A blended surface draws from its pages what it drew from its floats, in the paint order of its
// source: an opaque wearer of the same geometry is cut in a resource of its own.
test('a blended wearer is cut apart from an opaque one of the same geometry', async () => {
  const cuts = createWorldCuts()
  const sphere = geometry.sphere(1, 16, 12)
  const opaque = await cuts.of(object.mesh(sphere, material.meshStandard()))
  const blended = await cuts.of(
    object.mesh(sphere, material.meshStandard({ transparent: true, opacity: 0.5 })),
  )
  assert.notEqual(opaque!.key, blended!.key)
  cuts.dispose()
})

// A static surface draws at once from pages of one level, then from the same triangles with their
// coarser levels: the refined resource takes the content and its wearers are told, so the world
// seats them on it; the first, worn by no one any more, is let go. Its rays keep the first's tree.
test('a static mesh draws first on one level, then on its coarser levels, its wearers read again', async () => {
  const cuts = createWorldCuts()
  const { link, heard } = countingLink()
  const reread: unknown[] = []
  cuts.reread = (each) => reread.push(each)
  const mesh = object.mesh(geometry.sphere(1, 32, 16), material.meshStandard())
  mesh._link = link
  const first = (await cuts.of(mesh))!
  assert.equal(first.runtime.primitive.structure!.groups.length, 0)
  await cuts.refined()
  assert.deepEqual(reread, [mesh], 'the contents read it again')
  assert.equal(cuts.asked, 1, 'refined once, asked as the mesh wears it')
  assert.deepEqual(heard, [], 'its scene link — its physics — hears no change: no triangle changed')
  const refined = (await cuts.of(mesh))!
  assert.notEqual(refined, first)
  // Filed under the same content, its pages under a key of their own: seated apart from the first.
  assert.equal(refined.content, first.key)
  assert.notEqual(refined.key, first.key)
  assert.equal(refined.runtime.primitive.rayTracing, first.runtime.primitive.rayTracing)
  assert.ok(refined.runtime.primitive.structure!.groups.length > 0)
  assert.ok(refined.users.has(mesh) && !first.users.size)
  // The first, let go with no session holding it, takes nothing with it: the refinement its last
  // mesh moved to keeps its pages served and its content's key.
  assert.ok(refined.runtime.urls.length)
  await assert.doesNotReject(served.read(refined.runtime.urls[0]), 'its pages still served')
  const twin = object.mesh(mesh.geometry, mesh.material)
  assert.equal(await cuts.of(twin), refined, 'a mesh of the same content wears it')
  assert.equal(cuts.counts.cuts, 1)
  cuts.dispose()
})

// A blended surface keeps its paint order, which a level would reorder: it is cut once.
test('a blended mesh is cut once, on one level', async () => {
  const cuts = createWorldCuts()
  const { link, heard } = countingLink()
  const mesh = object.mesh(
    geometry.sphere(1, 32, 16),
    material.meshStandard({ transparent: true, opacity: 0.5 }),
  )
  mesh._link = link
  const first = await cuts.of(mesh)
  await cuts.refined()
  assert.deepEqual(heard, [])
  assert.equal(await cuts.of(mesh), first)
  cuts.dispose()
})

test('a resource no mesh draws by its refinement’s turn, a session holding it, is refined once worn again', async () => {
  const cuts = createWorldCuts()
  const reread: unknown[] = []
  cuts.reread = (each) => reread.push(each)
  const mesh = object.mesh(geometry.sphere(1, 32, 16), material.meshStandard())
  const first = (await cuts.of(mesh))!
  cuts.hold(first, true)
  cuts.leave(mesh)
  await cuts.refined()
  assert.deepEqual(reread, [], 'no mesh to read again')
  assert.equal(await cuts.of(mesh), first, 'the one-level resource, still held')
  await cuts.refined()
  assert.deepEqual(reread, [mesh], 'refined once worn again')
  cuts.dispose()
})

// Three meshes pass their geometries round in one burst, each taking one already read: whatever the
// order of their reads, one takes a content whose last mesh leaves it while that read awaits it. The
// resource let go is worn by no one: that content is cut anew, every mesh drawn from pages served
// (#1286). Where the read wore what it awaited: pages gone, the opening that read them failed.
test('a read that awaited a resource its last mesh left meanwhile wears a resource cut anew, never the one let go', async () => {
  const cuts = createWorldCuts()
  const paint = material.meshStandard()
  const meshes = [1, 2, 3].map((size) => object.mesh(geometry.box(size, size, size), paint))
  for (const mesh of meshes) await cuts.of(mesh)
  await cuts.refined()
  const [a, b, c] = meshes
  ;[a.geometry, b.geometry, c.geometry] = [b.geometry, c.geometry, a.geometry]
  const worn = await Promise.all(meshes.map((mesh) => cuts.of(mesh)))
  for (const cut of worn) {
    assert.equal(cut!.released, undefined, 'a live resource')
    for (const url of cut!.runtime.urls) await assert.doesNotReject(served.read(url))
  }
  assert.equal(cuts.counts.cuts, 4, 'the content let go cut anew, once')
  cuts.dispose()
})

// A resource is let go once: by its last mesh, then again by the first it refined, which a session
// held, it would take from the table the key of a newer resource of its content — cut anew meanwhile
// —, and the next mesh of that content would cut it once more.
test('a refinement let go with its last mesh is not let go again with its first: the newer resource of its content keeps its key', async () => {
  const cuts = createWorldCuts()
  const paint = material.meshStandard()
  const shape = geometry.sphere(1, 32, 16)
  const mesh = object.mesh(shape, paint)
  const first = (await cuts.of(mesh))!
  cuts.hold(first, true) // a session reads it
  await cuts.refined()
  const refined = (await cuts.of(mesh))!
  cuts.leave(mesh)
  assert.equal(refined.released, true, 'let go with its last mesh')
  const again = (await cuts.of(object.mesh(shape, paint)))!
  assert.notEqual(again, refined, 'the content cut anew')
  await cuts.refined()
  cuts.hold(first, false) // the session closes
  const cut = cuts.counts.cuts
  await cuts.of(object.mesh(shape, paint))
  assert.equal(cuts.counts.cuts, cut, 'the next mesh of that content folds onto the newer one')
  cuts.dispose()
})

// A world opened again on triangles that did not change — a terrain reopened — reads the pages its
// last opening cut, its one level and its coarser levels, from the store that kept them.
test('an unchanged mesh opened again takes its pages from the store, not from a cut', () => {
  const store = memoryCutStore()
  return withCutStore(store, async () => {
    const opening = async () => {
      const cuts = createWorldCuts()
      const mesh = object.mesh(geometry.sphere(1, 32, 16), material.meshStandard())
      const first = await cuts.of(mesh)
      await cuts.refined()
      const refined = await cuts.of(mesh)
      cuts.dispose()
      return [first, refined].map((cut) => cut!.runtime.primitive.pages.map((page) => page.sha256))
    }
    const first = await opening()
    assert.equal(store.size, 2, 'its one level and its levels, each kept')
    assert.deepEqual(await opening(), first)
    assert.equal(store.gets, 2, 'both read back')
    assert.equal(store.size, 2)
  })
})

// A world disposed while a read of its table awaits, at whatever turn of that read, a session holding
// the resource or not: no page the world cut outlives it, its levels with it, and nothing is cut after
// it (#1286). Where the read cut anew the content the world let go, or wore what it awaited: a
// resource no world releases, its pages served for ever.
test('a read awaiting when its world is disposed cuts nothing and wears nothing: no page outlives it', async (t) => {
  const page = t.mock.method(served, 'page')
  const paint = material.meshStandard()
  for (const held of [false, true])
    for (let turns = 0; turns < 24; turns++) {
      const cuts = createWorldCuts()
      const shape = geometry.sphere(1, 16, 12)
      const first = (await cuts.of(object.mesh(shape, paint)))!
      cuts.hold(first, held)
      const late = cuts.of(object.mesh(shape, paint))
      for (let turn = 0; turn < turns; turn++) await Promise.resolve()
      cuts.dispose()
      await late
      await cuts.refined()
      cuts.hold(first, false) // the session closes
      assert.equal(cuts.counts.cuts, 1, 'nothing cut after the world')
    }
  for (const { result } of page.mock.calls) await assert.rejects(served.read(result!.url))
})

// The dynamic path alike: a declared dynamic mesh whose cut lands after its world is gone serves
// no page.
test('a dynamic cut landing after its world is disposed serves no page', async (t) => {
  const page = t.mock.method(served, 'page')
  const cuts = createWorldCuts()
  const sheet = geometry.plane(1, 1, 3, 3)
  sheet.usage = 'dynamic'
  const late = cuts.of(object.mesh(sheet, material.meshStandard()))
  cuts.dispose()
  // Compared, never inspected: a resource printed whole is no failure message.
  assert.ok((await late) === null, 'it wears nothing')
  assert.equal(page.mock.callCount(), 0, 'no page served')
})

// A read that fails — no digest on this origin — draws nothing, as a failed cut does: each mesh
// that shares it wears none, one that drew before leaving what it drew, and it is said once by name,
// whatever number of meshes share it; forgotten, the next read asks again (#1286).
test('a read that fails wears nothing, said once for the meshes that share it: a mesh rewritten so leaves what it drew', async (t) => {
  const notices = createWorldNotices()
  const say = t.mock.method(notices, 'say')
  const cuts = createWorldCuts(notices)
  const [shape, paint] = [geometry.sphere(1, 16, 12), material.meshStandard()]
  const drew = object.mesh(shape, paint)
  const first = (await cuts.of(drew))!
  const digest = t.mock.method(globalThis.crypto.subtle, 'digest', async () => {
    throw new Error('no digest on this origin')
  })
  shape._changed()
  const worn = await Promise.all([cuts.of(drew), cuts.of(object.mesh(shape, paint))])
  // Compared, never inspected: a resource printed whole is no failure message.
  assert.ok(
    worn.every((cut) => cut === null),
    'nothing to draw',
  )
  const reads = say.mock.calls.filter(
    ({ arguments: [kind, , context] }) =>
      kind === 'content-refused' && context?.what === 'the geometry of a mesh',
  )
  assert.equal(reads.length, 1, 'said once')
  assert.equal(first.users.size, 0, 'the mesh rewritten left what it drew')
  digest.mock.restore()
  assert.ok((await cuts.of(drew)) !== null, 'the read failed is forgotten: the next asks again')
  await cuts.refined()
  cuts.dispose()
})
