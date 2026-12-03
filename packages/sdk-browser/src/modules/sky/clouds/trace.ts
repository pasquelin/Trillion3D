import { workgroupCount } from '../../../../../math/src/scalar/integers.ts'
import {
  COMPUTE,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../gpu/core/computeBindings.ts'
import { stageOver } from '../../../gpu/core/computeStages.ts'
import type { PreparedPipeline } from '../../../lighting/deferred/fullscreen.ts'
import { airLayoutEntries } from '../../../lighting/atmosphere/programs.ts'
import { DEFAULT_AIR_SHAPE, type AirShape } from '../../../lighting/atmosphere/shape.ts'
import { cloudMaterialLayoutEntries } from './materialWgsl.ts'
import { CLOUD_FORMAT, type ImageSize } from './reconstructLayout.ts'
import {
  cloudTraceExtraLayoutEntries,
  cloudTraceHasExtra,
  type CloudTraceKey,
} from './traceExtraLayout.ts'
import { CLOUD_TRACE_BINDING as B } from './traceLayout.ts'
import {
  CLOUD_TRACE_AIR,
  CLOUD_TRACE_ENTRY,
  CLOUD_TRACE_GROUP_SIZE,
  cloudTraceProgram,
} from './traceWgsl.ts'

/**
 * THE VIEW TRACING, DECLARED: its two bind group layouts and its pipeline, and the size of its
 * dispatch. Nothing here is wired into a frame; the pass's owner makes the textures
 * (`reconstructLayout.ts`), the groups and the dispatch.
 *
 * Group 0 is the air's (`CLOUD_TRACE_AIR`: the light buffer, the transmittance table and its
 * sampler, the image's frame), made by the atmosphere's one way to a group. Group 1 holds the
 * cloud material's block and textures and its sampler (seven bindings from `B.material`,
 * `cloudMaterialLayoutEntries`), the trace's block (`writeCloudTrace`), the blue noise,
 * the scene's depth (`CloudTraceKey.depth`: the range, the half-size checkerboard, or the depth
 * itself) and the traced images, written (`reconstructLayout.ts`): three with two surfaces, the
 * colour and the depth without, and the alpha holdout's coverage where the clouds hold out — the
 * colour alone, an array of a layer a face, with the faces' block beside it, where the trace covers
 * the faces of the sky light's cube (`CloudTraceKey.faces`). A frame that asks for the empty-space
 * table, the sun's opaque shadow, the lamps or the sky light's harmonics (`CloudTraceKey`) has a
 * third group, 2, for their inputs (`traceExtraLayout.ts`), and a pipeline of its own.
 */
function cloudTraceLayoutEntries(key: CloudTraceKey): GPUBindGroupLayoutEntry[] {
  // A trace over the faces of a cube writes a layer of an array a face (`CloudTraceKey.faces`).
  const written = (binding: number) =>
    computeStorageTextureEntry(binding, CLOUD_FORMAT, 'write-only', key.faces ? '2d-array' : '2d')
  return [
    ...cloudMaterialLayoutEntries(B.material),
    computeUniformEntry(B.block),
    computeTextureEntry(B.blueNoise, 'float'),
    computeTextureEntry(B.depthRange, key.depth === 'scene' ? 'depth' : 'unfilterable-float'),
    written(B.colour),
    ...(key.minMaxDepth ? [written(B.secondary)] : []),
    ...(key.faces ? [] : [written(B.depth)]),
    ...(key.closestDepth ? [written(B.closest)] : []),
    ...(key.holdout ? [written(B.holdout)] : []),
    ...(key.faces ? [computeUniformEntry(B.faces)] : []),
  ]
}

/** The groups to dispatch for the traced image of the frame's plan (`CloudFramePlan.sizes`): one
 *  thread to a texel of the traced image. */
export function cloudTraceDispatch(traced: ImageSize) {
  return {
    x: workgroupCount(traced.view.width, CLOUD_TRACE_GROUP_SIZE),
    y: workgroupCount(traced.view.height, CLOUD_TRACE_GROUP_SIZE),
    z: 1,
  }
}

/** The label of each tracing's program: the view's clouds', and the sky light's capture's faces'
 *  (`CloudTraceKey.faces`) — two programs, so a compile's trace, hold or refusal names which. */
const TRACE_LABEL = 'Trillion3D cloud view tracing'
const FACES_TRACE_LABEL = 'Trillion3D cloud capture tracing'

/** The pass's layouts and its pipeline for the key `key`, the air's programs written for `shape`, compiled now off the frame as
 *  `compiled` says: asked before the session's first image, started after it, where its caller swaps it in (a view's clouds, a sky
 *  light's capture: `askedPipelines`). The caller releases nothing: a pipeline and its layouts are the device's.
 *  `extra` is group 2, where the options bind inputs. */
export function createCloudTracePass(
  device: GPUDevice,
  compiled: <P extends PreparedPipeline<unknown>>(pipeline: P) => P,
  key: CloudTraceKey,
  shape: AirShape = DEFAULT_AIR_SHAPE,
) {
  const air = device.createBindGroupLayout({
    entries: airLayoutEntries(CLOUD_TRACE_AIR, COMPUTE, shape),
  })
  const cloud = device.createBindGroupLayout({ entries: cloudTraceLayoutEntries(key) })
  const extra = cloudTraceHasExtra(key)
    ? device.createBindGroupLayout({ entries: cloudTraceExtraLayoutEntries(key) })
    : undefined
  const layouts = extra ? [air, cloud, extra] : [air, cloud],
    code = cloudTraceProgram(key, shape),
    label = key.faces ? FACES_TRACE_LABEL : TRACE_LABEL
  const pipeline = compiled(stageOver(device, layouts, code, CLOUD_TRACE_ENTRY, label))
  return { air, cloud, extra, pipeline }
}
