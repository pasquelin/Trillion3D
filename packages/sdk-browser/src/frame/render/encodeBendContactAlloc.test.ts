// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { encodeBendContactShadows } from './encodeBendContact.ts'
import { bendScene } from './encodeBendContact.fixture.ts'

// An image's contact shadow marches are planned allocating nothing once the image's array stands:
// the lights marched are written into one pool, a local light slid into its place by distance, a
// march's inputs, the ranks' words and the clears are the array's or the frame's own — where each
// image made a record a light with spread copies, the sorted and sliced lists, the ranks' list and
// words, a pass descriptor a layer and a march's inputs a light.
test("an image's contact shadow marches are planned allocating nothing", () => {
  const scene = bendScene(3)
  scene.hold()
  try {
    const { rt, device, encoder, cam } = scene
    assert.equal(encodeBendContactShadows(rt, device, encoder, cam), 3)
    // The queue's writes and the passes are the device's to record: the measure is of the plan.
    device.queue.writeBuffer = () => {}
    const quiet = { end() {} }
    const still = { beginRenderPass: () => quiet } as unknown as GPUCommandEncoder
    scene.marched.push = () => 0
    let other = 0
    const bytes = grown(() => {
      if (encodeBendContactShadows(rt, device, still, cam) !== 3) other++
    }, [encodeBendContactShadows])
    assert.equal(other, 0, 'three marched at every image')
    assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  } finally {
    scene.restore()
  }
})
