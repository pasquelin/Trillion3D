import { drawFullscreenTriangle } from '../../gpu/shader/fullscreenTriangle.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { arrayView, layerView } from '../../gpu/core/textureViews.ts'
import { FLAGS_VIEW, SURFACE_COLOURS_FORMAT } from '../../materials/surface/surfaceOutputs.ts'
import type { SurfaceBuffer } from '../../materials/surface/surfaceBuffer.ts'
import type { ViewOverrides } from '../../frame/backend/state/viewOverrides.ts'
import { fullscreenDescriptor, preparedPipeline } from './fullscreen.ts'
import { REWRITE_CODE } from './surfaceRewriteWgsl.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/**
 * THE SURFACE REWRITE of a view that overrides its surfaces (`ViewOverrides`): before any light
 * reads them, the roughness of every lit pixel becomes `saturate(r) * range + min` and its diffuse
 * colour `colour * w + xyz`, the lit models' pixels alone (a pixel that shows something other than
 * light, an unlit one or the background keeps its texels). A pass of its own over the surface
 * layers, encoded for such a view only: the main view's lighting programs read the surfaces as
 * they are, and no word of the overrides.
 *
 * The layers cannot be read and written by one pass: their first two are copied to a texture of
 * the same size first, the rewrite reads that copy and writes the layers back.
 */
const WORDS = 8

/** What is made once for a device, and the copy of the surfaces last rewritten. */
interface Rewriter {
  readonly pipeline: ReturnType<typeof preparedPipeline>
  readonly layout: GPUBindGroupLayout
  readonly block: GPUBuffer
  readonly words: Float32Array<ArrayBuffer>
  held?: Held
}
/** The rewrite's pass, held: its attachments are those of the surfaces. */
const REWRITE: GPURenderPassDescriptor = frameRecord({
  label: 'Trillion3D surface rewrite',
  colorAttachments: [],
})

/** The copy of two layers of `of`, the group over it and the layers it writes back. */
interface Held {
  readonly of: SurfaceBuffer
  readonly copy: GPUTexture
  readonly group: GPUBindGroup
  readonly targets: readonly GPURenderPassColorAttachment[]
}
const REWRITERS = new WeakMap<GPUDevice, Rewriter>()

/** The rewrite's program and what it binds, made for `device`; its pipeline compiled by no one
 *  here (`surfaceRewritePipeline`). */
function createRewriter(device: GPUDevice): Rewriter {
  const layout = device.createBindGroupLayout({
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'unfilterable-float', viewDimension: '2d-array' },
      },
      {
        binding: 1,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'uint', viewDimension: '2d' },
      },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
    ],
  })
  const module = device.createShaderModule({
    label: 'Trillion3D surface rewrite',
    code: REWRITE_CODE,
  })
  const target: GPUColorTargetState = { format: SURFACE_COLOURS_FORMAT }
  return {
    pipeline: preparedPipeline(
      device,
      fullscreenDescriptor(
        device,
        module,
        layout,
        'rewriteSurface',
        [target, target],
        'Trillion3D surface rewrite',
      ),
    ),
    layout,
    block: device.createBuffer({
      label: 'Trillion3D surface rewrite block',
      size: WORDS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    words: new Float32Array(new ArrayBuffer(WORDS * 4)),
  }
}

/**
 * The program of the views that rewrite their surfaces, made once for `device` and compiled by the
 * captures that draw such views, with their own programs — a reflection capture's
 * (`createReflectionCapturePipelines`), a captured scene's (`createCubemapPipelines`): asked before
 * the session's first image, started after it, no frame held (`askedPipelines`' `compiled`). A
 * capture is not due before it landed, and a capture asked before refuses itself at its call
 * (`captureHdrViews`): no image ever waits for its compile.
 */
export function surfaceRewritePipeline(device: GPUDevice) {
  let made = REWRITERS.get(device)
  if (!made) REWRITERS.set(device, (made = createRewriter(device)))
  return made.pipeline
}

/** Gives back the copy of the surfaces last rewritten: the view they belonged to is released. */
export function releaseSurfaceRewrite(device: GPUDevice) {
  const made = REWRITERS.get(device)
  if (made?.held) retire(device, made.held.copy)
  if (made) made.held = undefined
}

/** Lets the rewrite of `device` go, a session's close: the copy last rewritten and the block are
 *  retired, its program dropped with them; a later ask makes it again. */
export function disposeSurfaceRewrite(device: GPUDevice) {
  const made = REWRITERS.get(device)
  if (!made) return
  releaseSurfaceRewrite(device)
  retire(device, made.block)
  REWRITERS.delete(device)
}

function heldOf(device: GPUDevice, made: Rewriter, surfaces: SurfaceBuffer) {
  if (made.held?.of === surfaces) return made.held
  releaseSurfaceRewrite(device)
  const copy = device.createTexture({
    label: 'Trillion3D surface rewrite copy',
    size: [surfaces.width, surfaces.height, 2],
    format: SURFACE_COLOURS_FORMAT,
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  })
  const layer = (at: number) => layerView(surfaces.colours, at)
  return (made.held = {
    of: surfaces,
    copy,
    group: device.createBindGroup({
      layout: made.layout,
      entries: [
        { binding: 0, resource: arrayView(copy) },
        { binding: 1, resource: surfaces.views()[FLAGS_VIEW] },
        { binding: 2, resource: { buffer: made.block } },
      ],
    }),
    targets: [0, 1].map((at) => ({ view: layer(at), loadOp: 'load', storeOp: 'store' })),
  })
}

/** The roughness and the diffuse colour of `surfaces` rewritten as `overrides` say, ahead of the
 *  lighting; its program having landed (`surfaceRewritePipeline`). */
export function encodeSurfaceRewrite(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  surfaces: SurfaceBuffer,
  overrides: ViewOverrides,
) {
  const made = REWRITERS.get(device)
  if (!made?.pipeline.ready) throw new Error('SURFACE_REWRITE_NOT_PREPARED')
  const held = heldOf(device, made, surfaces)
  const { roughness, diffuse } = overrides
  REWRITE.colorAttachments = held.targets
  made.words.set(diffuse ?? [0, 0, 0, 1], 0)
  made.words.set(roughness ? [roughness.min, roughness.range, 1, 0] : [0, 1, 0, 0], 4)
  device.queue.writeBuffer(made.block, 0, made.words)
  encoder.copyTextureToTexture(
    { texture: surfaces.colours },
    { texture: held.copy },
    { width: surfaces.width, height: surfaces.height, depthOrArrayLayers: 2 },
  )
  drawFullscreenTriangle(encoder, REWRITE, made.pipeline.get(), held.group)
}
