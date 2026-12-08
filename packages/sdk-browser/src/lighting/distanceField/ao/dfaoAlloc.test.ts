// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../../math/src/matrix/matrix4.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { resolveSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import {
  FIELD_SKY_OCCLUSION_RULES,
  resolveFieldSkyOcclusion,
} from '../../../../../sdk-core/src/contracts/fieldSkyOcclusionOptions.ts'
import { NO_GATE, pipelinesSettled } from '../../deferred/compileLedger.ts'
import type { HizDepth } from '../../../visibility/hiz/gpu/types.ts'
import { createNoFieldRead } from '../view.ts'
import { sceneBindEntries } from '../sceneBindings.ts'
import { encodeFieldSkyOcclusion, type DfaoInputs } from './frame.ts'
import type { DfaoState } from './state.ts'
import type { DfaoImage } from './params.ts'

// An image of the field-sky occlusion — the global field's cones and the meshes' own, their
// tiles listed, the history and the pack — is encoded allocating nothing once its view and groups
// stand: its uniform worked out into held records (the eye's frame, the cones' directions, the grid,
// the tiles, the jitter, the frustum's planes walked by index), its programs asked by name with no
// key made, its groups found by an identity written in place, its passes handed their numbers —
// where each image made the passes' records, a closure, lists, an iterator, the sources spread and
// the pack group's name.

/** The inputs of an image of 64 × 48 pixels on `device`: its targets, the global field of none, one
 *  mesh's field, every resource made by the kit in the kinds the groups' layouts name. */
function inputsOf(device: GPUDevice): DfaoInputs {
  const texture = (format: GPUTextureFormat, layers = 1, dimension: GPUTextureDimension = '2d') =>
    device
      .createTexture({
        size: [4, 4, layers],
        format,
        dimension,
        usage: GPUTextureUsage.TEXTURE_BINDING,
      })
      .createView(
        dimension === '3d' ? { dimension: '3d' } : layers > 1 ? { dimension: '2d-array' } : {},
      )
  const buffer = (usage: GPUBufferUsageFlags) => device.createBuffer({ size: 4096, usage })
  const uniform = () => buffer(GPUBufferUsage.UNIFORM)
  const storage = () => buffer(GPUBufferUsage.STORAGE)
  const atlas = {
    sceneBuffer: uniform(),
    records: { assets: storage(), table: storage() },
    brickView: texture('r16float', 4, '3d'),
    sampler: device.createSampler({ magFilter: 'linear', minFilter: 'linear' }),
  }
  const placed = { bounds: storage(), data: storage() }
  const objects = {
    count: 1,
    generation: 1,
    bindEntries: (first: number) => sceneBindEntries(first, atlas as never, placed as never),
  }
  const image: DfaoImage = {
    view: [64, 48],
    extent: [64, 48],
    viewProjection: IDENTITY_MATRIX4.slice(),
    previousViewProjection: IDENTITY_MATRIX4.slice(),
    world: IDENTITY_MATRIX4.slice(),
    projection: IDENTITY_MATRIX4.slice(),
    near: 0.1,
    far: 100,
    perspective: true,
    frame: 0,
    temporalIndex: 0,
    velocity: false,
  }
  return {
    depth: {
      resources: [texture('r32float', 2), texture('r32uint', 2), { buffer: uniform() }],
    } as unknown as HizDepth,
    surfaceNormals: texture('rgba16float'),
    vectors: undefined,
    field: createNoFieldRead(device),
    objects,
    settings: resolveFieldSkyOcclusion(resolveSettings(FIELD_SKY_OCCLUSION_RULES, {})),
    image,
    distances: { object: 100, global: 1000 },
    historyCut: false,
  }
}

/** An encoder whose passes do nothing. */
function idleEncoder() {
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups() {},
    dispatchWorkgroupsIndirect() {},
    setViewport() {},
    setVertexBuffer() {},
    setIndexBuffer() {},
    drawIndexedIndirect() {},
    drawIndirect() {},
    end() {},
  }
  return {
    beginComputePass: () => pass,
    beginRenderPass: () => pass,
    clearBuffer() {},
  } as unknown as GPUCommandEncoder
}

test('an image of the field-sky occlusion is encoded allocating nothing once its view and groups stand', async () => {
  const { device } = fakeDevice()
  const state: DfaoState = { view: undefined, why: undefined, gate: NO_GATE }
  const inputs = inputsOf(device)
  const encoder = idleEncoder()
  const image = inputs.image as { frame: number; temporalIndex: number }
  const draw = (frame: number) => {
    image.frame = frame
    image.temporalIndex = frame & 3
    return encodeFieldSkyOcclusion(state, device, encoder, inputs)
  }
  assert.equal(inputs.settings.objects, true, 'the meshes traced at the default quality')
  draw(0) // asks the programs
  await pipelinesSettled(device)
  assert.ok(draw(1) && draw(2), 'drawn, both parities of the history made')
  // The queue's writes are the kit's to record: the measure is of the occlusion's own work.
  device.queue.writeBuffer = () => {}
  let other = 0
  const bytes = grown(
    (i) => {
      if (!draw(i)) other++
    },
    [encodeFieldSkyOcclusion],
  )
  assert.equal(other, 0, 'drawn at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
