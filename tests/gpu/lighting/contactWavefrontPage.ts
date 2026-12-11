/**
 * The wavefront contact shadow (`contactShadowMethod` 1) on a real GPU: the engine's three kernels (`bendStages`, one an intensity
 * mode) compiled, and each marched by the engine's own encoder (`encodeBendContactShadow`) over the views the frame binds — the
 * scene's depth (`DEPTH_FORMAT`), the flags as the surfaces hand them (a 2D view of the words' flags layer, `FLAGS_VIEW`) and a layer
 * of the image's array (`bendTargetFor`) —, under a validation scope. The depth is a flat surface under an orthographic view and the
 * light a point in front of it, its ray 10 cm long: no ray meets anything, and no layer is cleared first (the frame clears none), so
 * each layer read back is 1 at every texel only where every texel was written and lit.
 */
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'
import { readGpuTextureR32F } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import { layerView } from '../../../packages/sdk-browser/src/gpu/core/textureViews.ts'
import { DEPTH_FORMAT } from '../../../packages/sdk-browser/src/scene/targetFormats.ts'
import {
  SURFACE_WORDS,
  SURFACE_WORDS_FORMAT,
  SURFACE_WORD_LAYERS,
} from '../../../packages/sdk-browser/src/materials/surface/surfaceOutputs.ts'
import {
  bendStages,
  encodeBendContactShadow,
  type BendIntensityMode,
} from '../../../packages/sdk-browser/src/modules/shadows/kit.fixture.ts'
import { bendTargetFor } from '../../../packages/sdk-browser/src/lighting/contactShadow/bendTarget.ts'
import { attachmentUsage } from '../../../packages/sdk-browser/src/gpu/core/attachmentTexture.ts'
import { IDENTITY_MATRIX4 } from '../../../packages/math/src/matrix/matrix4.ts'

/** The image's side, in pixels: two wavefronts. */
export const SIDE = 128
const MODES: BendIntensityMode[] = [0, 1, 2]
/** The view: device coordinates are the world's, the camera orthographic, looking down −z from +z (`EngineCamera.viewPoint`). */
const ORTHOGRAPHIC = Array.from(IDENTITY_MATRIX4)
const CAMERA = [0, 0, 1, 0]
const CONTACT = [0, 0, -1, 1]
/** The light, a point nearer the eye than the surface (depth 0.5, reverse depth): its clip position is its place. */
const LIGHT = [0.2, 0.3, 0.8, 1] as const

export async function run() {
  const opened = await openGpuDevice()
  if (!opened) return { unavailable: 'no WebGPU adapter' } as const
  const { device } = opened
  const stages = bendStages(device)
  await Promise.all(stages.map((stage) => stage.prepare()))
  const compiled = stages.map((stage) => stage.ready)
  const depth = device.createTexture({
    size: [SIDE, SIDE],
    format: DEPTH_FORMAT,
    usage: attachmentUsage(),
  })
  const words = device.createTexture({
    size: [SIDE, SIDE, SURFACE_WORD_LAYERS],
    format: SURFACE_WORDS_FORMAT,
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  const encoder = device.createCommandEncoder()
  encoder
    .beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: {
        view: depth.createView(),
        depthClearValue: 0.5,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    })
    .end()
  const targets = MODES.map(() => bendTargetFor({}, device, SIDE, SIDE, 1))
  device.pushErrorScope('validation')
  const encoded = MODES.map((mode, k) =>
    encodeBendContactShadow(device, encoder, {
      depth: depth.createView(),
      flags: layerView(words, SURFACE_WORDS.flags),
      target: targets[k]!,
      layer: 0,
      size: [SIDE, SIDE],
      projection: LIGHT,
      casting: 1,
      nonCasting: 0,
      source: LIGHT,
      length: -0.1,
      min: [0, 0],
      max: [SIDE - 1, SIDE - 1],
      inverseViewProjection: ORTHOGRAPHIC,
      camera: CAMERA,
      contact: CONTACT,
      viewToClip: ORTHOGRAPHIC,
      perspective: false,
      settings: { mode, surfaceThickness: 0.005, fadeStart: 16, fadeLength: 8 },
    }),
  )
  device.queue.submit([encoder.finish()])
  const validation = await device.popErrorScope()
  // Each layer's texels other than 1: none where the waves wrote every texel and the flat surface is lit.
  const wrong: number[] = []
  for (const target of targets) {
    const texels = await readGpuTextureR32F(device, target.texture, SIDE, SIDE)
    wrong.push(texels ? texels.filter((value) => value !== 1).length : -1)
  }
  return { compiled, encoded, validation: validation?.message ?? '', wrong, errors: opened.errors }
}
