import { preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import {
  fullscreenDescriptor,
  preparedPipeline,
  type PreparedPipeline,
} from '../../../lighting/deferred/fullscreen.ts'
import { askedWhileLoading } from '../../../lighting/deferred/compileLedger.ts'
import { madeOnce } from '../../../gpu/core/madeOnce.ts'

/**
 * THE PIPELINES OF THE SKY LIGHT'S PASSES, each compiled at once, off the frame, its compilation's
 * failure handed to `failed`: a fullscreen draw into one colour target, a compute stage over one
 * bind group, or a stage made elsewhere (`compiled`, the clouds' tracing). Each is asked (the frames
 * wait for it), unless `swaps`: known ahead, made ahead; arrived later, swapped in — one made before
 * the session's first image is asked, the first image waiting for it, one made after it is started,
 * no frame held (`askedWhileLoading`): the light keeps the cube it had and its capture owes the view
 * frames while one compiles (`compiling`, `SkyLightCapture.owed`), its new cube made from the frame
 * it lands. The sky light's capture swaps them; a planar reflection's and a reflection capture's ask
 * them.
 */
export function askedPipelines(
  device: GPUDevice,
  failed: (error: unknown) => void,
  swaps = false,
) {
  /** The pipelines started after the first image. */
  const started: PreparedPipeline<unknown>[] = []
  const compiled = <P extends PreparedPipeline<unknown>>(pipeline: P) => {
    if (!swaps) pipeline.ask()
    else if (askedWhileLoading(device, pipeline)) started.push(pipeline)
    pipeline.prepare().catch(failed)
    return pipeline
  }
  return {
    draw(
      module: GPUShaderModule,
      groups: GPUBindGroupLayout[],
      entry: string,
      target: GPUColorTargetState,
      label: string,
    ) {
      return compiled(
        preparedPipeline(
          device,
          fullscreenDescriptor(device, module, groups, entry, [target], label),
        ),
      )
    },
    compute(module: GPUShaderModule, group: GPUBindGroupLayout, entry: string, label: string) {
      return compiled(
        preparedComputeStage(
          device,
          device.createPipelineLayout({ bindGroupLayouts: [group] }),
          module,
          entry,
          undefined,
          label,
        ),
      )
    },
    compiled,
    /** Whether a pipeline started here still compiles, or landed since the last look
     *  (`stillCompiling`). */
    compiling: () => stillCompiling(started),
  }
}

/** Whether a pipeline of `started` still compiles, or landed since the last look — it lands between
 *  two images, and the image after it, which reads it, is drawn —, each landed or refused let go of
 *  the list: a refused one would keep the view drawn for a cube that never comes, one asked holds
 *  the frames itself. A still view, whose started pipelines all landed, walks none and makes nothing
 *  (the every-image terms read it, `skyCaptureOwed`). */
function stillCompiling(started: PreparedPipeline<unknown>[]) {
  let kept = 0,
    landed = false
  for (let k = 0; k < started.length; k++) {
    const pipeline = started[k]!
    if (pipeline.pending) started[kept++] = pipeline
    else landed ||= pipeline.ready
  }
  started.length = kept
  return kept > 0 || landed
}

/** A pipeline made when first wanted (`ask`), and asked then: nothing is compiled for a pass a
 *  world never draws (`madeOnce`). */
export const lazily = <P>(make: () => P) => ({ ask: madeOnce(make) })
