// What the translucent object shadows' depth pass holds on a view (`modules/shadows/perObject/objectShadowDepths.ts`):
// its draws' buffer, instances and materials, and their release — what the per-object shadows call where they are off
// and the session's close calls (`frame/io/metrics.ts`), whatever the shadows draw —, and the start of its stage
// ahead, which the frame's entry calls where the blends' programs cast them. No pass.
import { retire } from '../../gpu/core/frameRetire.ts'
import type { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import { releaseObjectShadowRead } from './objectShadowSelf.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'

/** What the depth pass keeps of a view. */
export interface ObjectShadowDrawState {
  readonly device: GPUDevice
  draws: GPUBuffer | undefined
  drawFloats: Float32Array<ArrayBuffer>
  /** Per item: whether its object casts (the materials table is written for those alone), and the caster's rank in the list plus one. */
  casting: Uint32Array<ArrayBuffer>
  /** Per caster of the list: the first cluster of its range in the pass's instances and the count, and the cursor the ranges are filled by. */
  ranges: Uint32Array<ArrayBuffer>
  cursors: Uint32Array<ArrayBuffer>
  /** The node of each caster, to its place in the list. */
  placeOf: Map<Object3D, number>
  /** The subjects' clusters (item, entry), the buffer they were written to and their count. */
  clusters: Uint32Array<ArrayBuffer>
  clusterCount: number
  instances: GPUBuffer | undefined
  /** The per-material table and the values to write (the words the buffer holds are kept beside it by `writeChanged`). */
  materials: GPUBuffer | undefined
  materialWords: Float32Array<ArrayBuffer>
  /** What the ranges were written from, a class move's park or move back among it (`retireRevision`). */
  casters: unknown
  volumetric: boolean
  blend: unknown
  items: number
  retires: number
  epoch: number
  table: unknown
  /** What the materials were written from: the casting (a count of the times it was made) and the scene's revision. */
  castingEpoch: number
  materialCasting: number
  materialScene: number
  group: GPUBindGroup | undefined
  /** What the atlases were last drawn from (the frame's hold key, the scene's and the resources' revisions, the casting, the atlases' texture, the draw pipeline and the water exclusion volumes' revision): the same again draws and copies nothing. A graph that reads time redraws every image. */
  drawnEpoch: number
  drawnScene: number
  drawnResources: number
  drawnCasting: number
  drawnAtlas: unknown
  drawnPipeline: unknown
  drawnWater: number
  /** The pass's items group (the mark stage's layout, the pass's instances) and what it names. */
  readonly identity: ReturnType<typeof createWebgpuBindIdentity>
  itemsGroup: GPUBindGroup | undefined
}
export const objectShadowDrawStates = new WeakMap<object, ObjectShadowDrawState>()

/**
 * Lets go of the view's pass: its buffers, and the table the blends read (`releaseObjectShadowRead`), which stays with `keepProfiles` while it holds the light profiles
 * (the view still draws its blends, only without a shadow context).
 */
export function releaseObjectShadowDraw(rt: { gpu: { viewKey?: object } }, keepProfiles = false) {
  releaseObjectShadowRead(rt.gpu, keepProfiles)
  releaseObjectShadowDepths(rt.gpu)
}

/** Lets go of the depth pass of the view of `gpu`: its draws', materials' and instances' buffers, retired — the image's commands may
 *  still name them —, the table the blends read left as it stands: a view parked or disposed (`releaseShadowsView`). */
export function releaseObjectShadowDepths(gpu: { viewKey?: object }) {
  const key = viewKey(gpu)
  const state = objectShadowDrawStates.get(key)
  if (!state) return
  if (state.draws) retire(state.device, state.draws)
  if (state.materials) retire(state.device, state.materials)
  if (state.instances) retire(state.device, state.instances)
  objectShadowDrawStates.delete(key)
}

/** By each frame entry, and by prepare once the first image's programs landed (`startProgramsAhead`): the depth stage of the translucent object shadows started where the programs cast them
 *  (`BlendVariant.objectShadow`) and the scene holds transparents — those a class move retired too, which the move back draws at the next
 *  image —, never first by the image whose subject comes into view; no frame waits for it here. */
export function startObjectShadowStage(rt: WebgpuPagesRuntime) {
  const pipelines = rt.vis.blendPipelines
  if (!pipelines?.world.objectShadow || !rt.blendState.blendGpu.length) return
  pipelines.objectShadow.start()
}
