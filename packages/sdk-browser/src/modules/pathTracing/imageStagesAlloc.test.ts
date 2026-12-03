// The error chain's mips of adaptive sampling and the normals' turn of the denoiser at every image (`imageStages.ts`): their groups
// kept by the tracer's resources, the image of the ping-pong and the level, their views made with the images and their block written
// in place — once each group is made, an image makes no group and no object, measured as the optimiser compiles it, escape analysis
// off, on a process of its own (`heapGrowth.fixture.ts`, imported first). They made a group, its views and the block's arrays each.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { encodeErrorMips, encodeNormalSpace } from './imageStages.ts'
import type { PathTracingGpu } from './gpuState.ts'
import type { PathTracingPipelines } from './pipelines.ts'

test('the error chain’s mips and the normals’ turn create nothing once their groups are made', () => {
  let groups = 0
  const device = {
    createBindGroup: () => (groups++, {}),
    queue: { writeBuffer() {} },
  } as unknown as GPUDevice
  const pass = { setPipeline() {}, setBindGroup() {}, dispatchWorkgroups() {}, end() {} }
  const encoder = { beginComputePass: () => pass } as unknown as GPUCommandEncoder
  // A pipeline made once, as the tracer's own is: a getter that made one at each call was the test's bytes.
  const pipeline = {}
  const ready = { get: () => pipeline }
  const pipelines = {
    error: ready,
    normal: ready,
    errorLayout: {},
    normalLayout: {},
  } as unknown as PathTracingPipelines
  const imageOf = () => ({ varianceLevels: [{}, {}, {}, {}, {}, {}, {}, {}, {}], normalView: {} })
  const gpu = {
    size: [256, 256],
    images: [imageOf(), imageOf()],
    errorLevels: Array.from({ length: 8 }, () => ({})),
    normalView: {},
    cameraNormalsView: {},
  } as unknown as PathTracingGpu
  const world = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 4, 5, 1])
  const image = (i: number) => {
    const parity = (i & 1) as 0 | 1
    encodeErrorMips(device, encoder, pipelines, gpu, parity)
    encodeNormalSpace(device, encoder, pipelines, gpu, parity, world)
  }
  image(0)
  image(1)
  const made = groups
  image(2)
  assert.equal(groups, made, 'kept')
  const bytes = grown(image, [image, encodeErrorMips, encodeNormalSpace]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
})
