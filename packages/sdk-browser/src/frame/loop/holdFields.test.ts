// A mesh made at run time has its distance field built a chunk an image the page submits once the first image is shown
// (`VoxelPace.turn`): a quiet view is drawn while a build is queued or under way — held, it would submit no image and stall the build for
// good, its held image one whose traces never meet the mesh —, then held once the build ended (#1598). Before the first image a build
// waits for no image (`VoxelPace.loading`): no view is drawn for it, which would only take the device from it (#1599).
// Mutants, each red: the `fieldsBuilding` bit left out of `loadMask` (the view is held with the build under way); `&&
// !runtime.pace.loading()` dropped (a view drawn for a build before the first image).
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdWebgpuFrame, keepWebgpuFrame } from './hold.ts'
import { unsettledMask, unsettledReasons } from './unsettled.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { drawFinalImage, settledRt } from './hold.fixture.ts'

installGpuGlobals()

/** A quiet view, two identical frames kept. */
function quietRt() {
  const rt = settledRt()
  Object.assign(rt.run, { diagnostic: 'beauty', textureConverging: false })
  for (let i = 0; i < 2; i++) {
    rt.run.frame++
    keepWebgpuFrame(rt)
  }
  return rt
}

test('a quiet view is drawn while a run-time mesh has its field built, and held once the build ended', () => {
  const rt = quietRt()
  const fields = { building: true }
  const pace = { loading: () => false }
  Object.assign(rt, { runtimeFields: { fields, pace } })
  const { device } = fakeDevice()
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['fieldsBuilding'])
  assert.equal(holdWebgpuFrame(rt, device), false, 'a build under way: drawn')
  fields.building = false
  assert.equal(unsettledMask(rt), 0)
  drawFinalImage(rt, device)
  assert.equal(holdWebgpuFrame(rt, device), true, 'built: held')
})

test('before the first image no view is drawn for a build: it waits for no image', () => {
  const rt = quietRt()
  const fields = { building: true }
  const pace = { loading: () => true }
  Object.assign(rt, { runtimeFields: { fields, pace } })
  assert.equal(unsettledMask(rt), 0, 'a build at the load’s pace')
  pace.loading = () => false
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['fieldsBuilding'], 'shown')
})
