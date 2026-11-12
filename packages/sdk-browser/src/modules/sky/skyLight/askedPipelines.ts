import { preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import {
  fullscreenDescriptor,
  preparedPipeline,
  type PreparedPipeline,
} from '../../../lighting/deferred/fullscreen.ts'
import { askedWhileLoading } from '../../../lighting/deferred/compileLedger.ts'
import { madeOnce } from '../../../gpu/core/madeOnce.ts'

/**
 * THE PIPELINES OF PASSES THAT SWAP THEM IN AS THEY LAND, each compiled at once, off the frame, its
 * compilation's failure handed to `failed`: a fullscreen draw into one colour target, a compute
 * stage over one bind group, or a stage made elsewhere (`compiled`, the clouds' tracing). Each is
 * asked (the frames wait for it), unless `swaps`: known ahead, made ahead; arrived later, swapped in
 * — one made before the session's first image is asked, the first image waiting for it, one made
 * after it is started, no frame held (`askedWhileLoading`), the pass drawing without it, or with
 * what it drew with, until it lands. Every caller swaps them, and hears a landing its own way: the
 * sky light's capture reads `compiling` and `landed` at each image — the light keeps the cube it
 * had, the view drawn on while one compiles, then until a cube begun with it is whole
 * (`SkyLightCapture.owed`) —; the view's clouds read `compiling`, drawn on with the programs they
 * last drew with until the new ones land (`cloudDrawnWith`); a planar reflection's and a reflection
 * capture's read `compiling` once, when they are made, and are told once all theirs settled, every
 * view drawn again (`createPlanarPipelines`, `createReflectionCapturePipelines`).
 */
export function askedPipelines(
  device: GPUDevice,
  failed: (error: unknown) => void,
  swaps = false,
) {
  /** The pipelines started after the first image; whether one landed since `landed` was asked. */
  const started: PreparedPipeline<unknown>[] = []
  let landedSince = false
  const compiled = <P extends PreparedPipeline<unknown>>(pipeline: P) => {
    if (!swaps) pipeline.ask()
    else if (askedWhileLoading(device, pipeline)) started.push(pipeline)
    pipeline.prepare().catch(failed)
    return pipeline
  }
  /** Whether a started pipeline still compiles, those landed or refused let go (`letGo`). */
  const look = () => {
    landedSince = letGo(started) || landedSince
    return started.length > 0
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
    /** Whether a pipeline started here still compiles: the same answer to every reader. */
    compiling: look,
    /** Whether a pipeline started here landed since the last call — between two images —, told
     *  once: its caller makes it state that every reader reads alike (`SkyLightCapture.owed`). */
    landed() {
      look()
      const landed = landedSince
      landedSince = false
      return landed
    },
  }
}

/** Lets go of each pipeline of `started` that landed or was refused — a refused one would keep the
 *  view drawn for a cube that never comes, one asked holds the frames itself —; whether one landed.
 *  A still view, whose started pipelines all landed, walks none and makes nothing (the every-image
 *  terms read it, `skyCaptureOwed`). */
function letGo(started: PreparedPipeline<unknown>[]) {
  let kept = 0,
    landed = false
  for (let k = 0; k < started.length; k++) {
    const pipeline = started[k]!
    if (pipeline.pending) started[kept++] = pipeline
    else landed ||= pipeline.ready
  }
  started.length = kept
  return landed
}

/** A pipeline made when first wanted (`ask`), and asked then: nothing is compiled for a pass a
 *  world never draws (`madeOnce`). */
export const lazily = <P>(make: () => P) => ({ ask: madeOnce(make) })
