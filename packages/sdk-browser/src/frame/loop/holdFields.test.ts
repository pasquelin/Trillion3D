// A mesh made at run time has its distance field built a chunk an image the page submits once the first image is shown
// (`VoxelPace.turn`): a quiet view is drawn while a build is queued or under way — held, it would submit no image and stall the build for
// good, its held image one whose traces never meet the mesh —, then held once the build ended (#1598). Before the first image a build
// waits for no image (`VoxelPace.loading`): no view is drawn for it, which would only take the device from it (#1599).
// Mutants, each red: the `fieldsBuilding` bit left out of `loadMask` (the view is held with the build under way); `&&
// !runtime.pace.loading()` dropped (a view drawn for a build before the first image).
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdWebgpuFrame } from './hold.ts'
import { unsettledMask, unsettledReasons } from './unsettled.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { drawFinalImage } from './hold.fixture.ts'
import { quietRt } from './holdFrame.fixture.ts'

installGpuGlobals()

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

test('a quiet main view is drawn while copies of a refined mesh wait, a view aside is not', () => {
  const rt = quietRt()
  const meshes = { refining: true }
  Object.assign(rt, { distanceFields: { scene: { meshes } } })
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['fieldsBuilding'])
  const { active } = rt.views
  rt.views.active = { ...active }
  assert.equal(unsettledMask(rt), 0, 'the field follows the main view')
  rt.views.active = active
  meshes.refining = false
  assert.equal(unsettledMask(rt), 0, 'all composited')
})
