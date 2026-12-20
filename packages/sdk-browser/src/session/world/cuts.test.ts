import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { readingHolds } from './readingHolds.ts'
import { createWorldCuts, newCutsState, standInFor, widenCutOrder, type Cut } from './cuts.ts'
import { flatFaces, flatFacesOf } from '../../placement/coplanar/flatFaces.ts'
import { readPoints } from '../../../../sdk-core/src/world/geometry/bounds.ts'
import { everyTriangle } from '../../../../sdk-core/src/world/geometry/corners.ts'
import { cutRank } from '../../geometry/work/host.ts'
import { LOAD_PRIORITY, loadRank } from '../../geometry/streaming/viewBand.ts'
import { memoryCutStore, withCutStore } from '../../geometry/runtime/cutStore.fixture.ts'
import type { CutStore } from '../../geometry/runtime/cutStore.ts'
import { countingLink } from '../../../../sdk-core/src/world/object/sceneLink.fixture.ts'
import { served } from '../../geometry/streaming/served.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'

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

/** A store in memory that counts the cuts asked of it, a read each (`keptOrMade`). */
function countingStore() {
  const store = memoryCutStore()
  let asked = 0
  const counting: CutStore = {
    get: (key) => (key.includes('/cut/') && asked++, store.get(key)),
    put: (key, kept) => store.put(key, kept),
  }
  return { store: counting, asked: () => asked }
}

// A static surface is cut once, with its coarser levels, as a compiled scene's pages are: coarse
// roots, finer pages streamed under the budget, its tree for the rays and the triangles its roots
// draw (what a run-time assembly climbs from) made with them (#1606). Where it was cut first on one
// level — every cluster a root at full detail, drawn so for every placement — then again with its
// levels and swapped in, a world of dense meshes made by code filled the root region no budget
// pays for and joined each content twice. Mutant: the flat first cut and its refinement back
// (`refine`) — two cuts asked, the first resource without levels, tree or roots.
test('a static mesh is cut once, with its levels, its tree and its roots: no second cut', () => {
  const { store, asked } = countingStore()
  return withCutStore(store, async () => {
    const cuts = createWorldCuts()
    const mesh = object.mesh(geometry.sphere(1, 32, 16), material.meshStandard())
    const cut = (await cuts.of(mesh))!
    const { primitive, roots } = cut.runtime
    assert.ok(primitive.structure!.groups.length > 0, 'cut with its coarser levels')
    assert.ok(primitive.pages.some((page) => (page.level ?? 0) > 0))
    assert.ok(primitive.rayTracing, 'its tree for the rays')
    assert.ok(roots, 'the triangles its roots draw')
    await turns(40)
    assert.equal(asked(), 1, 'one cut asked, never a second')
    assert.equal(await cuts.of(mesh), cut, 'worn again: the same resource')
    const twin = object.mesh(mesh.geometry, mesh.material)
    assert.equal(await cuts.of(twin), cut, 'a mesh of the same content wears it')
    assert.equal(cuts.counts.cuts, 1)
    cuts.dispose()
  })
})

// A cube is one cluster: its cut with levels builds no coarser one and is its one page, a root, as
// the flat cut's was — and takes its roots at once, where it took them from a second cut.
test('a cube is cut once: one page, its roots with it', () => {
  const { store, asked } = countingStore()
  return withCutStore(store, async () => {
    const cuts = createWorldCuts()
    const cut = (await cuts.of(object.mesh(geometry.box(), material.meshStandard())))!
    assert.equal(cut.runtime.primitive.pages.length, 1)
    assert.equal(cut.runtime.primitive.structure!.groups.length, 0)
    assert.ok(cut.runtime.roots, 'its roots with its one cut')
    await turns(40)
    assert.equal(asked(), 1, 'one cut asked')
    cuts.dispose()
  })
})

// A blended surface keeps its paint order, which a level would reorder: it is cut once, flat.
test('a blended mesh is cut once, on one level', () => {
  const { store, asked } = countingStore()
  return withCutStore(store, async () => {
    const cuts = createWorldCuts()
    const { link, heard } = countingLink()
    const mesh = object.mesh(
      geometry.sphere(1, 32, 16),
      material.meshStandard({ transparent: true, opacity: 0.5 }),
    )
    mesh._link = link
    const first = (await cuts.of(mesh))!
    assert.equal(first.runtime.primitive.structure!.groups.length, 0, 'no coarser level')
    await turns(40)
    assert.equal(asked(), 1, 'one cut asked')
    assert.deepEqual(heard, [])
    assert.equal(await cuts.of(mesh), first)
    cuts.dispose()
  })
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

// A world opened again on triangles that did not change — a terrain reopened — reads the pages its
// last opening cut, with its coarser levels, from the store that kept them.
test('an unchanged mesh opened again takes its pages from the store, not from a cut', () => {
  const store = memoryCutStore()
  return withCutStore(store, async () => {
    const opening = async () => {
      const cuts = createWorldCuts()
      const mesh = object.mesh(geometry.sphere(1, 32, 16), material.meshStandard())
      const cut = await cuts.of(mesh)
      cuts.dispose()
      return cut!.runtime.primitive.pages.map((page) => page.sha256)
    }
    const first = await opening()
    assert.equal(store.size, 1, 'its one cut, kept')
    assert.deepEqual(await opening(), first)
    assert.equal(store.gets, 1, 'read back')
    assert.equal(store.size, 1)
  })
})

// A world disposed while a read of its table awaits, at whatever turn of that read, a session holding
// the resource or not: no page the world cut outlives it, and nothing is cut after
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
  cuts.dispose()
})

// A read runs at its turn of the main thread (`resourceFor`, `reads`): it reads the geometry as it
// stands then. Mutant: the read filed under the version of the moment it was asked, and a mesh asking
// before its turn at a newer version not sharing it — a second read of the same triangles, then a
// third ask finding the first filed under a version past.
test('a geometry changed before its read’s turn is read once, filed under the version it read', async (t) => {
  const digest = crypto.subtle.digest.bind(crypto.subtle)
  let reads = 0
  // A content's digest is of its packed buffer; a page's, of a view on its cut's (`runtimeCut.ts`).
  t.mock.method(crypto.subtle, 'digest', (algorithm: AlgorithmIdentifier, bytes: BufferSource) => {
    if (!ArrayBuffer.isView(bytes)) reads++
    return digest(algorithm, bytes)
  })
  const cuts = createWorldCuts()
  const shape = geometry.sphere(1, 12, 8),
    mesh = object.mesh(shape, material.meshStandard())
  const first = cuts.of(mesh)
  shape._changed() // rewritten before the read's turn
  const second = cuts.of(object.mesh(shape, material.meshStandard()))
  const [a, b] = await Promise.all([first, second])
  assert.ok(a && a === b, 'one resource')
  assert.equal(reads, 1, 'one read for both')
  await cuts.of(object.mesh(shape, material.meshStandard()))
  assert.equal(reads, 1, 'filed under the version it read: nothing read again')
  cuts.dispose()
})

// A cut carried no place in the world: the workers took them in the order asked, a mesh behind the camera before the one ahead
// (#1677). Mutant, red: the min or the max not widened.
test('a cut is ranked by the box of every mesh that asked it, read as the view stands', () => {
  const shape = geometry.createBuffer({
    position: new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
  })
  const ahead = object.mesh(shape, material.meshStandard())
  ahead.position.set(0, 0, -10)
  ahead.updateMatrixWorld()
  const behind = object.mesh(shape, material.meshStandard())
  behind.position.set(0, 0, 10)
  behind.updateMatrixWorld()
  const pose = { eye: [0.5, 0.5, 0], axis: [0, 0, -1] }
  const order = widenCutOrder({ view: () => pose }, behind)
  assert.deepEqual(Array.from(order.box!), [0, 0, 10, 1, 1, 10])
  const rank = cutRank(order)
  assert.equal(rank(0), loadRank(2), 'behind the view alone')
  widenCutOrder(order, ahead)
  assert.deepEqual(Array.from(order.box!), [0, 0, -10, 1, 1, 10])
  assert.equal(rank(0), loadRank(0), 'a mesh ahead joined it: ahead')
})

// A mesh's load priority never reached the workers' queue: a critical one waited behind every band
// (#1677). Mutant, red: `order.priority` left unwritten.
test('a cut is ranked by the highest load priority of the meshes that asked it', () => {
  const shape = geometry.createBuffer({
    position: new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
  })
  const plain = object.mesh(shape, material.meshStandard())
  plain.position.set(0, 0, 10)
  plain.updateMatrixWorld()
  const order = widenCutOrder({ view: () => ({ eye: [0.5, 0.5, 0], axis: [0, 0, -1] }) }, plain)
  assert.equal(order.priority, LOAD_PRIORITY.normal)
  const player = object.mesh(shape, material.meshStandard())
  ;(player as { loadPriority: unknown }).loadPriority = 'critical'
  player.position.set(0, 0, 10)
  player.updateMatrixWorld()
  widenCutOrder(order, player)
  assert.equal(cutRank(order)(0), loadRank(2, LOAD_PRIORITY.critical), 'behind, yet first')
})

// A large static surface showed nothing for the seconds of its cut: one tree, 6.2 s (#1677). Its
// stand-in, cut at once, is worn first, its error said scaled as the mesh is placed; once its own
// cut lands, the mesh is read again and wears it, the stand-in let go. Mutants, each red: the
// stand-in never asked (the first wear is the cut); the listeners not told (the mesh never wears
// its cut); `standIn` unscaled. The stand-in comes with the flat faces of its own coarse triangles,
// held so that the detector never makes them here (#1677). Mutant: none held with it.
test('a large static surface wears its stand-in first, then its own cut once it lands', async () => {
  const cuts = createWorldCuts()
  const plane = geometry.plane(10, 10, 182, 182)
  const mesh = object.mesh(plane, material.meshStandard())
  mesh.scale.set(2, 2, 2)
  mesh.updateMatrixWorld(true)
  let told = 0
  const read = new Promise<void>((resolve) =>
    plane._listeners.subscribe(() => {
      told++
      resolve()
    }),
  )
  const first = (await cuts.of(mesh))!
  assert.ok(first.standIn! > 0, 'the stand-in is worn first')
  const said: (number | undefined)[] = []
  readingHolds(new Set([mesh]), (_box, error) => (said.push(error), true), cuts.standIn)
  assert.ok(Math.abs(said[0]! - first.standIn! * 2) < 1e-9, 'scaled as placed')
  assert.equal(first.runtime.flatFaces?.count, 1, 'the stand-in brings its plane')
  assert.equal(flatFacesOf(first.geometry), first.runtime.flatFaces, 'held: never made here')
  await read
  assert.equal(told, 1)
  const own = (await cuts.of(mesh))!
  assert.equal(own.standIn, undefined, 'its own cut once it landed')
  assert.equal(cuts.standIn(mesh), undefined)
  assert.ok(own.runtime.flatFaces!.count > 0, 'its own cut brings its flat faces')
  assert.equal(flatFacesOf(own.geometry), own.runtime.flatFaces, 'held: never made again here')
  assert.ok(first.replaced && first.released, 'the stand-in let go')
  cuts.dispose()
})

// The coplanar detector made a mesh's flat faces on the main thread at its first image: 324 ms for
// a sea, more for a tree (#1677). They are made where the mesh is cut, held with its resource and
// read as made there. Mutants, each red: no flat faces made with the cut; none held (`newResource`).
test("a static mesh's flat faces come made with its cut, the ones the detector would make", async () => {
  const cuts = createWorldCuts()
  const cut = (await cuts.of(object.mesh(geometry.box(1, 2, 3, 4, 4, 4), material.meshStandard())))!
  const made = cut.runtime.flatFaces!
  assert.ok(made && made.count === 6, 'a box keeps its six faces')
  assert.equal(flatFacesOf(cut.geometry), made, 'held: never made again here')
  const position = cut.geometry.attributes.position!
  const fresh = flatFaces(readPoints(position), everyTriangle(cut.geometry))
  assert.deepEqual(fresh, { count: made.count, planes: made.planes, masks: made.masks })
  cuts.dispose()
})

// A large mesh showed its stand-in, a session held its batch, and the world closed before its own
// cut landed: the stand-in, in none of the tables `dispose` lets go, kept its pages and its host
// geometry until the page unloaded (#1677). Mutant, red: the live stand-ins not let go by `dispose`.
test('a stand-in a session holds is let go with its world, its own cut not landed yet', async () => {
  const cuts = createWorldCuts()
  const mesh = object.mesh(geometry.plane(10, 10, 182, 182), material.meshStandard())
  const first = (await cuts.of(mesh))!
  assert.ok(first.standIn! > 0, 'the stand-in is worn')
  cuts.hold(first, true) // the session's batch draws it
  cuts.dispose()
  assert.ok(first.released, 'let go with the world')
  for (const url of first.runtime.urls) await assert.rejects(served.read(url))
})

// A large mesh left the scene while it showed its stand-in: the stand-in was let go with it, and its
// own cut, landing with no mesh to wear it, stayed named by the table, its pages served until the
// world closed (#1677). Mutant, red: the cut not let go once its stand-in had no mesh left.
test('a cut landing after every mesh left its stand-in is let go, no page of it served', async (t) => {
  const page = t.mock.method(served, 'page')
  const cuts = createWorldCuts()
  const mesh = object.mesh(geometry.plane(10, 10, 182, 182), material.meshStandard())
  const first = (await cuts.of(mesh))!
  assert.ok(first.standIn! > 0, 'the stand-in is worn')
  cuts.leave(mesh) // it left the scene (`forget`)
  assert.ok(first.released, 'the stand-in let go with its mesh')
  const shown = new Set(first.runtime.urls)
  const own = () => page.mock.calls.filter(({ result }) => !shown.has(result!.url))
  for (let turn = 0; turn < 2000 && !own().length; turn++) await turns(1)
  assert.ok(own().length, 'its own cut landed')
  await turns(4)
  for (const { result } of own()) await assert.rejects(served.read(result!.url))
  cuts.dispose()
})

/** A resource of no page, a stand-in where `standIn` is given: for the table's turns alone. */
const bare = (key: string, standIn?: number) =>
  ({
    ...{ key, geometry: { dispose() {} }, runtime: { urls: [] } },
    ...{ users: new Set(), held: false, standIn },
  }) as unknown as Cut

// A large mesh whose own cut failed before its stand-in landed drew nothing: the race gave the
// failed cut, and the stand-in, landing after, was worn by none and never let go (#1677). It stays
// worn — nothing else of the mesh draws —, and one no read came to wear is let go. Mutants, each
// red: the race given the failed cut (`made ?? first` as `made`); the stand-in not let go once the
// cut failed (`afterReads` removed).
test('a cut that fails before its stand-in lands leaves the stand-in worn, one no mesh wears let go', async () => {
  const state = newCutsState()
  for (const worn of [true, false]) {
    let fail!: (cut: null) => void, land!: (cut: Cut) => void
    const cut = new Promise<Cut | null>((settle) => (fail = settle))
    const shown = new Promise<Cut | null>((settle) => (land = settle))
    const first = standInFor(state, cut, shown)
    fail(null)
    await turns(1)
    const coarse = bare('content#standIn', 0.5)
    land(coarse)
    assert.ok((await first) === coarse, 'the stand-in is worn')
    if (worn) coarse.users.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
    await turns(4)
    assert.equal(coarse.released, worn ? undefined : true, worn ? 'kept: worn' : 'let go: unworn')
  }
})

// A forest of one tree placed at several sizes weighed its stand-in by the mesh's own matrix alone:
// the largest tree's error underestimated, the veil lifted while its stand-in strayed by more than a
// pixel (#1677). Its placements were then walked twice for one mesh and one test, once for its box
// and once for its stretch, several tests a frame while a stand-in shows. Mutants, each red:
// `standIn` scaled by `matrixWorld` alone; the stretch read in a walk of its own.
test("an instanced mesh's stand-in error is scaled by its largest placement, read in the walk of its box", async () => {
  const cuts = createWorldCuts()
  const trees = object.instanced(geometry.plane(10, 10, 182, 182), material.meshStandard(), 2)
  trees.scale.set(2, 2, 2)
  trees.updateMatrixWorld(true)
  trees.setMatrixAt(0, new Matrix4().makeTranslation(5, 0, 0))
  trees.setMatrixAt(1, new Matrix4().makeScale(3, 3, 3))
  const first = (await cuts.of(trees))!
  assert.ok(first.standIn! > 0, 'the stand-in is worn')
  let walked = 0
  const visible = trees.getVisibleAt.bind(trees)
  trees.getVisibleAt = (at: number) => (walked++, visible(at))
  const said: (number | undefined)[] = []
  readingHolds(new Set([trees]), (_box, error) => (said.push(error), true), cuts.standIn)
  assert.equal(walked, 2, 'one walk of its placements')
  assert.ok(Math.abs(said[0]! - first.standIn! * 6) < 1e-9, `its largest placement: ${said}`)
  cuts.dispose()
})

// A large mesh left the scene while it showed its stand-in, then came back before its own cut
// landed: its read, not fresh, was handed the stand-in let go, and `cutOf` asked again on
// microtasks alone — the tab froze, the worker's answer never read (#1677). Mutant, red (a hang):
// the stand-in handed once let go (`firstWorn` read as it stands).
test('a mesh back before its cut lands, its stand-in let go, waits for its own cut', async () => {
  const cuts = createWorldCuts()
  const mesh = object.mesh(geometry.plane(10, 10, 182, 182), material.meshStandard())
  const first = (await cuts.of(mesh))!
  assert.ok(first.standIn! > 0, 'the stand-in is worn')
  cuts.leave(mesh) // the page removes it
  assert.ok(first.released, 'the stand-in let go with its mesh')
  const back = (await cuts.of(mesh))! // and puts it back
  assert.equal(back.standIn, undefined, 'its own cut once it lands')
  assert.ok(!back.released, 'a live resource')
  cuts.dispose()
})

// A cut landing once every mesh left its stand-in was let go one task later, while a read of the
// same content by another geometry still waited its turn: that read missed the table and cut it all
// again, seconds and twice the pages (#1677). Mutant, red: the cut let go with a read in flight
// (`afterReads` not waiting for `readsIdle`).
test('a cut no mesh wears is kept while a read in flight may bring its content', async (t) => {
  const page = t.mock.method(served, 'page')
  const cuts = createWorldCuts()
  const plane = () => object.mesh(geometry.plane(10, 10, 182, 182), material.meshStandard())
  const mesh = plane()
  const first = (await cuts.of(mesh))!
  cuts.leave(mesh)
  let open!: () => void
  const held = new Promise<void>((resolve) => (open = resolve))
  t.mock.method(served, 'turn', () => held) // the next read waits its turn
  const twin = cuts.of(plane()) // another geometry, the same content
  const shown = new Set(first.runtime.urls)
  const own = () => page.mock.calls.filter(({ result }) => !shown.has(result!.url))
  for (let turn = 0; turn < 2000 && !own().length; turn++) await turns(1)
  assert.ok(own().length, 'its own cut landed')
  await turns(8)
  open()
  const worn = (await twin)!
  assert.equal(worn.standIn, undefined, 'the cut landed')
  assert.equal(cuts.counts.cuts, 1, 'worn, never cut again')
  cuts.dispose()
})

// A cut whose stand-in's last mesh left waited for every fresh read in flight before it was let go:
// on a large load or a streaming world some read always runs, and it kept its pages and its host
// geometry through the whole load (#1677). It waits only for the reads begun before. Mutant, red:
// every read in flight awaited, a later one included.
test('a cut no mesh wears is let go whatever read begins after', async (t) => {
  const cuts = createWorldCuts()
  const plane = geometry.plane(10, 10, 182, 182)
  const mesh = object.mesh(plane, material.meshStandard())
  const first = (await cuts.of(mesh))!
  assert.ok(first.standIn! > 0, 'the stand-in is worn')
  const landed = new Promise<void>((resolve) =>
    plane._listeners.subscribe(() => {
      // Its own cut landed: the mesh leaves, and a read of another mesh begins, held at its turn.
      cuts.leave(mesh)
      t.mock.method(served, 'turn', () => new Promise(() => {}))
      void cuts.of(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
      resolve()
    }),
  )
  await landed
  const own = first.replaced!
  await turns(8)
  assert.ok(own.released, 'let go, the later read still held')
  for (const url of own.runtime.urls) await assert.rejects(served.read(url))
  cuts.dispose()
})

// A large mesh that left while it showed its stand-in, then came back before its cut, awaited that
// cut; the cut failed, and the read wore nothing: the mesh drew nothing until its next write (#1677).
// A failed cut leaves the read to ask again, which cuts its content anew. Mutant, red: the failed
// cut worn (`pending` handed for the stand-in let go).
test('a mesh back before its cut lands is cut anew where that cut fails', async (t) => {
  const notices = createWorldNotices()
  let failing = false
  t.mock.method(notices, 'say', () => (failing = false)) // the failure said: the next cut succeeds
  // A page its cut lands with is served (`served.page`): failing, the cut fails.
  const page = served.page.bind(served)
  t.mock.method(served, 'page', (...args: Parameters<typeof served.page>) => {
    if (failing) throw new Error('no address for this page')
    return page(...args)
  })
  const cuts = createWorldCuts(notices)
  const mesh = object.mesh(geometry.plane(10, 10, 182, 182), material.meshStandard())
  const first = (await cuts.of(mesh))!
  assert.ok(first.standIn! > 0, 'the stand-in is worn')
  failing = true
  cuts.leave(mesh) // the page removes it
  const back = await cuts.of(mesh) // and puts it back; its cut fails
  assert.ok(back !== null, 'cut anew: it draws')
  assert.ok(!back.released, 'a live resource')
  cuts.dispose()
})
