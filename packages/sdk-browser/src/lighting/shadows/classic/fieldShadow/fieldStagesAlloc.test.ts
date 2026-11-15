// The classic field shadow's two stages, asked at each image once they are made, are found with
// nothing allocated (`stagesOf`): they are asked of the device apart, once (`askStages`), whose
// closures that tell a refusal read the runtime — where they sat in the image's call, which put the
// runtime in a context made at every image, 40 bytes. Measured as the optimiser compiles it, escape
// analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an object made an
// image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { stagesOf } from './fieldShadow.ts'
import type { FieldKit } from './fieldShadowKit.ts'

test('an image that asks for the field shadow’s stages once they are made allocates nothing', () => {
  const pipeline = {} as GPUComputePipeline
  const stage = { get: () => pipeline }
  const kit = { trace: stage, upsample: stage } as unknown as FieldKit
  const device = {} as GPUDevice
  const rt = {} as WebgpuPagesRuntime
  assert.equal(stagesOf(kit, device, rt), pipeline, 'both stages compiled')
  let other = 0
  const bytes = grown(() => {
    if (stagesOf(kit, device, rt) !== pipeline) other++
  }, [stagesOf])
  assert.equal(other, 0, 'the stages at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
