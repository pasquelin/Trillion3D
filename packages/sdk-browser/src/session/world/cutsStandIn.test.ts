// The stand-in a large static mesh wears while its own cut runs (`cuts.ts`, #1677): worn first, then
// let go once the cut lands, with its world, or once no mesh wears it; the cut it waits for kept or cut anew as the meshes leave and come back.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { readingHolds } from './readingHolds.ts'
import { afterStandIns, createWorldCuts, newCutsState, standInFor, type Cut } from './cuts.ts'
import { flatFacesOf } from '../../placement/coplanar/flatFaces.ts'
import { handsOver } from '../../geometry/streaming/handOver.ts'
import type { CutOrder } from '../../geometry/work/host.ts'
import type { RuntimePrimitive } from '../../geometry/runtime/runtimePrimitive.ts'
import { memoryCutStore, withCutStore } from '../../geometry/runtime/cutStore.fixture.ts'
import { served } from '../../geometry/streaming/served.ts'
import { createWorldNotices } from '../../diagnostic/world/worldNotices.ts'
import '../../wasm/sdkWasm.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

// A cut encodes its pages in the SDK module (`runtimeCut.ts`), which the fixture instantiates from
// the bytes the repository ships.

// A large static surface showed nothing for the seconds of its cut: one tree, 6.2 s (#1677). Its
// stand-in, its quick cut, is worn first: the source under coarser levels, drawn under the pixel
// error of any cut, it holds no first image however near it stands (#1606); once its own cut lands, the mesh is read again and wears it, the stand-in let go. Mutants, each red: the
// stand-in never asked (the first wear is the cut); the listeners not told (the mesh never wears
// its cut); `readingHolds` blind to the stand-in; the stand-in one coarse level. The stand-in comes with the flat faces of its own coarse triangles,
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
  assert.equal(first.standIn, 0, 'the stand-in is worn first')
  assert.equal(
    readingHolds(new Set([mesh]), () => true, cuts.standIn),
    false,
    'holds no first image',
  )
  const { pages } = first.runtime.primitive,
    at = (level: number) =>
      pages.reduce((sum, page) => sum + (page.level === level ? page.count / 3 : 0), 0)
  assert.equal(at(0), 182 * 182 * 2, 'every source triangle at its finest level')
  assert.ok(at(1) > 0 && at(1) * 2 <= at(0), 'coarser levels above')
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
  // The dither of a mesh that arrives would open holes in one drawn already (#1859, #1606).
  const takesOver = (cut: Cut) => cut.runtime.primitive.pages.map(({ url }) => handsOver(url))
  assert.ok(takesOver(own).every(Boolean), 'no page of its own cut is dithered in')
  assert.ok(!takesOver(first).some(Boolean), 'the stand-in is, where nothing stood')
  cuts.dispose()
})

// A large mesh showed its stand-in, a session held its batch, and the world closed before its own
// cut landed: the stand-in, in none of the tables `dispose` lets go, kept its pages and its host
// geometry until the page unloaded (#1677). Mutant, red: the live stand-ins not let go by `dispose`.
test('a stand-in a session holds is let go with its world, its own cut not landed yet', async () => {
  const cuts = createWorldCuts()
  const mesh = object.mesh(geometry.plane(10, 10, 182, 182), material.meshStandard())
  const first = (await cuts.of(mesh))!
  assert.equal(first.standIn, 0, 'the stand-in is worn')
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
  assert.equal(first.standIn, 0, 'the stand-in is worn')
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
    const coarse = bare('content#standIn', 0)
    land(coarse)
    assert.ok((await first) === coarse, 'the stand-in is worn')
    if (worn) coarse.users.add(object.mesh(geometry.box(1, 1, 1), material.meshStandard()))
    await turns(4)
    assert.equal(coarse.released, worn ? undefined : true, worn ? 'kept: worn' : 'let go: unworn')
  }
})

// A large mesh left the scene while it showed its stand-in, then came back before its own cut
// landed: its read, not fresh, was handed the stand-in let go, and `cutOf` asked again on
// microtasks alone — the tab froze, the worker's answer never read (#1677). Mutant, red (a hang):
// the stand-in handed once let go (`firstWorn` read as it stands).
test('a mesh back before its cut lands, its stand-in let go, waits for its own cut', async () => {
  const cuts = createWorldCuts()
  const mesh = object.mesh(geometry.plane(10, 10, 182, 182), material.meshStandard())
  const first = (await cuts.of(mesh))!
  assert.equal(first.standIn, 0, 'the stand-in is worn')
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
  assert.equal(first.standIn, 0, 'the stand-in is worn')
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
  assert.equal(first.standIn, 0, 'the stand-in is worn')
  failing = true
  cuts.leave(mesh) // the page removes it
  const back = await cuts.of(mesh) // and puts it back; its cut fails
  assert.ok(back !== null, 'cut anew: it draws')
  assert.ok(!back.released, 'a live resource')
  cuts.dispose()
})

// A stand-in that failed left its mesh ranked behind every cut of the queue, the deferred ones too:
// nothing showed it, and the first image waited for them all. Mutant, red: ranked as shown before the
// stand-in lands.
test('the cut of a mesh whose stand-in failed ranks as one nothing shows, at once', async () => {
  const state = newCutsState(),
    stuck = new Promise<void>(() => {})
  state.inFlight.add(stuck)
  const order: CutOrder = {}
  const made = {} as RuntimePrimitive
  assert.equal(await afterStandIns(state, order, Promise.resolve(null), async () => made), made)
  assert.ok(!order.shown, 'ranked as any other')
  state.inFlight.delete(stuck)
  await afterStandIns(state, order, Promise.resolve({} as Cut), async () => made)
  assert.ok(order.shown, 'behind what nothing shows, where its stand-in draws')
})

// On a second opening the store answered each own cut a moment after its stand-in: both sought places
// for the 48 000 copies of a mesh, past what the device holds, and the world stayed empty (#1606).
// Mutant, red: the stand-in made without a look at the store.
test('a mesh whose own cut the store kept wears it at once, with no stand-in', async () => {
  const store = memoryCutStore()
  await withCutStore(store, async () => {
    const plane = () => object.mesh(geometry.plane(10, 10, 182, 182), material.meshStandard())
    const visit = createWorldCuts(),
      mesh = plane()
    const read = new Promise<void>((done) => mesh.geometry._listeners.subscribe(done))
    assert.equal((await visit.of(mesh))!.standIn, 0, 'a first visit shows the stand-in')
    await read
    assert.equal((await visit.of(mesh))!.standIn, undefined)
    visit.dispose()
    for (let turn = 0; turn < 200 && !store.size; turn++) await turns(1)
    const again = createWorldCuts(),
      own = (await again.of(plane()))!
    assert.equal(own.standIn, undefined, 'its own cut, the first it wears')
    assert.ok(own.runtime.primitive.pages.length > 0 && !own.released)
    again.dispose()
    assert.ok(own.released, 'let go with the world')
  })
})
