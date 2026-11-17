import { HDR_FORMAT } from '../../../scene/targetFormats.ts'
import { preparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { sequentialEntries } from '../../../gpu/core/computeBindings.ts'
import { boundGroups } from '../../../gpu/bind/boundGroups.ts'
import { frameRecord } from '../../../frame/frameRecord.ts'
import { HAIR_STRANDS_PASS_PREFIX } from '../../../diagnostic/time/stage/passLabels.ts'
import { CURVE_DRAWING_COMPOSE_WGSL } from './rasterWgsl.ts'

const LABEL = `${HAIR_STRANDS_PASS_PREFIX}curve raster compose`

/** What the colour premultiplied by its coverage leaves of what is under it: the image under, less the coverage. */
const OVER: GPUBlendComponent = {
  srcFactor: 'one',
  dstFactor: 'one-minus-src-alpha',
  operation: 'add',
}

const pipeline = oncePerDevice((device) => {
  const module = device.createShaderModule({ label: LABEL, code: CURVE_DRAWING_COMPOSE_WGSL })
  return preparedPipeline(device, {
    label: LABEL,
    layout: 'auto',
    vertex: { module, entryPoint: 'fullscreen' },
    fragment: {
      module,
      entryPoint: 'composeCurves',
      targets: [{ format: HDR_FORMAT, blend: { color: OVER, alpha: OVER } }],
    },
    primitive: { topology: 'triangle-list' },
  })
})

/** The lit image the pass lays the curves on, written in place by each image and let go once its
 *  pass is encoded: the record outlives the session. */
const composeTarget = { loadOp: 'load', storeOp: 'store' } as GPURenderPassColorAttachment
const COMPOSE: GPURenderPassDescriptor = frameRecord({
  label: LABEL,
  colorAttachments: [composeTarget],
})

/** The bind group of the compose over the image the curve raster drew, kept while that image
 *  stays (`boundGroups`): held by the view's curve raster (`createCurveDrawing`). */
export const composeBinds = () =>
  boundGroups<GPUTextureView, undefined, undefined>(1, (device, draw, curves) =>
    device.createBindGroup({
      layout: draw.getBindGroupLayout(0),
      entries: sequentialEntries([curves]),
    }),
  )

/** Lays the image the curve raster drew (`curves`, its `output`) on the lit image `target`, bound
 *  through `binds` (`composeBinds`). Nothing while the pipeline compiles. */
export function encodeCurveDrawingCompose(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  binds: ReturnType<typeof composeBinds>,
  curves: GPUTextureView,
  target: GPUTextureView,
) {
  const draw = pipeline(device).get()
  if (!draw) return
  composeTarget.view = target
  const pass = encoder.beginRenderPass(COMPOSE)
  pass.setPipeline(draw)
  pass.setBindGroup(0, binds(device, draw, curves, undefined, undefined))
  pass.draw(3)
  pass.end()
  composeTarget.view = undefined as never
}
