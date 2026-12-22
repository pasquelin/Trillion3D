// The stand-in a large static mesh wears while its own cut runs (`cuts.ts`, #1677): worn first, its
// error scaled as the mesh is placed, then let go once the cut lands, with its world, or once no
// mesh wears it; the cut it waits for kept or cut anew as the meshes leave and come back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { readingHolds } from './readingHolds.ts'
import { createWorldCuts, newCutsState, standInFor, type Cut } from './cuts.ts'
import { flatFacesOf } from '../../placement/coplanar/flatFaces.ts'
import { served } from '../../geometry/streaming/served.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'

// A cut encodes its pages in the SDK module (`runtimeCut.ts`), which the fixture instantiates from
// the bytes the repository ships.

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
