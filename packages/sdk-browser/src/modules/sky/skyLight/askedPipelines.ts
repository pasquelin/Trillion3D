import { preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import {
  fullscreenDescriptor,
  preparedPipeline,
  type PreparedPipeline,
} from '../../../lighting/deferred/fullscreen.ts'
import { madeOnce } from '../../../gpu/core/madeOnce.ts'

/** A sky pipeline's hold: always, the frames held for it (`PreparedPipeline.ask`). */
const ALWAYS = () => true

/**
 * THE PIPELINES OF THE SKY LIGHT'S PASSES, each compiled at once, off the frame, its compilation's
 * failure handed to `failed`: a fullscreen draw into one colour target, and a compute stage over
 * one bind group. Known ahead, made ahead; arrived later, swapped in: one made while `held()` says
 * the session has not shown its first image is asked (`PreparedPipeline.ask`) — the first image
 * waits for it —, one made after it is started, no frame held: the light keeps the cube it had and
 * its capture owes the view frames while one compiles (`compiling`, `SkyLightCapture.owed`), its
 * new cube made from the frame it lands. `held` by default holds always (a session's own passes
 * name theirs).
 */
export function askedPipelines(
  device: GPUDevice,
  failed: (error: unknown) => void,
  held: () => boolean = ALWAYS,
) {
  const made: PreparedPipeline<unknown>[] = []
  const compiled = <P extends PreparedPipeline<unknown>>(pipeline: P) => {
    if (held()) pipeline.ask()
    pipeline.prepare().catch(failed)
    made.push(pipeline)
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
    /** Whether a pipeline made here still compiles, none refused counted (a refused one would keep
     *  the view drawn for a cube that never comes). */
    compiling: () => made.some((pipeline) => pipeline.pending),
  }
}

/** A pipeline made when first wanted (`ask`), and asked then: nothing is compiled for a pass a
 *  world never draws (`madeOnce`). */
export const lazily = <P>(make: () => P) => ({ ask: madeOnce(make) })
