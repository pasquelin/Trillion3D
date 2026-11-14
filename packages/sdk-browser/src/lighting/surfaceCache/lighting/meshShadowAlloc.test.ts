// The suns' meshes listed for the cards at each image allocate nothing once their resources are made
// (`encodeMeshShadow`): the suns, their bounds and grids, the view's shape, the passes' groups, their
// dynamic offsets and the group the shadow pass reads are records the state holds, written in place —
// where each image made the suns' list, their bounds and tuples, the sides, the shapes, three bind
// groups, the offsets and a group of the lists. No context is made for the closures that make the
// store and the view, which read the calls' arguments (64 bytes each an image); a sun's bounds are
// made again only once it or the reach moved; and the parameters' words worked out of no small
// integer are written where they are worked, none boxed at a call; a sun's length is compared, and
// its direction made unit, where the reads see a sun's direction alone (`castingSun`, `towardSun`):
// the shared vector helpers' reads are any caller's, each double boxed; and the cones' radius and a
// volume's tiles are worked where they are written, handed no radius (`writeConeRadius`,
// `shadowTileSide`), where a radius and the rows' lengths crossed calls; every word of a sun's
// parameters is written where it is worked out or read, the calls handed records and word indices
// alone, a tile side handed back as a 32-bit integer, and the snap texels worked as one only once
// their resolution or the device moves — a number handed to or back from a call left in place is
// boxed, a whole one too: 64 bytes an image with two suns. Measured as the optimiser compiles it,
// escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): the
// image's writes and commands dropped, an object made an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { trackSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { pipelinesSettled } from '../../deferred/compileLedger.ts'
import { sceneLayoutEntries } from '../../distanceField/sceneBindings.ts'
import { resourcesOn } from '../../rays/meshTrace/bindResources.fixture.ts'
import { createMeshShadowState, encodeMeshShadow } from './meshShadow.ts'

const LIMITS = {
  maxStorageBuffersPerShaderStage: 64,
  maxStorageTexturesPerShaderStage: 64,
  maxSampledTexturesPerShaderStage: 64,
  maxBindGroups: 8,
  maxBindingsPerBindGroup: 1000,
  maxUniformBuffersPerShaderStage: 32,
}

test('an image that lists the suns’ meshes again allocates nothing', async () => {
  const gpu = fakeDevice({ limits: LIMITS })
  const device = gpu.device as unknown as GPUDevice
  const resources = resourcesOn(device)
  const objects = {
    count: 4,
    generation: 1,
    bindEntries: (first: number) => resources(sceneLayoutEntries(first)),
  }
  const sun = (direction: number[]) => ({ clipmap: { light: { shadow: {}, direction } } })
  const rt = {
    context: trackSettings({}),
    run: { frame: 0 },
    views: { mainImages: 0 },
    distanceFields: { scene: { meshes: objects } },
    lights: { vsm: { plan: { projected: [sun([0.3, -1, 0.2]), sun([-0.5, -1, 0])] } } },
  } as unknown as WebgpuPagesRuntime
  const state = createMeshShadowState()
  const volume = { eye: [1, 2, 3], reach: 4000 }
  const options = { surfaceCacheDirectLightingMeshSdfShadowRayBias: 1 }
  const encode = (encoder: GPUCommandEncoder) =>
    encodeMeshShadow(state, rt, device, encoder, options, volume)
  // The programs compiled and the lists' resources made, on the fake device.
  for (;;) {
    encode(device.createCommandEncoder())
    const pending = pipelinesSettled(device)
    if (!pending) break
    await pending
  }
  const lists = encode(device.createCommandEncoder())
  assert.ok(lists, 'the suns’ lists are made')
  assert.equal(lists.identity[0], state.store!.params, 'the group names the store')
  // The images measured, their writes and commands dropped.
  device.queue.writeBuffer = () => {}
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    setViewport() {},
    dispatchWorkgroups() {},
    drawIndirect() {},
    end() {},
  }
  const encoder = {
    beginComputePass: () => pass,
    beginRenderPass: () => pass,
    clearBuffer() {},
    copyBufferToBuffer() {},
  } as unknown as GPUCommandEncoder
  let other = 0
  const bytes = grown(() => {
    if (encode(encoder) !== lists) other++
  }, [encodeMeshShadow])
  assert.equal(other, 0, 'the same group at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
