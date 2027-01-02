// Batch H2: the contract's shared task — the work run as-is by the worker and by the fallback
// on the main thread. Hostile input: a cell file too short to read.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  PAGE_TASK_PROTOCOL,
  type PageTaskRequest,
} from '../../../../sdk-core/src/page/taskContracts.ts'
import { runPageTask } from './task.ts'
import { sha256Hex } from '../streaming/sha256Hex.ts'
import { RAY_TRACING_VERSION } from '../../../../sdk-core/src/contracts/rayTracingAbi.ts'
import { parseRayTracing } from '../../../../sdk-core/src/lighting/rayTracingFile.ts'
import { fileOf } from '../../../../sdk-core/src/lighting/rayTracingFile.fixture.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { drawnTriangles } from '../../../../sdk-core/src/world/geometry/drawn.ts'
import { packAssembly, packDrawn } from '../runtime/runtimePack.ts'
import { flatGridDrawn } from '../runtime/flatGrid.fixture.ts'
import { memoryCutStore, withCutStore } from '../runtime/cutStore.fixture.ts'
import { flatFaces } from '../../placement/coplanar/flatFaces.ts'
import { placedWorld, quad, type Placed } from '../../placement/coplanar/coplanar.fixture.ts'
import '../../wasm/sdkWasm.fixture.ts'

function requete(overrides: Partial<PageTaskRequest>): PageTaskRequest {
  return {
    protocol: PAGE_TASK_PROTOCOL,
    id: 1,
    op: 'cells',
    source: new ArrayBuffer(0),
    ...overrides,
  }
}

test('an arbitrary request identifier comes back unchanged in every form of answer', async () => {
  const cell = JSON.stringify({ version: 4, nodes: [] })
  const { answer: ok } = await runPageTask(
    requete({ op: 'cells', source: new TextEncoder().encode(cell).buffer, id: 777 }),
  )
  assert.equal(ok.ok, true, 'an empty cell file is read')
  assert.equal(ok.id, 777)
  const { answer: refusals } = await runPageTask(
    requete({ op: 'cells', source: new ArrayBuffer(2), id: 778, name: 'short.cells' }),
  )
  assert.equal(refusals.ok, false, 'two bytes hold no cell file')
  assert.equal(refusals.id, 778)
})

test("a cut's answer carries the tree of its rays and its flat faces, their buffers transferred with the pages'", async () => {
  const drawn = drawnTriangles(geometry.sphere(1, 16, 8), 'triangles')!
  const { answer, transfer } = await runPageTask(
    requete({ op: 'cut', source: packDrawn(drawn, false, false) }),
  )
  assert.equal(answer.ok, true)
  const tree = answer.ok ? answer.cut?.rayTracing : undefined
  assert.ok(tree, 'a cut of faces holds a tree')
  assert.ok(transfer.includes(tree.nodes.buffer as ArrayBuffer))
  assert.ok(transfer.includes(tree.triangles.buffer as ArrayBuffer))
  // Its pages cross as views on one buffer, transferred once, never a buffer a page.
  const pages = answer.ok ? answer.cut!.pages : []
  const buffers = new Set(pages.flatMap((page) => [page.index.buffer, page.geometry.buffer]))
  assert.ok(pages.length > 1)
  assert.equal(buffers.size, 1)
  // Its flat faces too, made here for the coplanar detector (#1677).
  const faces = answer.ok ? answer.cut!.flatFaces : undefined
  assert.ok(faces, 'a static opaque cut holds its flat faces')
  assert.deepEqual(transfer, [
    ...buffers,
    tree.nodes.buffer,
    tree.triangles.buffer,
    faces.planes.buffer,
    faces.masks.buffer,
  ])
})

// A stand-in answers in a second: its flat faces are those of its own coarsest triangles, never a
// pass over every triangle of the mesh, which takes a second and more on a large one (#1677). A
// ground stays one plane in its stand-in, so a quad lying on it is layered over it from the first
// image: no fight. Mutants, each red: the mesh's faces made for the stand-in (other planes and masks
// than its own triangles'); none made (the quad on layer 0, fighting the ground).
test("a stand-in's flat faces are its own coarsest triangles': a quad lying on its ground is layered over it", async () => {
  const ground = flatGridDrawn(182)
  const { answer } = await runPageTask(
    requete({ op: 'cut', source: packDrawn(ground, false, true), standIn: true, transient: true }),
  )
  assert.ok(answer.ok && answer.cut!.standIn === 0, 'a stand-in')
  const faces = answer.ok ? answer.cut!.flatFaces : undefined
  assert.ok(faces && faces.count === 1, 'the ground, one plane')
  assert.notDeepEqual(faces, flatFaces(ground.positions, ground.indices), 'of its own triangles')
  const placed: Placed[] = [{ faces }, { faces: quad(40, 40, 60, 60) }]
  const w = placedWorld(placed)
  placed.forEach((_, r) => w.layers.place(r))
  assert.deepEqual(w.flush(), [0, 1], 'the quad over the ground')
})

// The roots of a mesh lay a grid of twelve cells over it: a ledge narrower than one had no plane, and
// a decal on it fought it until the mesh's own cut landed. Mutant, red: the roots' faces.
test("the flat faces of a small mesh's stand-in are the mesh's own", async () => {
  const drawn = drawnTriangles(geometry.sphere(1, 90, 45), 'triangles')!
  const { answer } = await runPageTask(
    requete({ op: 'cut', source: packDrawn(drawn, false, true), standIn: true, transient: true }),
  )
  assert.ok(answer.ok)
  assert.deepEqual(answer.cut!.flatFaces, flatFaces(drawn.positions, drawn.indices))
})

// A static surface is cut once, with its levels (`session/world/cuts.ts`): that cut makes its tree,
// where it was left to a first cut on one level that no longer comes (#1606). Mutant: the tree
// skipped for a cut with levels — the mesh never met by a ray.
test('a cut with its levels carries the tree of its rays', async () => {
  const drawn = drawnTriangles(geometry.sphere(1, 16, 8), 'triangles')!
  const { answer, transfer } = await runPageTask(
    requete({ op: 'cut', source: packDrawn(drawn, false, true) }),
  )
  const cut = answer.ok ? answer.cut : undefined
  assert.ok(cut?.groups.length, 'cut with its levels')
  assert.ok(cut.rayTracing, 'its tree')
  assert.ok(transfer.includes(cut.rayTracing.nodes.buffer as ArrayBuffer))
})

// The key the page keeps a run-time field under (`fieldCache.ts`, #1605) is taken where the mesh is cut, off the page's thread: the
// digest of what the field is built from, its tree's triangles. Mutants, each red: no digest taken (no field ever found again); the
// digest of the packed source (the same triangles with other normals, another key); one taken for a transient cut.
test("a cut's tree carries the digest of its triangles, the same for the same triangles; a transient cut's none", async () => {
  const drawn = drawnTriangles(geometry.sphere(1, 16, 8), 'triangles')!
  const treeOf = async (triangles: typeof drawn, transient?: boolean) => {
    const { answer } = await runPageTask(
      requete({ op: 'cut', source: packDrawn(triangles, false, false), transient }),
    )
    return answer.ok ? answer.cut?.rayTracing : undefined
  }
  const tree = await treeOf(drawn)
  assert.equal(
    tree?.digest,
    await sha256Hex(tree!.triangles as Uint32Array<ArrayBuffer>),
    'the digest of its triangles',
  )
  const turned = await treeOf({ ...drawn, normals: drawn.normals.map((n) => -n) })
  assert.equal(turned?.digest, tree.digest, 'other normals, the same triangles')
  const transient = await treeOf(drawn, true)
  assert.ok(transient, 'a transient cut has its tree')
  assert.equal(transient.digest, undefined, 'and no digest: it is not seen again')
})

test('a distance field is built in two worker tasks with the device between them, and is the field the one thread builds', async () => {
  const { prepareDistanceField, finishDistanceField } =
    await import('../../../../sdk-core/src/lighting/distanceFieldBuild.ts')
  const { soupIndices } = await import('../../../../sdk-core/src/lighting/rayTracingTree.ts')
  const { voxelJobOf } = await import('../../../../sdk-core/src/lighting/distanceFieldGpu.ts')
  const positions = Float32Array.from([0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 1])
  const source = () => positions.slice().buffer
  const planned = await runPageTask(
    requete({ op: 'fieldPlan', source: source(), field: { doubleSided: true } }),
  )
  assert.equal(planned.answer.ok, true)
  const plan = planned.answer.ok ? planned.answer.fieldPlan : undefined
  assert.ok(plan && plan.points.length > 0, 'the points are made for the device')
  assert.ok(planned.transfer.includes(plan.words.buffer), 'the scene words are transferred')
  assert.ok(planned.transfer.includes(plan.points.buffer), 'and the points')
  // The device gives every voxel up, its results still all ones: the second task reads them and measures them all.
  const job = voxelJobOf(plan)
  const dropped = () => new Uint32Array(2 * job.count).fill(0xffffffff)
  const finished = await runPageTask(
    requete({
      op: 'fieldFinish',
      source: source(),
      field: { doubleSided: true, mesh: -3, results: dropped().buffer },
    }),
  )
  const field = finished.answer.ok ? finished.answer.distanceField : undefined
  assert.ok(field && field.mesh === -3 && field.mips.length === 3)
  const indices = soupIndices(positions)
  const options = { doubleSided: true }
  const alone = finishDistanceField(-3, positions, indices, { results: dropped() }, options)!
  assert.deepEqual(Array.from(field.mips[0].bricks), Array.from(alone.mips[0].bricks))
  assert.deepEqual(
    Array.from(prepareDistanceField(positions, indices, options)!.points),
    Array.from(plan.points),
  )
  const none = await runPageTask(
    requete({ op: 'fieldPlan', source: new ArrayBuffer(0), field: { doubleSided: false } }),
  )
  assert.equal(none.answer.ok && none.answer.fieldPlan, null, 'no triangle, no plan')
})

// A cut of geometry rewritten as it is drawn (`dynamic.ts`) is kept by no store: neither asked
// nor written, its source not hashed.
test('a transient cut neither reads nor writes the store; any other is kept, a small one aside', async () => {
  const drawn = drawnTriangles(geometry.sphere(1, 48, 24), 'triangles')!
  const store = memoryCutStore()
  await withCutStore(store, async () => {
    const cut = (transient?: boolean) =>
      runPageTask(requete({ op: 'cut', source: packDrawn(drawn, false, false), transient }))
    assert.equal((await cut(true)).answer.ok, true)
    assert.deepEqual([store.size, store.gets], [0, 0], 'nothing asked, nothing kept')
    await cut()
    assert.equal(store.size, 1, 'kept')
    await cut(true)
    assert.deepEqual([store.size, store.gets], [1, 0], 'what is kept is not asked either')
    // A worker's first ask opens the store: seconds a cut of a few milliseconds waited (#1606).
    const small = drawnTriangles(geometry.sphere(1, 16, 8), 'triangles')!
    await runPageTask(requete({ op: 'cut', source: packDrawn(small, false, false) }))
    assert.equal(store.size, 1, 'a small cut kept nowhere')
  })
})

// A level cut hands its roots over with its pages; an assembly of placements of them hands its
// pages and each placement's parent, every buffer transferred.
test('a level cut gives its roots, and an assembly of them gives each placement its parent', async () => {
  const drawn = drawnTriangles(geometry.sphere(1, 16, 8), 'triangles')!
  const { answer } = await runPageTask(
    requete({ op: 'cut', source: packDrawn(drawn, false, true) }),
  )
  const roots = answer.ok ? answer.cut?.roots : undefined
  assert.ok(roots && roots.drawn.indices.length > 0 && roots.drawn.normals.length > 0)
  const { indices, positions } = roots.drawn
  const parts = new Float64Array([
    0,
    indices.length,
    0,
    positions.length / 3,
    roots.error,
    ...roots.sphere,
  ])
  const placements = 6
  const instances = new Float64Array(placements * 17)
  for (let k = 0; k < placements; k++)
    instances.set([0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, k * 3, 0, 0, 1], k * 17)
  const assembled = await runPageTask(
    requete({ op: 'assemble', source: packAssembly(roots.drawn, parts, instances) }),
  )
  const cut = assembled.answer.ok ? assembled.answer.cut : undefined
  assert.ok(cut && cut.groups.length > 0)
  assert.equal(cut.parents!.length, placements * 5)
  for (let k = 0; k < placements; k++) assert.ok(cut.parents![k * 5 + 4] > 0, 'a parent ball')
  assert.ok(assembled.transfer.includes(cut.parents!.buffer as ArrayBuffer))
})

test('the ray file is parsed where its fingerprint is the one announced, its words transferred, and not otherwise', async () => {
  const bytes = fileOf()
  const source = () => bytes.slice().buffer
  const sha256 = await sha256Hex(source())
  const version = new DataView(bytes.buffer, bytes.byteOffset).getUint32(4, true)
  const sidecar = { sha256, version }
  const { answer, transfer } = await runPageTask(
    requete({ op: 'rayTracing', source: source(), sidecar }),
  )
  assert.ok(answer.ok && answer.rayTracing?.file)
  const expected = parseRayTracing(bytes)
  assert.deepEqual([...answer.rayTracing.file.records], [...expected.records])
  assert.deepEqual([...answer.rayTracing.file.nodes], [...expected.nodes])
  assert.deepEqual([...answer.rayTracing.file.triangles], [...expected.triangles])
  assert.deepEqual([...answer.rayTracing.file.byPrimitive], [...expected.byPrimitive])
  const { records, nodes, triangles, corners, maskCorners } = answer.rayTracing.file
  for (const words of [records, nodes, triangles, corners, maskCorners]) {
    assert.equal(
      words.buffer.byteLength,
      words.byteLength,
      'each holds its own words, not the file',
    )
    assert.ok(transfer.includes(words.buffer as ArrayBuffer), 'handed over, not copied')
  }
  const wrong = await runPageTask(
    requete({ op: 'rayTracing', source: source(), sidecar: { ...sidecar, sha256: 'other' } }),
  )
  assert.ok(wrong.answer.ok)
  assert.deepEqual(wrong.answer.rayTracing, { sha256 })
})

test('a ray file that does not parse is refused by name across the thread', async () => {
  const source = fileOf().subarray(0, 20).slice().buffer
  const sidecar = { sha256: await sha256Hex(source), version: RAY_TRACING_VERSION }
  const { answer } = await runPageTask(requete({ op: 'rayTracing', source, sidecar }))
  assert.ok(!answer.ok)
  assert.equal(answer.refusal, 'INVALID_CACHE')
})
