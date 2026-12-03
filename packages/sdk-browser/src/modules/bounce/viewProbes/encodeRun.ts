import type { ProbeCache } from '../cache/probeCache.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import type { ViewProbeGroups } from './groups.ts'
import type { CastKernels, ViewProbeKernels } from './kernels.ts'
import type { ViewProbeResources } from './resources.ts'
import { VIEW_PROBE_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { VIEW_PROBE_ARGS } from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { REFLECTION_GROUP } from '../../../lighting/rays/view/viewLayout.ts'
import type { MeshStageRun } from '../../../lighting/bounce/screen/meshStage.ts'
import type { ClosureTiles } from '../../../visibility/closureTiles/closureTiles.ts'
import type { TracedSceneGroups } from './traceGroups.ts'
import type { LitListRun } from '../../../lighting/rays/hit/listPasses.ts'
import type { ProbeLitKernels } from './hitShadedKernels.ts'
import type { MoverListRun } from '../../../lighting/movers/moverList.ts'
import type { OcclusionTrianglesStage } from './occlusionTriangles.ts'

/** What a frame's dispatches are made of. */
export interface ViewProbeRun {
  kernels: ViewProbeKernels
  resources: ViewProbeResources
  groups: ViewProbeGroups
  /** The reflection group: the depth pyramid, the last lit image and the lighting's view. */
  reflection: GPUBindGroup
  /** The part of it the scene stages read: the view, the lighting's view and the sky light (`reflectionSceneLayout`). */
  sceneReflection: GPUBindGroup
  settings: ViewProbeSettings
  /** The closures the image shades: those the record holds, held to the most any surface of the scene has (`mostClosures`); below two, the passes of the closures past the first (the occlusion, the integration, the temporal blend) are not run. */
  closures: number
  /** The probe cache, whose update the probes' importance is added to before: none where the cache is none. */
  cache?: Pick<ProbeCache, 'encode' | 'clearLobes'>
  /** The scene stage that casts the rays through the scene's triangles, where this image has it (`tracedSceneOf`): none, the rays are marched. */
  traced?: TracedSceneGroups
  /** The hit shading of the probes' rays, where the stage above marks their hits to light where they stand (`probeHitShadedOf`): dispatched after it. */
  hitShaded?: LitListRun<ProbeLitKernels>
  /** The near occlusion cast through the scene's triangles, where this image has it (`occlusionTrianglesStageOf`): it takes the place of the occlusion's pass of the horizon search. */
  occlusionTriangles?: OcclusionTrianglesStage
  /** The tiles that hold the closures past the first (`closureTilesOf`), where the view holds several: the classified integration of those closures runs over them. */
  closureTiles?: ClosureTiles
  /** The meshes' fields stage (`meshStageOf`), where this image traces them for the probes the scene stage marches through the global field: dispatched before it. */
  meshes?: MeshStageRun
  /** A stage a pass of the frame adds once the rays are traced and filtered (`ViewProbeStage`), where its kernel is compiled: dispatched over the scene stage's group 0. */
  stage?: { pipeline: GPUComputePipeline; encode(pass: GPUComputePassEncoder): void }
  /** The movers' listing of the image (`../../movers/moverList.ts`), where a pose moved and the rays are cast through the triangles: encoded
   *  before the scene stage that reads it, unless a reader before the probes encoded it this image. */
  movers?: MoverListRun
}

/** What the passes over the probes are made of: the run, its kernels and groups over the probes. */
export type CastRun = Omit<ViewProbeRun, 'kernels' | 'groups'> & {
  kernels: CastKernels
  groups: ViewProbeGroups['cast']
}

/** The descriptor of the view probes' compute passes: one, never one an image. */
const PASS: GPUComputePassDescriptor = { label: VIEW_PROBE_PASS }

/** A compute pass of the view probes, the reflection group `reflection` set: the group is group 1
 *  of every kernel, set once a pass. */
export function beginPass(encoder: GPUCommandEncoder, reflection: GPUBindGroup) {
  const pass = encoder.beginComputePass(PASS)
  pass.setBindGroup(REFLECTION_GROUP, reflection)
  return pass
}

/** The bytes at which the arguments of the kernels over the probes in use and over their texels start. */
export const PROBES_AT = VIEW_PROBE_ARGS.probes * 4
export const TEXELS_AT = VIEW_PROBE_ARGS.texels * 4

/** A dispatch of a kernel `pipeline` over `group` in group 0, `x` by `y` workgroups. */
export function dispatch(
  pass: GPUComputePassEncoder,
  pipeline: GPUComputePipeline,
  group: GPUBindGroup,
  x: number,
  y: number,
) {
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroups(Math.max(1, x), Math.max(1, y))
}

/** A dispatch over `group` of the workgroups `args` holds at byte `at`, written by the GPU (`probeArgs`) or a list's head. */
export function dispatchOver(
  pass: GPUComputePassEncoder,
  pipeline: GPUComputePipeline,
  group: GPUBindGroup,
  args: GPUBuffer,
  at: number,
) {
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, group)
  pass.dispatchWorkgroupsIndirect(args, at)
}
