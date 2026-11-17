// A view the sampled lighting lights, its kit on a fake device and the inputs of its images: for the
// tests of an image's encode (`sampledImageAlloc.test.ts`, `sampledImageReady.test.ts`).
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { SAMPLED_LIGHTS_RULES } from '../../../../sdk-core/src/contracts/sampledLightsOptions.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { FULL_CONTRACT } from '../../lighting/deferred/contractCuts.ts'
import { createSampledLights, type SampledLightsInputs } from './sampledLights.ts'

const IDENTITY = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])

/**
 * A kit on a device whose programs compile — but the kernel of entry point `held`, which compiles once
 * `land` is called —, a view's state for each way an image is encoded, and the inputs of an image over
 * a 64 × 32 view, its traces all on. `image(i)` encodes image `i` on one view in one phase and on the
 * other in its samples phase then its traces; whether both were. The groups made are counted, not
 * checked: what they bind is the device's to check, elsewhere. `told` keeps what the inputs' frame
 * gate is told.
 */
export function sampledView(held?: string) {
  const { device } = fakeDevice()
  let groups = 0
  device.createBindGroup = () => (groups++, {}) as GPUBindGroup
  let land = () => {}
  if (held) {
    const landed = new Promise<void>((resolve) => (land = resolve))
    const compile = device.createComputePipelineAsync.bind(device)
    device.createComputePipelineAsync = async (descriptor) => {
      if (descriptor.compute.entryPoint === held) await landed
      return compile(descriptor)
    }
  }
  const failed: unknown[] = []
  const kit = createSampledLights(device, (error) => void failed.push(error))
  // The frame gate a kernel swapped in after the session's first image tells its landing.
  const told: number[] = []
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
    lightPattern: view(),
    texturedRects: false,
    noise: view(),
    vectors: view(),
    previousViewProjection: IDENTITY,
    reflection: {} as GPUBindGroup,
    field: { readEntries: () => [], readGeneration: 1 },
    power: buffer(64),
    image: 1,
    classicShadows: false,
    pagedShadow: {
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
      sampledLightsShadowMethod: 'pagedShadowMap',
    }),
    input: 'surface',
    width: 64,
    height: 32,
    frame: 1,
    lightCount: 8,
    liveLights: 4,
    gate: { resourcesChanged: (cause) => void told.push(cause) },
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
  return { device, kit, image, land, failed, told, groups: () => groups }
}

