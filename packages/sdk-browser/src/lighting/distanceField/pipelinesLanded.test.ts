// The global field's passes are started ahead (`startDistanceFieldPrograms`) and swapped in (`GlobalPipelines.swapped`): the
// session's first image waits for them, as for every program swapped in (`askedWhileLoading`); an image drawn after it while they
// compile is drawn without the field, no frame waiting for them, and their landing draws the view again (`programLanded`) — once,
// however many images were drawn meanwhile —, a page's read waiting for it (`swapsSettled`). Red before: nothing followed them, so a
// view that came to rest while they compiled kept an image the field never reached — no indirect light, no marched reflection — till
// the camera moved (#1599).
// Mutant: `pipelines.swapped(gate)` read as `pipelines.ready` in `scene.ts`: nothing followed, a page's read finds nothing to wait for.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { noteFirstImage, pipelinesCompiling, swapsSettled } from '../deferred/compileLedger.ts'
import { disposeDistanceFields, encodeDistanceFields } from './frame.ts'
import { rig } from './frameRig.fixture.ts'
import { globalPipelinesOf } from './globalPipelines.ts'

test("the global field's passes landing draw the view again, once; no frame waits for them, a page's read does", async (t) => {
  const seen = rig(1)
  t.after(() => disposeDistanceFields(seen.rt))
  const { device } = seen.gpu
  // The session showed its first image, which alone waits for what is swapped in.
  noteFirstImage(device)
  const cam = { eye: [0, 0, 0] } as unknown as EngineCamera
  for (let k = 0; k < 3; k++) {
    const encoder = device.createCommandEncoder()
    assert.equal(encodeDistanceFields(seen.rt, device, encoder, cam, undefined), false)
  }
  assert.equal(globalPipelinesOf(device).ready, false, 'the passes compile')
  assert.equal(seen.rt.distanceFields?.scene.meshes.count, 0, 'nothing placed meanwhile')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  const landing = swapsSettled(device)
  assert.ok(landing, "a page's read waits for them")
  assert.deepEqual(seen.told, [], 'not landed yet')
  await landing
  assert.equal(globalPipelinesOf(device).ready, true)
  assert.deepEqual(seen.told, [CAUSE.programLanded], 'their landing draws the view again, once')
  await seen.image()
  assert.equal(seen.rt.distanceFields?.scene.meshes.count, 1, 'the image it draws places the field')
  assert.deepEqual(seen.told, [CAUSE.programLanded], 'nothing more told')
})
