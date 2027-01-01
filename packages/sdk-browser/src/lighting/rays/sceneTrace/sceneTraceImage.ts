import { posedProgramsOf, sceneMaskProgramsOf } from './sceneMaskPrograms.ts'
import type { RayTracing } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import type { SurfaceAtlasSettings } from '../../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import {
  readCutSetting,
  viewDistanceFactor,
} from '../../../../../sdk-core/src/contracts/cutOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { viewKey } from '../../../frame/backend/state/viewKey.ts'
import { cacheRootsOf } from '../../surfaceAtlas/placements.ts'
import { traceViewOf } from '../../surfaceAtlas/lighting/params.ts'
import type { MaskHold } from './sceneMaskHold.ts'
import { sceneMaskNone } from './sceneMaskNone.ts'
import { NO_SCENE_CUTOUTS, sceneMaskOf, wornActors } from './sceneMaskWords.ts'
import { admittedPoses, posedRanks } from './imagePoses.ts'
import { askRefusedAgain, fewerDeformed } from './refusedTrees.ts'
import { ensureSceneTrace, type SceneTrace } from './sceneTraceResources.ts'
import type { DagReadTables } from '../../../geometry/dag/shader/bindings.ts'
import { sceneCopiesOf } from './sceneCopies.ts'
import type { PoseSource } from './poseSource.ts'

/** Where an image's rays leave from and look: the settings of their trace, the eye, the view's direction and the cut's root. */
export interface SceneTraceEye {
  readonly settings: SurfaceAtlasSettings
  readonly eye: ArrayLike<number>
  readonly direction: readonly [number, number, number]
  readonly treeRoot: number
}

/** No placement has a pose. */
const NO_RANKS: readonly number[] = []
const NO_POSES: PoseSource = {
  trackOf: () => undefined,
  markOf: () => undefined,
  poseWords: () => 0,
  writePose: () => -1,
}

type TracedScene = Pick<WebgpuPagesRuntime, 'layout'> & {
  vis: Pick<WebgpuPagesRuntime['vis'], 'rasters' | 'drawsCopies' | 'deformation'>
}

/** The set of programs `rt`'s rays are wanted to cut by over `file` (`sceneMaskProgramsOf`), which meets the poses while the scene places a mesh that
 *  deforms (`posedRanks`): the table keeps the deformation of a mesh the scene let go, whose poses no ray meets.
 *  @internal Read by posedPrograms.test.ts. */
export function tracedProgramsOf(rt: TracedScene, file: RayTracing) {
  const programs = sceneMaskProgramsOf(rt.vis.rasters, rt.vis.drawsCopies),
    { deformation } = rt.vis
  return file.deformations && deformation && posedRanks(rt, deformation).length > 0
    ? posedProgramsOf(programs)
    : programs
}

/** The holds whose set meets the poses, as last settled (`settleTracedPrograms`): the image's trace holds poses only then. */
const posedHolds = new WeakSet<MaskHold>()

/** Settles `maskHold` for the image on the set `rt`'s rays are wanted to cut by over `file` (`tracedProgramsOf`), before the kernels ask it. */
export function settleTracedPrograms(
  maskHold: MaskHold,
  rt: WebgpuPagesRuntime,
  file: RayTracing,
  report: Parameters<MaskHold['settle']>[2],
) {
  const held = maskHold.settle(tracedProgramsOf(rt, file), rt.run.frame, report, rt.run.gate)
  if (held.posed) posedHolds.add(maskHold)
  else posedHolds.delete(maskHold)
}

/** What says, on `rt`'s diagnostics, a pass whose kernels failed to compile for the graph masks a hold settled on (`MaskHold.settle`). */
export const maskHoldReport = (rt: WebgpuPagesRuntime) => (pass: string) =>
  rt.diag.engineDiagnostic('scene-mask-hold', 'A pass failed to compile for the graph masks', {
    pass,
  })

/** What the any-hit test of `sceneTrace` reads, named for `rt`'s image: the stand-ins until the atlas and the sampler are named. */
function nameMaskReads(sceneTrace: SceneTrace, rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { textures, mapsSampler } = rt.vis
  const reads = sceneTrace.maskReads
  if (textures && mapsSampler) {
    const table = rt.vis.materialTable.viewFor(device),
      frame = rt.vis.graphFrame.bufferOn(device)
    if (
      reads.color !== textures.color ||
      reads.sampler !== mapsSampler ||
      reads.table !== table ||
      reads.frame !== frame
    )
      sceneTrace.maskReads = { color: textures.color, sampler: mapsSampler, table, frame }
  } else if (reads !== sceneMaskNone(device)) sceneTrace.maskReads = sceneMaskNone(device)
}

/**
 * THE SCENE TRACE `held` BROUGHT UP TO AN IMAGE: made once for its size and file (`ensureSceneTrace`; `why` says what the device's
 * budget refused), its any-hit test reading the atlas, the surfaces' records and the graph frame the rasters read and cutting by the
 * graph masks `maskHold` holds — until the atlas and the sampler are named, the stand-ins, and no placement marked masked —, its table
 * of placements brought level with the cut's roots — their copy words with them once this session draws copies of models' instances
 * (`WebgpuVisState.drawsCopies`, `sceneCopies.ts`): a session that draws none holds none, whatever another holds —, the poses of its
 * deformed placements written where a run-time tree of the scene deforms (`sceneTracePoses.ts`, as many as the device's budget leaves room for (`admittedPoses`), their waves as last where `holdWaves`, the palettes of those that play a bank's
 * track copied by `copyPoses` before the rays) — and its parameters written for the image's `eye`. Where the memory budget refuses
 * it, it is made without the last meshes that deform (`refusedTrees.ts`). What the surface atlas's lighting
 * casts its rays through, and the path tracer through one of its own (`../../../modules/pathTracing/ownRays.ts`).
 */
export function imageSceneTrace(
  held: SceneTrace | undefined,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  file: RayTracing,
  maskHold: MaskHold,
  eye: SceneTraceEye,
  holdWaves = false,
): ReturnType<typeof ensureSceneTrace> {
  const selection = rt.run.gpuSelection
  const roots = rt.layout.selectionRoots
  // Asked whatever the hold, so that the pass that poses the meshes compiles beside the rays' programs; met at rest until those name the poses.
  const admitted = admittedPoses(rt, held, device, file),
    poses = posedHolds.has(maskHold) ? admitted : undefined
  const made = ensureSceneTrace(
    held,
    device,
    file,
    roots.length,
    selection,
    maskHold,
    rt.vis.drawsCopies,
    poses?.room ?? 0,
  )
  const { sceneTrace } = made
  if (!sceneTrace) {
    const fewer = fewerDeformed(rt, maskHold, poses?.room ?? 0)
    return fewer ? imageSceneTrace(undefined, rt, device, fewer, maskHold, eye, holdWaves) : made
  }
  askRefusedAgain(rt, maskHold, sceneTrace.bytes)
  nameMaskReads(sceneTrace, rt, device)
  const { textures, mapsSampler } = rt.vis
  sceneTrace.syncPlacements(
    roots,
    selection,
    cacheRootsOf(rt),
    textures && mapsSampler ? sceneMaskOf(rt) : NO_SCENE_CUTOUTS,
    wornActors(rt.context.worldRoots?.surfaces, file.actorRanks),
    sceneCopiesOf(rt),
    rt.layout.ranksEpoch,
  )
  // A trace that held poses an image before holds none once no placement has one: its words taken back.
  sceneTrace.writePoses(
    roots,
    poses?.ranks ?? NO_RANKS,
    poses?.source ?? NO_POSES,
    holdWaves,
    viewKey(rt.gpu),
  )
  sceneTrace.writeParams(
    traceViewOf(eye.settings, eye.eye, eye.direction, eye.treeRoot, {
      scale: viewDistanceFactor(rt),
      culled: readCutSetting(rt, 'cutDrawDistanceCulling'),
    }),
  )
  return made
}

/** The placements the rays of `rt`'s image can meet through `sceneTrace`, over the cut's tables `views`, chosen on `encoder` once, before
 *  any ray is cast (`SceneTrace.cullPlacements`): after the palettes the bank pass posed this image are copied into the poses of the
 *  placements that play them, and the meshes of the poses that changed are posed (`copyPoses`). */
export function cullTracedPlacements(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  sceneTrace: SceneTrace,
  views: DagReadTables,
) {
  sceneTrace.copyPoses(encoder, rt.vis.concatPos, rt.vis.deformationCompute?.traced.encode)
  sceneTrace.cullPlacements(
    encoder,
    views,
    rt.run.gpuSelection?.previous,
    rt.run.gate,
    rt.vis.fadesCopies,
  )
}
