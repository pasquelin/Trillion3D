// The run-time fields of a session (`sessionFields.ts`): the fields of the meshes it opens on are asked as its preparation starts and
// built before any image, at the load's pace — where they waited for the first drawn image, 1.5 s after the navigation on the mirror
// chart, then for the refresh's measure and an image's turn, and landed 1.0 to 1.6 s after the first image (#1599). The fields under
// way that its view's traces reach — the outermost clipmap's box about the camera —, never one past them nor of a hidden mesh, are
// those a load counts; the first image waits for none. Those go first in the line while it is not shown, their
// plans side by side in the workers; once it is shown the line keeps the order asked, one plan ahead.
// Mutants, each red: `askRuntimeFieldsAhead` asking every root (`root.runtime &&` dropped: a compiled mesh asked) or none; `reachOf`
// answering `Infinity` (a field past the reach counted); `rootVisible(root)` dropped from `reachesField` (a hidden mesh counted);
// `upNext` keeping the order asked
// while loading; `takeNext` as `fields.line.shift()`; `plansAhead` answering 1 while loading, or the workers' room once shown;
// the pace's read dropped from `ask` (a mesh added after a first image no build was under way for, built at the load's pace).
import { nothing } from '../../../../../sdk-core/src/runtime/nothing.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../../math/src/sequence/lists.ts'
import { WORLD_FIELD_RULES } from '../../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { resolveSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { VoxelKernel } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import type { RayTracingTree } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { TrackedRoot } from '../objectTable.ts'
import type { FieldBuildRecord } from './buildClock.ts'
import type { RuntimeFieldTasks } from './fieldLine.ts'
import { createRuntimeFields } from './runtimeFields.ts'
import { dropping, settle, tasksIn, treeOf } from './runtimeFields.fixture.ts'
import { askRuntimeFieldsAhead, firstImageFieldWaits, firstImageLoading } from './sessionFields.ts'
import { createImagePace, createVoxelKernel, imageShareMs } from './voxelKernel.ts'
import { device } from './voxelKernel.fixture.ts'

/** A placement of `tree` made at run time, `x` metres along the first axis from the camera, shown unless `hidden`. */
const placed = (tree: RayTracingTree, x: number, hidden = false): TrackedRoot => ({
  runtime: true,
  rayTracing: tree,
  hidden,
  world: { elements: Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1) },
})

/** A kernel whose measures land when the test lets them (`lands`, in the order asked). */
function heldKernel() {
  const lands: (() => void)[] = []
  const kernel: VoxelKernel = (job, land) =>
    new Promise((done) => lands.push(() => done(dropping(job, land))))
  return { kernel, lands }
}

test('the fields of the meshes made at run time a session opens on are asked as its preparation starts, and built before any image', async () => {
  const { gpu } = device()
  const pace = createImagePace(
    () => imageShareMs(null, 10, false, true),
    () => true,
  )
  const records: FieldBuildRecord[] = []
  const fields = createRuntimeFields(
    (signal) => createVoxelKernel(gpu, pace, signal),
    tasksIn(),
    assert.ifError,
    nothing,
    (record) => records.push(record),
    { loading: () => true, reaches: () => true },
  )
  const mesh = placed(treeOf(1), 0)
  const compiled = { ...placed(treeOf(2), 0), runtime: false }
  const retired = { ...placed(treeOf(3), 0), retired: true }
  const rt = {
    context: {},
    layout: { selectionRoots: [mesh, compiled, retired] },
    runtimeFields: { fields, pace },
  } as unknown as WebgpuPagesRuntime
  askRuntimeFieldsAhead(rt, gpu)
  assert.deepEqual(
    [mesh, compiled, retired].map((root) => fields.awaits(root)),
    [true, false, false],
    'the mesh made at run time asked; neither a compiled one nor one a class move retired',
  )
  for (let round = 0; fields.building && round < 64; round++) await settle()
  assert.ok(fields.fieldOf(mesh), 'built, not one image submitted nor the refresh measured')
  assert.equal(records.length, 1)
  assert.ok(records[0].chunks > 0)
  assert.equal(records[0].loadChunks, records[0].chunks, 'every chunk at the load’s pace')
})

test('the fields under way its view’s traces reach are counted while the first image loads, never one past them nor of a hidden mesh', async () => {
  const { kernel, lands } = heldKernel()
  const fields = createRuntimeFields(() => kernel, tasksIn(), assert.ifError, nothing)
  // The defaults: the outermost clipmap 200 m about the camera, 221 m with its snap and influence.
  const near = placed(treeOf(1), 0)
  const far = placed(treeOf(2), 10_000)
  const hidden = placed(treeOf(3), 0, true)
  const rt = {
    runtimeFields: { fields },
    layout: { selectionRoots: [near, far, hidden] },
    distanceFields: { settings: resolveSettings(WORLD_FIELD_RULES, {}) },
    run: { initialLoad: true, gate: { cam: { eye: new Float64Array(3) } } },
  } as unknown as WebgpuPagesRuntime
  assert.deepEqual(firstImageFieldWaits(rt), { built: 0, waited: 0 }, 'none asked')
  for (const root of [near, far, hidden]) fields.fieldOf(root)
  await settle()
  assert.deepEqual(
    firstImageFieldWaits(rt),
    { built: 0, waited: 1 },
    'the mesh at the camera alone',
  )
  lands.shift()!()
  await settle()
  assert.ok(fields.fieldOf(near), 'its field built')
  assert.equal(fields.building, true, 'the far one’s and the hidden one’s under way')
  assert.deepEqual(firstImageFieldWaits(rt), { built: 1, waited: 1 })
  fields.dispose()
})

test('while the first image is not shown the fields it waits for go first, planned side by side; once shown, in the order asked, one plan ahead', async () => {
  for (const loading of [true, false]) {
    const { kernel, lands } = heldKernel()
    const seen: string[] = []
    const tasks = tasksIn()
    const told: RuntimeFieldTasks = {
      plan: (positions, doubleSided) => {
        seen.push(`plan ${maxOf(positions)}`)
        return tasks.plan(positions, doubleSided)
      },
      finish: tasks.finish,
      cpuRoom: () => 3,
    }
    const measuring: VoxelKernel = (job, land) => (seen.push('measure'), kernel(job, land))
    // The first image waits for `near` alone.
    const [first, behind, near] = [2, 3, 0.5].map((edge) => placed(treeOf(edge), 0))
    const order = { loading: () => loading, reaches: (root: TrackedRoot) => root === near }
    const fields = createRuntimeFields(
      () => measuring,
      told,
      assert.ifError,
      nothing,
      undefined,
      order,
    )
    for (const root of [first, behind, near]) fields.fieldOf(root)
    await settle()
    lands.shift()!()
    await settle()
    assert.deepEqual(
      seen,
      loading
        ? ['plan 2', 'plan 0.5', 'plan 3', 'measure', 'measure']
        : ['plan 2', 'plan 3', 'measure', 'plan 0.5', 'measure'],
      loading ? 'the one it waits for planned and measured first' : 'as asked',
    )
    const second = loading ? near : behind
    assert.deepEqual(
      [first, behind, near].map((root) => !!fields.fieldOf(root)),
      [true, false, false],
    )
    lands.shift()!()
    await settle()
    assert.ok(fields.fieldOf(second), 'the second measured is the second built')
    fields.dispose()
  }
})

test('the builds go at the load’s pace till the first image is shown and those asked before it ended, never for fields made after it', async () => {
  const { kernel, lands } = heldKernel()
  const fields = createRuntimeFields(() => kernel, tasksIn(), assert.ifError, nothing)
  const run = { initialLoad: true }
  const rt = { run, runtimeFields: { fields } } as unknown as WebgpuPagesRuntime
  const loading = firstImageLoading(rt)
  const before = placed(treeOf(1), 0)
  fields.fieldOf(before)
  await settle()
  run.initialLoad = false
  assert.equal(loading(), true, 'shown, the build asked before it still under way')
  const after = placed(treeOf(2), 0)
  fields.fieldOf(after)
  lands.shift()!()
  for (let round = 0; !fields.fieldOf(before) && round < 64; round++) await settle()
  await settle()
  assert.equal(fields.building, true, 'the one asked after the first image still under way')
  assert.equal(loading(), false, 'those asked before it ended: an image’s share')
  // A session whose fields are first asked after its first image: a mesh added to a running world.
  const later = {
    run: { initialLoad: false },
    runtimeFields: { fields },
  } as unknown as WebgpuPagesRuntime
  assert.equal(
    firstImageLoading(later)(),
    false,
    'never at the load’s pace while the person watches',
  )
  fields.dispose()
})

test('a mesh added after a first image no build was under way for, the pace not read since, builds at an image’s share', async () => {
  const { kernel, lands } = heldKernel()
  const run = { initialLoad: true }
  const rt = { run } as unknown as WebgpuPagesRuntime
  const loading = firstImageLoading(rt)
  const fields = createRuntimeFields(() => kernel, tasksIn(), assert.ifError, nothing, undefined, {
    loading,
    reaches: () => true,
  })
  rt.runtimeFields = { fields } as WebgpuPagesRuntime['runtimeFields']
  const before = placed(treeOf(1), 0)
  fields.fieldOf(before)
  await settle()
  lands.shift()!()
  for (let round = 0; !fields.fieldOf(before) && round < 64; round++) await settle()
  assert.equal(
    fields.building,
    false,
    'every build of the preparation ended before the first image',
  )
  // The first image shown; nothing reads the pace till a mesh is added.
  run.initialLoad = false
  fields.fieldOf(placed(treeOf(2), 0))
  assert.equal(fields.building, true, 'the mesh added under way')
  assert.equal(loading(), false, 'never at the load’s pace while the person watches')
  fields.dispose()
})
