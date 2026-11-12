// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import {
  objectShadowReadResources,
  publishObjectShadowRead,
  releaseObjectShadowRead,
} from './objectShadowSelf.ts'
import { adopt, input, nextFrame, setup } from './objectShadowPublish.fixture.ts'

installGpuGlobals()

test('an image the depth pass publishes nothing in binds the stand-ins, the table held: the same each image, nothing allocated (#1576)', async () => {
  const s = setup('texture', 1)
  const view = (s.rt as unknown as { gpu: object }).gpu
  try {
    const items = input(2, () => 0)
    await adopt(s, items)
    assert.ok(
      publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items),
      'the view holds its table',
    )
    nextFrame(s)
    const standIn = objectShadowReadResources(s.rt, s.device)
    assert.ok(standIn?.atlas && standIn.packed, 'the stand-ins of a read that samples the atlas')
    const made = s.created.length
    let other = 0
    const bytes = grown(() => {
      nextFrame(s)
      if (objectShadowReadResources(s.rt, s.device) !== standIn) other++
    }, [objectShadowReadResources])
    assert.equal(other, 0, 'the same stand-ins each image')
    assert.equal(s.created.length, made, 'no table asked')
    assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  } finally {
    releaseObjectShadowRead(view)
  }
})
