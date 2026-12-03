// What a load's indicator reads of the run-time fields (`firstImageFieldWaits`, #1606, #1605): the fields the first image waited
// for — one a tree whose placement the view's traces reached while its field was under way, never one past them nor of a hidden
// mesh — and those of them built, each forward only within the session, none once the first image is shown.
// Mutant, red: the return once `!rt.run.initialLoad` dropped (counted after the first image).
import test from 'node:test'
import assert from 'node:assert/strict'
import { nothing } from '../../../../../sdk-core/src/runtime/nothing.ts'
import { WORLD_FIELD_RULES } from '../../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import { resolveSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { VoxelKernel } from '../../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import type { RayTracingTree } from '../../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { TrackedRoot } from '../objectTable.ts'
import { createRuntimeFields } from './runtimeFields.ts'
import { dropping, settle, tasksIn, treeOf } from './runtimeFields.fixture.ts'
import { firstImageFieldWaits } from './sessionFields.ts'

const placed = (tree: RayTracingTree, x: number, hidden = false): TrackedRoot => ({
  runtime: true,
  rayTracing: tree,
  hidden,
  world: { elements: Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1) },
})

test('the fields the first image waits for', async () => {
  const lands: (() => void)[] = []
  const kernel: VoxelKernel = (job, land) =>
    new Promise((done) => lands.push(() => done(dropping(job, land))))
  const fields = createRuntimeFields(() => kernel, tasksIn(), assert.ifError, nothing)
  const near = treeOf(1)
  const roots = [
    placed(near, 0),
    placed(near, 5),
    placed(treeOf(2), 10_000),
    placed(treeOf(3), 0, true),
  ]
  const rt = {
    runtimeFields: { fields },
    layout: { selectionRoots: roots },
    distanceFields: { settings: resolveSettings(WORLD_FIELD_RULES, {}) },
    run: { initialLoad: true, gate: { cam: { eye: new Float64Array(3) } } },
  } as unknown as WebgpuPagesRuntime
  assert.deepEqual(firstImageFieldWaits(rt), { built: 0, waited: 0 })
  for (const root of roots) fields.fieldOf(root)
  await settle()
  assert.deepEqual(
    firstImageFieldWaits(rt),
    { built: 0, waited: 1 },
    'one tree in reach, placed twice; the far one and the hidden one waited for by no image',
  )
  lands.shift()!()
  await settle()
  assert.deepEqual(firstImageFieldWaits(rt), { built: 1, waited: 1 }, 'its field built')
  Object.assign(rt.run, { initialLoad: false })
  assert.deepEqual(firstImageFieldWaits(rt), { built: 0, waited: 0 }, 'the first image shown')
  fields.dispose()
})

// The camera moves while the image is withheld: a field it leaves the traces' reach of is no build, and one it comes back to is
// not asked again. Mutant, red: the count read as the fields waited for now (`waited` a fresh set each read) — the tree left
// behind counts nothing, then one more as the camera returns, its count down and up with no build ending.
test('a field the camera leaves and comes back to counts once, built only when it is', async () => {
  const lands: (() => void)[] = []
  const kernel: VoxelKernel = (job, land) =>
    new Promise((done) => lands.push(() => done(dropping(job, land))))
  const fields = createRuntimeFields(() => kernel, tasksIn(), assert.ifError, nothing)
  const roots = [placed(treeOf(1), 0)]
  const eye = new Float64Array(3)
  const rt = {
    runtimeFields: { fields },
    layout: { selectionRoots: roots },
    distanceFields: { settings: resolveSettings(WORLD_FIELD_RULES, {}) },
    run: { initialLoad: true, gate: { cam: { eye } } },
  } as unknown as WebgpuPagesRuntime
  for (const root of roots) fields.fieldOf(root)
  await settle()
  assert.deepEqual(firstImageFieldWaits(rt), { built: 0, waited: 1 })
  eye[0] = 100_000 // far past the fields' reach
  assert.deepEqual(firstImageFieldWaits(rt), { built: 0, waited: 1 }, 'left behind, not built')
  eye[0] = 0
  assert.deepEqual(firstImageFieldWaits(rt), { built: 0, waited: 1 }, 'back: counted once')
  lands.shift()!()
  await settle()
  assert.deepEqual(firstImageFieldWaits(rt), { built: 1, waited: 1 })
  // A session opened anew holds fields of its own: it counts from naught.
  const again = createRuntimeFields(() => kernel, tasksIn(), assert.ifError, nothing)
  const next = { ...rt, runtimeFields: { fields: again } } as unknown as WebgpuPagesRuntime
  assert.deepEqual(firstImageFieldWaits(next), { built: 0, waited: 0 })
  fields.dispose()
  again.dispose()
})
