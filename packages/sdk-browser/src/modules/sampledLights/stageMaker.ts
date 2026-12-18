import { moduleStageOver, stageOver } from '../../gpu/core/computeStages.ts'
import type { PreparedPipeline } from '../../lighting/deferred/fullscreen.ts'

/** A compute stage, prepared off the frame. */
export type Stage = PreparedPipeline<GPUComputePipeline>

/** A stage's shader: a module shared between stages, or the code of its own, labelled as the stage. */
export type StageMaker = (
  layout: GPUBindGroupLayout,
  source: GPUShaderModule | string,
  entry: string,
  label: string,
  constants?: Record<string, number>,
) => Stage

/** The maker of a device's stages over one group each: started at once, prepared off the frame and
 *  swapped in by the images that bind them (`imageReady`), `failed` hearing a compile that failed.
 *  The shader sweep reads the texts it is handed at the calls of the maker it returns
 *  (`engineShaders.calls.test.ts`). */
export const stageMakerOf =
  (device: GPUDevice, failed: (error: unknown) => void): StageMaker =>
  (layout, source, entry, label, constants) => {
    const made =
      typeof source === 'string'
        ? stageOver(device, [layout], source, entry, label, constants)
        : moduleStageOver(device, [layout], source, entry, label, constants)
    made.prepare().catch(failed)
    return made
  }
