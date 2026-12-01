// What a load's indicator reads of the run-time fields (`runtimeFieldCounts`, #1606): the builds asked, those built, and the fields
// under way the first image waits for — one a tree whose placement the view's traces reach, never one past them nor of a hidden
// mesh, none once the first image is shown.
// Mutant, red: `&& rt.run.initialLoad` dropped (counted after the first image).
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
import { runtimeFieldCounts } from './sessionFields.ts'

const placed = (tree: RayTracingTree, x: number, hidden = false): TrackedRoot => ({
  runtime: true,
  rayTracing: tree,
  hidden,
  world: { elements: Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1) },
})

test('the counts a load waits on: asked, built, and the fields the first image waits for', async () => {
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
  assert.deepEqual(runtimeFieldCounts(rt), { asked: 0, built: 0, firstImageWaits: 0 })
  for (const root of roots) fields.fieldOf(root)
  await settle()
  assert.deepEqual(
    runtimeFieldCounts(rt),
    { asked: 3, built: 0, firstImageWaits: 1 },
    'one tree in reach, placed twice; the far one and the hidden one waited for by no image',
  )
  Object.assign(rt.run, { initialLoad: false })
  assert.equal(runtimeFieldCounts(rt).firstImageWaits, 0, 'the first image shown')
  Object.assign(rt.run, { initialLoad: true })
  lands.shift()!()
  await settle()
  assert.deepEqual(runtimeFieldCounts(rt), { asked: 3, built: 1, firstImageWaits: 0 })
  fields.dispose()
})
