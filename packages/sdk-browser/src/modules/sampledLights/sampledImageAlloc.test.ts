// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { SAMPLED_LIGHTS_RULES } from '../../../../sdk-core/src/contracts/sampledLightsOptions.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { FULL_CONTRACT } from '../../lighting/deferred/contractCuts.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { createSampledLights, type SampledLightsInputs } from './sampledLights.ts'

// An image of the sampled lighting — the surfaces' tiles, the draw of their lights, the maps', the
// screen's and the distance field's traces, the hash, the shading and the filters, in one phase or
// split around the shadow maps — is encoded allocating nothing once the view's groups stand: its
// geometry, its uniform's words and image, its passes' context, each group's names and the records
// the next passes read are the view's, written over in place; the sampling's family is found by
// number. Where each image made the geometry and its key's text, the family's label from a copy of
// the key, the lists of stages it waited for, the uniform's buffer and its views, the context, a
// list of names and a closure a group, the compaction's groups and the record of its samples:
// some 170 objects a layer. Measured as the optimiser compiles it, escape analysis off.

const IDENTITY = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])

/** A kit on a device whose programs compile, a view's state for each way an image is encoded, and
 *  the inputs of an image over a 64 × 32 view, its traces all on. */
async function litView() {
  const { device } = fakeDevice()
  // The groups are counted, not checked: what they bind is the device's to check, elsewhere.
  let groups = 0
  device.createBindGroup = () => (groups++, {}) as GPUBindGroup
  const kit = createSampledLights(device, (error) => {
    throw error
  })
  const buffer = (size = 256) =>
    device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC })
  const view = () =>
    device
      .createTexture({ size: [64, 32], format: 'r32uint', usage: GPUTextureUsage.TEXTURE_BINDING })
      .createView()
  const stores = [view(), view()] as const
  const views = [view(), view(), view()]
  const inputs: SampledLightsInputs = {
    surface: {
      stores: () => stores,
      views: () => views,
      subsurfaceView: view(),
      lobesView: view(),
    },
    depth: view(),
    view: buffer(),
    lights: buffer(),
    tiles: buffer(),
    sunRanks: buffer(),
    toonTables: buffer(),
    lightFunction: view(),
    texturedRects: false,
    noise: view(),
    vectors: view(),
    previousViewProjection: IDENTITY,
    reflection: {} as GPUBindGroup,
    field: { readEntries: () => [], readGeneration: 1 },
    power: buffer(64),
    image: 1,
    classicShadows: false,
    vsm: {
      pageTable: buffer(),
      projectionData: buffer(),
      uniforms: buffer(),
      pool: buffer(),
      view: buffer(),
    },
    key: { ...FULL_CONTRACT, profileless: true },
    stochasticClosures: false,
    settings: resolveSettings(SAMPLED_LIGHTS_RULES, {
      sampledLights: true,
      sampledLightsShadowMethod: 'virtualShadowMap',
    }),
    input: 'surface',
    width: 64,
    height: 32,
    frame: 1,
    lightCount: 8,
    liveLights: 4,
  }
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups() {},
    dispatchWorkgroupsIndirect() {},
    end() {},
  }
  const encoder = {
    beginComputePass: () => pass,
    copyBufferToBuffer() {},
    clearBuffer() {},
  } as unknown as GPUCommandEncoder
  const whole = kit.newState(),
    split = kit.newState()
  /** Image `i`: one view encoded in one phase, the other in its samples phase then its traces;
   *  whether both were. */
  const image = (i: number) => {
    inputs.image = inputs.frame = i
    const all = kit.encode(whole, encoder, inputs, 'all')
    const samples = kit.encode(split, encoder, inputs, 'samples')
    return !!all && !!samples && !!kit.encode(split, encoder, inputs, 'traces')
  }
  // The first images ask the programs, the sampling's family's among them.
  for (let i = 2; i < 6 && !image(i); i++) await pipelinesSettled(device)
  return { device, kit, image, groups: () => groups }
}

// Fails where an image makes its geometry, its context, a list of names or a closure a group, the
// uniform's buffer or the record of its samples again.
test('an image of the sampled lighting is encoded allocating nothing once its groups stand', async () => {
  const { device, kit, image, groups } = await litView()
  assert.equal(image(10), true, 'both views encoded, their resources and groups made')
  const made = groups()
  // The queue's writes are the device's to record: the measure is of the image's own work.
  device.queue.writeBuffer = () => {}
  let other = 0
  const bytes = grown(
    (i) => {
      if (!image(11 + i)) other++
    },
    [kit.encode],
  )
  assert.equal(other, 0, 'both views encoded at every image')
  assert.equal(groups(), made, 'no group made again')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
