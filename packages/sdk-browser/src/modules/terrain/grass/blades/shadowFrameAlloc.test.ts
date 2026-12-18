// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { followEyeAt } from './groundClipmap.ts'
import {
  encodeBladeShadowsAt,
  noteBladeShadows,
  releaseBladeShadowFrameView,
} from './shadowFrame.ts'
import { kit, ONE } from './shadowFrame.fixture.ts'

test("an image of the blades' shadows, the ground's windows stepping over the terrain, allocates nothing", async () => {
  // Quads of half a metre: the finest window's edge crosses the terrain as the eye walks, a texel
  // of the finest level at each image — the path a walk takes, made hot: a step a few images
  // apart runs in the lower tiers, which box their numbers, as a gust's draw does
  // (`scene/wind/gustsAlloc.test.ts`).
  const { device, rt, sown, image, res, sun } = await kit({}, true, 0.5)
  // The queue's writes and the pass's commands are the device's to record: the measure is the
  // shadows'.
  device.queue.writeBuffer = () => {}
  device.queue.writeTexture = () => {}
  const quiet = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups() {},
    dispatchWorkgroupsIndirect() {},
    end() {},
  }
  const encoder = {
    clearBuffer() {},
    beginComputePass: () => quiet,
  } as unknown as GPUCommandEncoder
  // The boxes told are kept, as the maps' list keeps what it reads: none made for the call.
  let told = 0
  ;(rt.lights as unknown as { changes: { worldChanged: () => void } }).changes.worldChanged = () =>
    void told++
  const eye = new Float64Array([69, 2, 10])
  sun.originWorld = eye
  // The image's varieties and the ground's heights, held as a frame holds them.
  const sowns = [sown],
    heights = [-3, 9] as const,
    ground = () => heights
  const frame = (k: number) => {
    eye[0] = 69.25 + 0.5 * (k & 7)
    followEyeAt(sown.ground, eye)
    noteBladeShadows(rt, eye, sowns, 1, ground, true, image, ONE)
    encodeBladeShadowsAt(rt, device, encoder, res)
  }
  for (let k = 0; k < 100; k++) frame(k)
  const bytes = grown(frame, [frame, noteBladeShadows, encodeBladeShadowsAt])
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
  assert.ok(told > 0, 'the windows told their strips')
  releaseBladeShadowFrameView(rt.gpu)
})
