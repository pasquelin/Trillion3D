// The session's first image waits for the fields of the meshes made at run time that its view's traces reach (`viewLoading`,
// `fieldsHoldFirstImage`): shown before them, on the mirror chart, its reflections of what is hidden and its indirect light's rays missed
// whole objects at half the level, then met them as they landed 1.0 to 1.6 s later — the image jumping (#1599). A field asked before the
// first image is in when that image is released. Its bound, the reach of the view's traces: `sessionFields.test.ts`.
// Mutant: `|| fieldsHoldFirstImage(rt)` dropped from `viewLoading`, red: the first image released with the build under way.
import { nothing } from '../../../../sdk-core/src/runtime/nothing.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { VoxelKernel } from '../../../../sdk-core/src/lighting/distanceFieldGpu.ts'
import { createRuntimeFields } from '../../lighting/distanceField/runtime/runtimeFields.ts'
import {
  dropping,
  root,
  settle,
  tasksIn,
  treeOf,
} from '../../lighting/distanceField/runtime/runtimeFields.fixture.ts'
import { followFirstImage } from './firstImage.ts'
import { settledRt } from './hold.fixture.ts'

test('a field asked before the first image is in when the first image is released', async () => {
  const rt = settledRt()
  Object.assign(rt.run, { initialLoad: true, imageWithheld: true })
  // The loop's frame clock and the diagnostic the opening is said on.
  Object.assign(rt, { clock: { narrow: () => {}, widen: () => {} } })
  const said: string[] = []
  Object.assign(rt.diag, { engineDiagnostic: (name: string) => said.push(name) })
  // Every other part of the view loaded: its measure lands when the test lets it.
  const lands: (() => void)[] = []
  const held: VoxelKernel = (job, land) =>
    new Promise((done) => lands.push(() => done(dropping(job, land))))
  const fields = createRuntimeFields(() => held, tasksIn(), assert.ifError, nothing)
  const mesh = root(treeOf(1))
  Object.assign(rt.layout, { selectionRoots: [mesh] })
  // At the load's pace while the first image is not shown (`VoxelPace.loading`).
  const pace = { loading: () => rt.run.initialLoad }
  Object.assign(rt, { runtimeFields: { fields, pace } })
  fields.fieldOf(mesh)
  await settle()
  followFirstImage(rt)
  assert.deepEqual(
    [rt.run.initialLoad, rt.run.imageWithheld, said],
    [true, true, []],
    'withheld while its field builds',
  )
  lands.shift()!()
  await settle()
  followFirstImage(rt)
  assert.deepEqual(
    [rt.run.initialLoad, rt.run.imageWithheld, said],
    [false, false, ['first-image']],
  )
  assert.ok(fields.fieldOf(mesh), 'its field in')
})
