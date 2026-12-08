// Why a drawn image is named (`drawnBecause`, `hold.ts`): the image after a change that confirms
// it, one whose last two images' work differed, and a camera's move — named before the work its
// move owes itself, never for a view setting, counted since the view's last image drawn.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { establishedRt, keptImage } from './hold.fixture.ts'
import { holdFrame } from './holdFrame.fixture.ts'
import { unsettledReasons } from './unsettled.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

installGpuGlobals()

test('an image after a change, kept once, confirms it; one whose last two images’ work differed is unstable', () => {
  const { rt, device } = establishedRt()
  rt.run.gate.resourcesChanged(CAUSE.pageLanded)
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'resources')
  keptImage(rt)
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'confirming', 'the revisions moved since the keep before')
  // The image kept next draws one call more: no revision moved, its work did.
  rt.run.gpuDrawCalls++
  keptImage(rt)
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'unstable', 'the last two images’ work differed')
})

/** The frame entry's read of the camera (`viewChanged`), moved `step` along its view's x first, at
 *  the quality threshold `error`. */
function seeCamera(rt: WebgpuPagesRuntime, step = 0, error = 1) {
  const { gate } = rt.run
  gate.cam.view[12] += step
  gate.viewChanged(gate.cam, [4, 4], error)
}

test('a camera that moves draws its image for the view, the cut it moves owed by it all the same', () => {
  const { rt, device } = establishedRt((made) => seeCamera(made))
  // The camera moved, and the cut was taken under the camera before it (`cutMoving`).
  seeCamera(rt, 1)
  rt.run.cutPosesHeld = false
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'view', 'the view moved: the cause, before the cut it moves')
  assert.ok(
    unsettledReasons(rt.run.imageAsked.unsettled).includes('cutMoving'),
    'its cut owed all the same',
  )
  // The camera stands again: the cut still read under the last pose is the work drawn for.
  keptImage(rt)
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'cutMoving', 'a view that stands, its cut still moving')
})

test('a camera that stood since the image drawn before names its cut, though that image was never kept', () => {
  const { rt, device } = establishedRt((made) => seeCamera(made))
  // The camera moves while the textures converge: its image is drawn, never kept (`keepWebgpuFrame`).
  rt.run.textureConverging = true
  seeCamera(rt, 1)
  rt.run.cutPosesHeld = false
  assert.equal(holdFrame(rt, device), false)
  keptImage(rt)
  // The camera stands, the textures converged: only the cut taken under its last pose is owed.
  rt.run.textureConverging = false
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'cutMoving', 'the camera stood since the image drawn before')
})

test('a camera that moves names the view before its cut alone: before no other work owed, and no view setting is its move', () => {
  const { rt, device } = establishedRt((made) => seeCamera(made))
  // The camera moves while a capture is asked: the first work owed names the image, as standing.
  Object.assign(rt.capture, { capturePending: true })
  seeCamera(rt, 1)
  rt.run.cutPosesHeld = false
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'capturePending', 'work the move does not make itself')
  keptImage(rt)
  Object.assign(rt.capture, { capturePending: false })
  holdFrame(rt, device)
  keptImage(rt)
  // The quality threshold moves, the camera stands: its view revision moved, never the camera.
  seeCamera(rt, 0, 2)
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'cutMoving', 'a view setting is no camera move')
})

test('a camera that orbits a scene still loading names the view before the cut it streams', () => {
  const { rt, device } = establishedRt((made) => seeCamera(made))
  seeCamera(rt, 1)
  // The cut taken under the pose before, its readback late, its pages awaited and streaming.
  Object.assign(rt.run, { cutPosesHeld: false, gpuMetricsReady: false })
  rt.services.cutPending.count = 2
  Object.assign(rt.services.residency, { busy: true })
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'view', 'the orbit, before the work its cut owes')
})

test('a quality threshold that moves alone draws for the view revision, the camera standing', () => {
  const { rt, device } = establishedRt((made) => seeCamera(made))
  seeCamera(rt, 0, 2)
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'view', 'a view setting: the revision that moved')
  assert.equal(rt.run.gate.hold.cameraMoving, false, 'never a camera move')
})
