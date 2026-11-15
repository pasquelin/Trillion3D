// The suns' meshes listed for the cards at each image allocate nothing once their resources are made
// (`encodeMeshShadow`): the suns, their bounds and grids, the view's shape, the passes' groups, their
// dynamic offsets and the group the shadow pass reads are records the state holds, written in place —
// where each image made the suns' list, their bounds and tuples, the sides, the shapes, three bind
// groups, the offsets and a group of the lists. No context is made for the closures that make the
// store and the view, which read the calls' arguments (64 bytes each an image); a sun's bounds are
// made again only once it or the reach moved; and the parameters' words worked out of no small
// integer are written where they are worked, none boxed at a call; a sun's squared length is the
// shared helper's, a number back (`lengthSqVector3`), and its direction made unit where the reads see
// a sun's direction alone (`towardSun`): the shared vector helpers' reads are any caller's, each
// double boxed; a volume's tiles are worked
// where they are written, handed no radius (`shadowTileSide`), where a radius crossed calls, and the
// cones' radius is the shared rule's, a number back (`largestAxisScale`); every word of a sun's
// parameters is written where it is worked out or read, four at a time by the shared writer
// (`putVec4`) and the eye split by the shared rule (`writeSplitDouble`), a tile side handed back as
// a 32-bit integer, and the snap texels worked as one only once their resolution or the device
// moves — a number handed to or back from a call left in place is boxed, a whole one too: 64 bytes
// an image with two suns. The lighting's call of the lists
// (`meshShadowOf`) hands them the volume the state holds and hands its passes the state's record of
// the lists and their program, both written in place — where each image made the volume and the
// record, 48 bytes; the record of the shadows through the distance fields it is part of
// (`fieldShadowsOf`) is held the same way, but is not measured here: the masks it names are asked of
// the held sets (`ensureFieldShadowMasks`, `ensureSet`), whose ask makes its key and options at each
// call. Measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first): the image's writes and commands dropped, an object made
// an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { SurfaceCacheSettings } from '../../../../../sdk-core/src/contracts/surfaceCacheOptions.ts'
import { trackSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { pipelinesSettled } from '../../deferred/compileLedger.ts'
import { sceneLayoutEntries } from '../../distanceField/sceneBindings.ts'
import { resourcesOn } from '../../rays/meshTrace/bindResources.fixture.ts'
import { fieldShadowMeshKernel } from './kernels.ts'
import { createMeshShadowState, encodeMeshShadow } from './meshShadow.ts'
import { createSurfaceLighting, meshShadowOf, type LightingInputs } from './surfaceLighting.ts'

const LIMITS = {
  maxStorageBuffersPerShaderStage: 64,
  maxStorageTexturesPerShaderStage: 64,
  maxSampledTexturesPerShaderStage: 64,
  maxBindGroups: 8,
  maxBindingsPerBindGroup: 1000,
  maxUniformBuffersPerShaderStage: 32,
}

/** A session of two suns over four meshes with fields, on a fake device. */
function sunsOverMeshes() {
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
  return { device, rt }
}

const options = { surfaceCacheDirectLightingMeshSdfShadowRayBias: 1 }

/** Images of `image` until the programs it asks are compiled and the lists' resources made, on the fake device. */
async function settle(device: GPUDevice, image: (encoder: GPUCommandEncoder) => unknown) {
  for (;;) {
    image(device.createCommandEncoder())
    const pending = pipelinesSettled(device)
    if (!pending) return
    await pending
  }
}

/** An encoder whose commands are dropped, `device`'s writes dropped too: the images measured. */
function droppedEncoder(device: GPUDevice) {
  device.queue.writeBuffer = () => {}
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    setViewport() {},
    dispatchWorkgroups() {},
    drawIndirect() {},
    end() {},
  }
  return {
    beginComputePass: () => pass,
    beginRenderPass: () => pass,
    clearBuffer() {},
    copyBufferToBuffer() {},
  } as unknown as GPUCommandEncoder
}

test('an image that lists the suns’ meshes again allocates nothing', async () => {
  const { device, rt } = sunsOverMeshes()
  const state = createMeshShadowState()
  const volume = { eye: [1, 2, 3], reach: 4000 }
  const encode = (encoder: GPUCommandEncoder) =>
    encodeMeshShadow(state, rt, device, encoder, options, volume)
  await settle(device, encode)
  const lists = encode(device.createCommandEncoder())
  assert.ok(lists, 'the suns’ lists are made')
  assert.equal(lists.identity[0], state.store!.params, 'the group names the store')
  const encoder = droppedEncoder(device)
  let other = 0
  const bytes = grown(() => {
    if (encode(encoder) !== lists) other++
  }, [encodeMeshShadow])
  assert.equal(other, 0, 'the same group at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})

test('an image whose cards are lit through the suns’ meshes hands its passes the held lists: it allocates nothing', async () => {
  const { device, rt } = sunsOverMeshes()
  const state = createSurfaceLighting()
  const kernel = fieldShadowMeshKernel(device, 'grey')
  const settings = options as SurfaceCacheSettings
  const inputs = { image: { eye: [1, 2, 3] }, meshReach: 4000 } as unknown as LightingInputs
  const image = (encoder: GPUCommandEncoder) =>
    meshShadowOf(state, rt, device, encoder, settings, kernel, inputs)
  await settle(device, image)
  const mesh = image(device.createCommandEncoder())
  assert.ok(mesh, 'the suns’ lists are made and their program compiled')
  assert.equal(mesh.lists, state.meshShadow.group, 'the passes read the state’s group')
  const encoder = droppedEncoder(device)
  let other = 0
  const bytes = grown(() => {
    if (image(encoder) !== mesh) other++
  }, [meshShadowOf, encodeMeshShadow])
  assert.equal(other, 0, 'the same record at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
