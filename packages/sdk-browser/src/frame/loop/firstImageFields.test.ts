// The session's first image waits for no field of the meshes made at run time (`viewLoading`): a world of blocks showed nothing for
// 7 s while they built. The scene is shown at once, its traces meeting each mesh as its field lands; the builds asked before that image
// keep the load's pace till they end (`../../lighting/distanceField/runtime/sessionFields.ts`).
// Mutant: `fieldsHoldFirstImage(rt)` back in `viewLoading`, red: the first image withheld while the build is under way.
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

test('the first image is released while a field asked before it builds, which lands after it', async () => {
  const rt = settledRt()
  Object.assign(rt.run, { initialLoad: true, imageWithheld: true })
  // The loop's frame clock and the diagnostic the opening is said on.
  Object.assign(rt, { clock: { narrow: () => {}, widen: () => {} } })
  const said: string[] = []
  Object.assign(rt.diag, { engineDiagnostic: (name: string) => said.push(name) })
  const lands: (() => void)[] = []
  const held: VoxelKernel = (job, land) =>
    new Promise((done) => lands.push(() => done(dropping(job, land))))
  const fields = createRuntimeFields(() => held, tasksIn(), assert.ifError, nothing)
  const mesh = root(treeOf(1))
  Object.assign(rt.layout, { selectionRoots: [mesh] })
  const pace = { loading: () => rt.run.initialLoad }
  Object.assign(rt, { runtimeFields: { fields, pace } })
  fields.fieldOf(mesh)
  await settle()
  followFirstImage(rt)
  assert.deepEqual(
    [rt.run.initialLoad, rt.run.imageWithheld, said],
    [false, false, ['first-image']],
    'shown while its field builds',
  )
  assert.equal(fields.building, true)
  lands.shift()!()
  await settle()
  assert.ok(fields.fieldOf(mesh), 'its field in, after the first image')
})
