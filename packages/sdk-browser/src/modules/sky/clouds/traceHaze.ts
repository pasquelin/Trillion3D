import {
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import type { PreparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { airCloudPass } from './airCloudPass.ts'
import { DEFAULT_AIR_SHAPE, type AirShape } from '../../../lighting/atmosphere/shape.ts'
import { CLOUD_FORMAT } from './reconstructLayout.ts'
import {
  CLOUD_HAZE_BINDING as B,
  CLOUD_HAZE_ENTRY,
  cloudHazeAir,
  cloudHazeProgram,
} from './traceHazeProgram.ts'

// The pass of the haze on the clouds, per pixel (`cloudHighQualityAerial`): its layouts and its
// pipeline, its groups the trace's (`cloudTraceDispatch`); its program and its bindings are
// `traceHazeProgram.ts`'s.

/** The layout entries of group 1: the block, the cloud image and the depth image read, the image
 *  written. */
const cloudHazeLayoutEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(B.block),
  computeTextureEntry(B.colour, 'unfilterable-float'),
  computeTextureEntry(B.depth, 'unfilterable-float'),
  computeStorageTextureEntry(B.out, CLOUD_FORMAT),
]

/** The pass's layouts and pipeline for the air's `shape`, compiled now off the frame as `compiled`
 *  says (the view's programs: asked before the session's first image, started after it,
 *  `viewPrograms.ts`). */
export const createCloudHazePass = (
  device: GPUDevice,
  compiled: <P extends PreparedPipeline<unknown>>(pipeline: P) => P,
  shape: AirShape = DEFAULT_AIR_SHAPE,
) =>
  airCloudPass(
    device,
    compiled,
    {
      air: cloudHazeAir(shape),
      cloud: cloudHazeLayoutEntries(),
      code: cloudHazeProgram(shape).code,
      entry: CLOUD_HAZE_ENTRY,
      label: 'Trillion3D cloud haze',
    },
    shape,
  )
