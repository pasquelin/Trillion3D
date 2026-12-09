import { readDensityVolumeSetting } from '../../../../sdk-core/src/contracts/densityVolumeOptions.ts'
import { type WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { type VolumeHoldout } from '../../post/volumeHoldout.ts'
import { DENSITY_VOLUME_BINDING } from './liveShadingProgram.ts'
import { type State, type Targets, bufferOf, composeOf, stepImage } from './liveShadingState.ts'
import { DENSITY_VOLUME_VIEW_BYTES, packView } from './liveShadingView.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { loadedView } from '../../lighting/deferred/fullscreen.ts'

/** What the composition reads of the frame: the camera's unprojection numbers and the settings. */
export interface ComposeFrame {
  held: State
  rt: WebgpuPagesRuntime
  device: GPUDevice
  encoder: GPUCommandEncoder
  /** The images the volumes were rendered into, and the one the last volume wrote. */
  target: Targets
  ping: number
  factor: number
  scaled: readonly [number, number]
  settings: (field: Parameters<typeof readDensityVolumeSetting>[1]) => number
  inverse: ArrayLike<number>
  eye: ArrayLike<number>
  forward: ArrayLike<number>
  depthMap: readonly [number, number]
  /** The holdout the volumes that hold out left, laid in the alpha once the volumes are over the image; none where there is none. */
  holdout?: VolumeHoldout
  /** The beer map of the camera the last volume wrote, where the volumes are composited with the translucency. */
  cameraMap?: GPUTexture
  perspective: boolean
}

type Composition = NonNullable<ReturnType<typeof composeOf>>

/** The view's uniform of a pass of the composition: the unprojection, the rectangle it covers, the factor it reads the image by (`ratio`), the modes
 *  and the upsampled image's size, and the factor the volumes were rendered at (`svt1.z`, which the beer map is read by). */
function composeView(
  c: ComposeFrame,
  name: string,
  rect: readonly [number, number],
  ratio: number,
  words: ArrayLike<number>,
) {
  const buffer = bufferOf(
    c.held,
    c.device,
    name,
    DENSITY_VOLUME_VIEW_BYTES,
    GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  )
  c.device.queue.writeBuffer(
    buffer,
    0,
    packView(
      {
        inverseViewProj: c.inverse,
        eye: c.eye,
        forward: c.forward,
        depthMap: c.depthMap,
        perspective: c.perspective,
      },
      [0, 0, rect[0], rect[1]],
      [1, 1],
      [0, 0],
      [0, ratio, 0, 0],
      words,
    ),
  )
  return buffer
}

/** One pass of the composition into `view`: the image `from` read by `pipeline`, and, for the pass that reads the camera's beer map, that map and the depth. */
function drawCompose(
  c: ComposeFrame,
  compose: Composition,
  pass: {
    name: string
    pipeline: GPURenderPipeline
    view: GPUTextureView
    from: GPUTexture
    rect: readonly [number, number]
    ratio: number
    modes: readonly number[]
    load: GPULoadOp
    beer?: GPUTexture
  },
) {
  const { device, encoder, held, rt } = c
  const buffer = composeView(c, pass.name, pass.rect, pass.ratio, [
    pass.modes[0],
    pass.modes[1],
    pass.modes[2],
    0,
    pass.rect[0],
    pass.rect[1],
    c.factor,
    0,
  ])
  const render = encoder.beginRenderPass({
    label: 'Trillion3D density volume compose',
    colorAttachments: [
      { view: pass.view, loadOp: pass.load, storeOp: 'store', clearValue: [0, 0, 0, 1] },
    ],
  })
  render.setPipeline(pass.pipeline)
  render.setBindGroup(
    0,
    device.createBindGroup({
      layout: pass.beer ? compose.beerLayout : compose.layout,
      entries: [
        { binding: DENSITY_VOLUME_BINDING.view, resource: { buffer } },
        { binding: DENSITY_VOLUME_BINDING.sampler, resource: held.scene.sampler! },
        { binding: DENSITY_VOLUME_BINDING.composeIn, resource: pass.from.createView() },
        ...(pass.beer
          ? [
              { binding: DENSITY_VOLUME_BINDING.depth, resource: rt.gpu.depthView! },
              { binding: DENSITY_VOLUME_BINDING.beerPrevious, resource: pass.beer.createView() },
            ]
          : []),
      ],
    }),
  )
  render.draw(3)
  render.end()
}

/** The opacity of the volumes that hold out added to the alpha, read over the whole factor of the downsampling. */
function layHoldout(c: ComposeFrame, compose: Composition, holdout: VolumeHoldout) {
  const { rt, device, encoder } = c
  const { gpu } = rt
  const buffer = composeView(
    c,
    'holdout view',
    [gpu.targetSize[0], gpu.targetSize[1]],
    c.factor,
    [0, 0, 0, 0, 0, 0, 0, 0],
  )
  const render = encoder.beginRenderPass({
    label: 'Trillion3D density volume holdout',
    colorAttachments: [loadedView(gpu.hdrView!)],
  })
  render.setPipeline(compose.holdout!)
  render.setBindGroup(
    0,
    device.createBindGroup({
      layout: compose.holdoutLayout,
      entries: [
        { binding: DENSITY_VOLUME_BINDING.view, resource: { buffer } },
        { binding: DENSITY_VOLUME_BINDING.holdoutIn, resource: holdout.view },
      ],
    }),
  )
  render.draw(3)
  render.end()
}

/** The volumes' image brought back to the view's size by steps and laid over the lit image. */
export function composeVolumes(c: ComposeFrame) {
  const { held, rt, device, target, ping, factor, settings, holdout, cameraMap } = c
  const { gpu } = rt
  const size = gpu.targetSize
  if (!gpu.hdrTexture || !gpu.hdrView) return
  const compose = composeOf(held, rt, device, gpu.hdrTexture.format)
  if (!compose.pipeline || !compose.upsample || (cameraMap && !compose.beer)) return
  // The image is brought back to the view's size by steps of 3 or 2, each upsampled and, where the setting
  // asks, filtered; the last is laid over the lit image.
  const modes = [
    Math.max(settings('densityVolumesUpsample'), 1),
    settings('densityVolumesFilter'),
    settings('densityVolumesFilterWidth'),
  ]
  const iterate = settings('densityVolumesUpsample') !== 0
  let source = target.images[ping]
  let step = factor
  let drawn = 0
  while (iterate && step > 1) {
    const by = step % 3 === 0 ? 3 : 2
    const rect: [number, number] = [ceilDiv(size[0], step) * by, ceilDiv(size[1], step) * by]
    const next = stepImage(held, device, `step ${drawn}`, rect)
    drawCompose(c, compose, {
      name: `compose ${drawn++}`,
      pipeline: compose.upsample,
      view: next.createView(),
      from: source,
      rect,
      ratio: by,
      modes,
      load: 'clear',
    })
    source = next
    step = Math.floor(step / by)
  }
  // What is left of the factor (all of it where the upsampling is off) is read as the nearest pixel.
  const beer = cameraMap && compose.beer ? cameraMap : undefined
  drawCompose(c, compose, {
    name: `compose ${drawn}`,
    pipeline: beer ? compose.beer! : compose.pipeline,
    view: gpu.hdrView,
    from: source,
    rect: [size[0], size[1]],
    ratio: step,
    modes: [1, 0, 0],
    load: 'load',
    beer,
  })
  if (holdout && compose.holdout) layHoldout(c, compose, holdout)
}
