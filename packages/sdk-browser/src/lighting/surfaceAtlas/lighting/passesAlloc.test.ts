// The lighting's passes of an image that moves no resource allocate nothing (`passes.ts`): what each group names is a list the
// module holds, written in place, and its entries a function made once — where each image made every group's list, its
// entries' closure and the context it read, the lists of the splices and of the later groups, a dispatch's grid, and a closure
// to bind the later groups. The image's programs are the engine's, compiled on the fake device (the context, the direct light
// with its shadows through the distance fields, the radiosity through the global field), each group made once at the first
// image; the bind groups are the test's own, which are not what is measured. Measured as the optimiser compiles it, escape
// analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an object made an image weighs sixteen
// bytes at least.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { pipelinesSettled } from '../../deferred/compileLedger.ts'
import { fieldShadowKernels, fixedKernels, shapedKernels } from './kernels.ts'
import {
  contextPasses,
  directPasses,
  radiosityPasses,
  shadowPasses,
  type Encoding,
} from './passes.ts'

const LIMITS = {
  maxStorageBuffersPerShaderStage: 64,
  maxStorageTexturesPerShaderStage: 64,
  maxSampledTexturesPerShaderStage: 64,
  maxBindGroups: 8,
  maxBindingsPerBindGroup: 1000,
  maxUniformBuffersPerShaderStage: 32,
}

/** A resource of the test, one object a name. */
const named = (names: readonly string[]) =>
  Object.fromEntries(names.map((name) => [name, { name }])) as Record<string, object>

test('an image whose lighting moves no resource encodes its passes allocating nothing', async () => {
  const device = fakeDevice({ limits: LIMITS }).device as unknown as GPUDevice
  const fixed = fixedKernels(device, 'grey', WORD_LIGHT_FORMAT)
  const shaped = shapedKernels(device, 8, false, WORD_LIGHT_FORMAT)
  const field = fieldShadowKernels(device, 'grey')
  for (;;) {
    const pending = pipelinesSettled(device)
    if (!pending) break
    await pending
  }
  let made = 0
  Object.assign(device, {
    createBindGroup: () => ({ made: made++ }),
  })
  let commands = 0
  const pass = {
    setPipeline() {
      commands++
    },
    setBindGroup() {},
    dispatchWorkgroups() {},
    dispatchWorkgroupsIndirect() {},
  }
  const e = {
    pass,
    resources: named([
      'params',
      'context',
      'pageArgs',
      'standIn',
      'feedbackStandIn',
      'culledLightTiles',
      'compactedLightTiles',
      'imprintTileLights',
      'imprintTileOffsets',
      'depthRanges',
      'filtered',
      'trace',
      'hits',
      'harmonics',
    ]),
    lightSlots: named(['counts', 'args']),
    slots: 8,
    atlases: {
      physical: named([
        'depth',
        'normal',
        'direct',
        'indirect',
        'final',
        'albedo',
        'emissive',
        'frames',
      ]),
      factors: {},
    },
    tables: {},
    inputs: {
      lights: {},
      sky: named(['cube', 'sampler', 'harmonics', 'params']),
      cloudShadow: { block: {}, maps: [{}, {}], sampler: {}, ao: {} },
      lightPattern: {},
      lightProfile: named(['view', 'sampler', 'rectView', 'rectSampler']),
      field: { readGeneration: 1, readEntries: () => [] },
    },
    hit: named(['instances', 'grid']),
    noise: {},
    fixed,
    shaped,
    width: 65535,
    pages: 4096,
    indirectTiles: 256,
    filtered: true,
    cullToTileDepthRange: true,
    field: { kernels: field, buffers: { masks: {}, traces: {} } },
    standalone: { passes: [], flags: {}, given: undefined },
  } as unknown as Encoding
  const image = () => {
    contextPasses(e)
    directPasses(e)
    radiosityPasses(e)
  }
  image()
  const groups = made
  assert.ok(groups > 10, `${groups} groups made at the first image`)
  assert.ok(commands > 20, `${commands} programs set: the passes encoded`)
  image()
  assert.equal(made, groups, 'no group made again where nothing moved')
  const bytes = grown(image, [contextPasses, directPasses, shadowPasses, radiosityPasses])
  assert.equal(made, groups, 'nor while measured')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
