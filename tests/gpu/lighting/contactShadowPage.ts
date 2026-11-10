/**
 * The contact shadows' ray on the GPU (`contactShadowWgsl`, the shipped block): a probe of each case
 * is a point on a floor seen by an orthographic camera looking down, a light of the engine's own light
 * store and buffer, folded with the case's view settings (`contactGi`, `writeContactShadow`), the view's
 * uniform as the deferred view writes it (`writeContactShadows`), a depth image drawn by a render pass
 * — the floor at the height 0, a platform of the case's height from x = 0 on —, the surface flags of
 * the pixels and the thin subsurface target. One thread a probe writes `contactShadow`'s f32.
 *
 * World to device: x and y over 8 metres to −1..1, z from −10 to 10 to 0..1 reversed (1 at the
 * camera); the camera looks along −z from z = 10 (an orthographic camera: the screen units of a
 * length are metres). The image is 32 × 32: a pixel is half a metre, the platform starts at the pixel
 * column 16, x = 0.
 */
import { clearValueOf } from '../../../packages/sdk-core/src/world/math/packedColour.ts'
import { createSceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'
import { NO_CONTACT_SHADOW_VIEW } from '../../../packages/sdk-core/src/scene/light/contactShadowView.ts'
import {
  createSceneLightContractBuffer,
  uploadSceneLights,
} from '../../../packages/sdk-browser/src/frame/backend/state/lightBuffer.ts'
import { createWebgpuLightState } from '../../../packages/sdk-browser/src/frame/backend/state/lights.ts'
import { readGpuBuffer } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import {
  ZERO_DIRECT,
  createDeferredView,
} from '../../../packages/sdk-browser/src/lighting/deferred/view.ts'
import { DEFERRED_BINDINGS } from '../../../packages/sdk-browser/src/lighting/deferred/bindings.ts'
import {
  PIXEL_MODEL,
  PIXEL_MODEL_MASK,
  PIXEL_MODEL_SHIFT,
} from '../../../packages/sdk-browser/src/materials/surface/pixelModel.ts'
import {
  computeBufferEntry,
  storageTextureLayout,
  textureLayout,
} from '../../../packages/sdk-browser/src/gpu/core/computeBindings.ts'
import { DEG2RAD } from '../../../packages/math/src/constants.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'
import { bufferHolding } from '../../kit/device/computeReadback.ts'
import { SUBSURFACE_FORMAT } from '../../../packages/sdk-browser/src/materials/surface/subsurface.ts'
import {
  DEPTH_PROGRAM,
  PROBES,
  PROGRAM,
  RESULTS,
  SIDE,
  depthOf,
  half,
  type ContactCase,
} from './contactShadowProgram.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'

const B = DEFERRED_BINDINGS

export async function run(cases: ContactCase[]) {
  const opened = await openGpuDevice()
  if (!opened) return { unavailable: 'no WebGPU adapter' } as const
  const { device } = opened
  const compilation: string[] = []
  const compile = async (code: string) => {
    const { module, compilation: errors } = await opened.compile(code)
    appendAll(compilation, errors)
    return module
  }
  const module = await compile(PROGRAM)
  const depthModule = await compile(DEPTH_PROGRAM)
  const compute = GPUShaderStage.COMPUTE
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: B.view, visibility: compute, buffer: { type: 'uniform' } },
      { binding: B.depth, visibility: compute, ...textureLayout('depth') },
      { binding: B.words, visibility: compute, ...textureLayout('uint', '2d-array') },
      computeBufferEntry(B.lights, 'read-only-storage'),
      computeBufferEntry(PROBES, 'read-only-storage'),
      computeBufferEntry(RESULTS, 'storage'),
      { binding: B.subsurface, visibility: compute, ...storageTextureLayout(SUBSURFACE_FORMAT) },
    ],
  })
  const pipeline = device.createComputePipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
    compute: { module, entryPoint: 'main' },
  })
  const depthLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'read-only-storage' } },
    ],
  })
  const depthPipeline = device.createRenderPipeline({
    layout: device.createPipelineLayout({ bindGroupLayouts: [depthLayout] }),
    vertex: { module: depthModule, entryPoint: 'vertexMain' },
    fragment: { module: depthModule, entryPoint: 'fragmentMain', targets: [] },
    depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'always' },
  })
  const view = createDeferredView(device)
  const results: number[] = []
  // The textures and buffers of the cases, made once and rewritten for each.
  const depthValues = device.createBuffer({
    size: SIDE * SIDE * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const depthTexture = device.createTexture({
    size: [SIDE, SIDE],
    format: 'depth32float',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })
  const wordsTexture = device.createTexture({
    size: [SIDE, SIDE, 1],
    format: 'r32uint',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })
  const subsurface = device.createTexture({
    size: [SIDE, SIDE],
    format: SUBSURFACE_FORMAT,
    usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.COPY_DST,
  })
  const probes = device.createBuffer({
    size: 32,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const output = bufferHolding(
    device,
    new Float32Array(4),
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  )
  const depthGroup = device.createBindGroup({
    layout: depthLayout,
    entries: [{ binding: 0, resource: { buffer: depthValues } }],
  })
  const depths = new Float32Array(SIDE * SIDE)
  const flags = new Uint32Array(SIDE * SIDE)
  const texels = new Uint16Array(SIDE * SIDE * 4)
  const eye = (PIXEL_MODEL.eye & PIXEL_MODEL_MASK) << PIXEL_MODEL_SHIFT
  // The view of every case: an orthographic camera looking down −z, the matrix the surfaces were drawn with.
  view.write(new Float32Array(16), [0, 0, 10, 0], SIDE, SIDE, clearValueOf(0), false, ZERO_DIRECT)
  view.writeContactShadows(
    [1 / 8, 0, 0, 0, 0, 1 / 8, 0, 0, 0, 0, 1 / 20, 0, 0, 0, 0.5, 1],
    [0, 0, -1, 1],
  )
  for (const [k, c] of cases.entries()) {
    // The engine's own light, record and buffer, folded with the view's settings as a frame folds them.
    const store = createSceneLightStore()
    const radians = c.elevation * DEG2RAD
    const reach = 100
    store.add({
      id: 'light',
      kind: 'point',
      position: [c.x + reach * Math.cos(radians), 0, reach * Math.sin(radians)],
      color: [1, 1, 1],
      intensity: 1,
      range: 1000,
      castsShadow: c.light.castsShadow,
      contactShadowLength: c.light.length,
      contactShadowLengthInWorldSpace: !!c.light.world,
      contactShadowCastingIntensity: c.light.casting ?? 1,
      contactShadowNonCastingIntensity: c.light.nonCasting ?? 0,
    })
    const [length, casting, nonCasting, metres] = c.override ?? [-1, -1, -1, false]
    store.setContactShadowView({
      ...NO_CONTACT_SHADOW_VIEW,
      contactShadows: c.switchedOff !== true,
      contactShadowOverrideLength: length,
      contactShadowOverrideLengthInWorldSpace: metres,
      contactShadowOverrideCastingIntensity: casting,
      contactShadowOverrideNonCastingIntensity: nonCasting,
    })
    const lights = createWebgpuLightState(store)
    lights.buffer = createSceneLightContractBuffer(device, store)
    uploadSceneLights(device, lights)
    // The depth image: the floor, and the platform from the pixel column 16.
    for (let j = 0; j < SIDE; j++)
      for (let i = 0; i < SIDE; i++) depths[j * SIDE + i] = depthOf(i >= SIDE / 2 ? c.platform : 0)
    device.queue.writeBuffer(depthValues, 0, depths)
    const encoder = device.createCommandEncoder()
    const draw = encoder.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: {
        view: depthTexture.createView(),
        depthClearValue: 0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    })
    draw.setPipeline(depthPipeline)
    draw.setBindGroup(0, depthGroup)
    draw.draw(3)
    draw.end()
    device.queue.submit([encoder.finish()])
    // The surface flags: the platform's pixels wear the eye model if the case says. The thin target:
    // white, its alpha the opacity.
    for (let j = 0; j < SIDE; j++)
      for (let i = 0; i < SIDE; i++)
        flags[j * SIDE + i] = i >= SIDE / 2 && c.platformIsEye ? eye : 0
    device.queue.writeTexture(
      { texture: wordsTexture },
      flags,
      { bytesPerRow: SIDE * 4, rowsPerImage: SIDE },
      [SIDE, SIDE, 1],
    )
    for (let t = 0; t < SIDE * SIDE; t++)
      texels.set([0x3c00, 0x3c00, 0x3c00, half(c.opacity ?? 0.5)], 4 * t)
    device.queue.writeTexture({ texture: subsurface }, texels, { bytesPerRow: SIDE * 8 }, [
      SIDE,
      SIDE,
    ])
    device.queue.writeBuffer(
      probes,
      0,
      new Float32Array([c.x, 0, 0, 0, c.model ?? 0, c.opacity ?? 0, c.thin ? 1 : 0, 0]),
    )
    const group = device.createBindGroup({
      layout,
      entries: [
        { binding: B.view, resource: { buffer: view.buffer } },
        { binding: B.depth, resource: depthTexture.createView() },
        { binding: B.words, resource: wordsTexture.createView({ dimension: '2d-array' }) },
        { binding: B.lights, resource: { buffer: lights.buffer } },
        { binding: PROBES, resource: { buffer: probes } },
        { binding: RESULTS, resource: { buffer: output } },
        { binding: B.subsurface, resource: subsurface.createView() },
      ],
    })
    const run = device.createCommandEncoder()
    const pass = run.beginComputePass()
    pass.setPipeline(pipeline)
    pass.setBindGroup(0, group)
    pass.dispatchWorkgroups(1)
    pass.end()
    device.queue.submit([run.finish()])
    const bits = (await readGpuBuffer(device, output, 16))!
    results[k] = new Float32Array(bits.buffer, 0, 1)[0]
    lights.buffer.destroy()
  }
  for (const resource of [depthValues, probes, output]) resource.destroy()
  for (const texture of [depthTexture, wordsTexture, subsurface]) texture.destroy()
  view.dispose()
  const adapter = (await opened.fermer()).court
  return { adapter, errors: [...opened.errors, ...compilation], results }
}
