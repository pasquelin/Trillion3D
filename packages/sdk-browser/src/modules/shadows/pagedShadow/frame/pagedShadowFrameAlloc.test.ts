// A frame of the shadow maps that draws is the frame scratch's own context, written again at each
// image (`pagedShadowFrameOf`), and the projection it holds for after the depth pyramid one record
// (`PagedShadowFrameScratch.holding`) — where each image made the context and the held pair. Measured as the
// optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`,
// imported first): an object made an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import type { PagedShadowFrame } from './pagedShadowProject.ts'
import { pagedShadowFrameOf } from './pagedShadowEncode.ts'

test('a frame that draws writes the scratch’s context again: it allocates nothing', () => {
  const frame = {
    pagedShadow: { res: { stats: {}, layout: { overdraw: false } } },
  } as unknown as PagedShadowFrame
  const rt = { views: { active: {} }, gpu: {} } as unknown as WebgpuPagesRuntime
  const cam = { projection: new Float64Array(16).fill(1) } as unknown as EngineCamera
  const device = {} as GPUDevice
  const encoder = { clearBuffer() {} } as unknown as GPUCommandEncoder
  const plan = { throttleReady: false } as unknown as PagedShadowFrame['plan']
  const made = pagedShadowFrameOf(frame, rt, device, encoder, cam, plan, 0.5)
  assert.equal(made, frame, 'the scratch’s own context')
  assert.deepEqual(
    [made.encoder, made.plan, made.strength, made.projection[0]],
    [encoder, plan, 0.5, 1],
  )
  let other = 0
  const bytes = grown(() => {
    if (pagedShadowFrameOf(frame, rt, device, encoder, cam, plan, 0.5) !== frame) other++
  }, [pagedShadowFrameOf])
  assert.equal(other, 0, 'the same context at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
