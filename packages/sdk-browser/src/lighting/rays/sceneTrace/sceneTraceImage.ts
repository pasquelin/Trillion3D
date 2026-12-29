import { viewKey } from '../../../frame/backend/state/viewKey.ts'
import { floorPow2 } from '../../../../../math/src/scalar/integers.ts'
import type { RayTracing } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import type { SurfaceAtlasSettings } from '../../../../../sdk-core/src/contracts/surfaceAtlasOptions.ts'
import {
  readCutSetting,
  viewDistanceFactor,
} from '../../../../../sdk-core/src/contracts/cutOptions.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { cacheRootsOf } from '../../surfaceAtlas/placements.ts'
import { traceViewOf } from '../../surfaceAtlas/lighting/params.ts'
import type { MaskHold } from './sceneMaskHold.ts'
import { sceneMaskNone } from './sceneMaskNone.ts'
import { NO_SCENE_CUTOUTS, sceneMaskOf, wornActors } from './sceneMaskWords.ts'
import { distanceSqVector3 } from '../../../../../math/src/vector/vector.ts'
import { storageBufferCap } from '../../../session/memory/pools.ts'
import { rayTracingOf } from './runtimeRays.ts'
import { ensureSceneTrace, sceneTraceWords, type SceneTrace } from './sceneTraceResources.ts'
import type { DagReadTables } from '../../../geometry/dag/shader/bindings.ts'
import { sceneCopiesOf } from './sceneCopies.ts'
import { posesWithin, type PoseSource } from './poseSource.ts'
import { MIB } from '../../../../../math/src/constants.ts'
import { tracedPoseSource, type SessionDeformation } from '../../../modules/deformation/engine.ts'

/** Where an image's rays leave from and look: the settings of their trace, the eye, the view's direction and the cut's root. */
export interface SceneTraceEye {
  readonly settings: SurfaceAtlasSettings
  readonly eye: ArrayLike<number>
  readonly direction: readonly [number, number, number]
  readonly treeRoot: number
}

/** What says, on `rt`'s diagnostics, a pass whose kernels failed to compile for the graph masks a hold settled on (`MaskHold.settle`). */
export const maskHoldReport = (rt: WebgpuPagesRuntime) => (pass: string) =>
  rt.diag.engineDiagnostic('scene-mask-hold', 'A pass failed to compile for the graph masks', {
    pass,
  })

/** The poses each session's deformation gives the trace (`tracedPoseSource`), made once a deformation. */
const poseSources = new WeakMap<SessionDeformation, PoseSource>()

/** The poses of `rt`'s deformed placements, none where the session deforms nothing. */
function posesOf(rt: WebgpuPagesRuntime) {
  const deformation = rt.vis.deformation
  if (!deformation) return undefined
  let source = poseSources.get(deformation)
  if (!source) poseSources.set(deformation, (source = tracedPoseSource(deformation)))
  return source
}

/** The placements of a session's cut that may have a pose (`posedRanks`), and what they were read from: the roots' list, its
 *  length and the compaction it holds (`ranksEpoch`), the roots with a record of their own, and the banked roots a frame plays. */
type PosedHeld = {
  roots: readonly unknown[]
  count: number
  epoch: number
  records: number
  playing: readonly unknown[]
  ranks: readonly number[]
}
const posedHeld = new WeakMap<SessionDeformation, PosedHeld>()

/**
 * The ranks of `rt`'s roots that may have a pose: those that place a run-time tree and read a record — their own
 * (`SessionDeformation.recordRanks`) or a bank's track (`tracks.playing`) —, increasing. Read again only once the roots grew, were
 * compacted, or the records or the banked roots changed: no image walks the cut's roots for them.
 * @internal Read by sceneTraceImagePoses.test.ts.
 */
export function posedRanks(
  rt: Pick<WebgpuPagesRuntime, 'layout'>,
  deformation: SessionDeformation,
) {
  const roots = rt.layout.selectionRoots,
    epoch = rt.layout.ranksEpoch,
    records = deformation.recordRanks,
    playing = deformation.tracks.playing
  const held = posedHeld.get(deformation)
  if (
    held?.roots === roots &&
    held.count === roots.length &&
    held.epoch === epoch &&
    held.records === records.length &&
    held.playing === playing
  )
    return held.ranks
  const ranks = new Set<number>()
  for (const rank of records) if (roots[rank]?.rayTracing) ranks.add(rank)
  for (const { rank } of playing) if (roots[rank]?.rayTracing) ranks.add(rank)
  const sorted = [...ranks].sort((a, b) => a - b)
  posedHeld.set(deformation, {
    roots,
    count: roots.length,
    epoch,
    records: records.length,
    playing,
    ranks: sorted,
  })
  return sorted
}

/** No placement has a pose. */
const NO_RANKS: readonly number[] = []
const NO_POSES: PoseSource = { trackOf: () => undefined, poseWords: () => 0, writePose: () => -1 }

/** The bytes the poses of a scene take at most, whatever the device holds; a power of two, as their room is. */
const POSE_BYTES_MOST = 64 * MIB
/** Said once a session: the placements past the poses' room, met at rest by the rays. */
const roomPassed = new WeakSet<WebgpuPagesRuntime>()

/** The words the poses of `rt`'s scene may take: what one binding leaves past the rest of the table, so that a crowd's poses never make the device
 *  refuse the scene's rays. */
function poseBudget(rt: WebgpuPagesRuntime) {
  const file = rayTracingOf(rt)
  const placements = rt.layout.selectionRoots.length
  // The table with the least room for poses, so that their index is counted, and with the copy words where the session draws copies.
  const others = file
    ? sceneTraceWords(file, placements, rt.run.gpuSelection, 1, rt.vis.drawsCopies).table * 4
    : 0
  const left = storageBufferCap(rt.gpu.device?.limits) - others
  return left < 4 ? 0 : floorPow2(Math.min(POSE_BYTES_MOST, left)) / 4
}

/** The images of a session a view still counts for after it drew, more than its views take turns by. */
const VIEW_KEPT = 32
/** The images the choice of the poses holds for: where an eye moves, and where none does, for what moves before them. */
const CHOICE_AGE = 8
const CHOICE_AGE_AT_REST = 60

/** A view that draws: its eye, the eye the choice was made by (none: it had no part in it), its last image, and whether it drew more than once — a capture alone chooses nothing. */
type ChoosingView = { eye: Float64Array; by?: Float64Array; drawn: number; again: boolean }
/** The placements by distance, once a session's poses pass their room: the ranks read, the views, the square of half the middle one's distance, and when they were chosen. */
type NearChoice = {
  from: readonly number[]
  views: Map<object, ChoosingView>
  jump: number
  chosen: number
  near: readonly number[]
}
const nearHeld = new WeakMap<WebgpuPagesRuntime, NearChoice>()

/** Notes in `held` that the view `rt` draws is at its eye now: the images the choice made by the eyes it holds is good for, none where one of them jumped. */
function choiceAge({ views, jump }: NearChoice, rt: WebgpuPagesRuntime) {
  const { eye } = rt.run.gate.cam,
    { frame } = rt.run,
    key = viewKey(rt.gpu)
  const view = views.get(key)
  if (!view) views.set(key, { eye: Float64Array.from(eye), drawn: frame, again: false })
  else {
    view.again ||= view.drawn !== frame
    view.eye.set(eye)
    view.drawn = frame
  }
  let age = CHOICE_AGE_AT_REST
  for (const [of, { eye, by, drawn, again }] of views) {
    if (frame - drawn > VIEW_KEPT) {
      views.delete(of)
      if (by) age = Math.min(age, CHOICE_AGE)
    } else if (again || by) {
      const moved = by ? distanceSqVector3(eye, by) : 1
      if (moved > 0) age = by && moved > jump ? 0 : Math.min(age, CHOICE_AGE)
      if (!age) return 0
    }
  }
  return age
}

/** The placements of `ranks`, the nearest to an eye first: that of any view that draws, for the views of a session share the poses. Chosen again now and then
 *  while one moves, at once where it jumps. */
function nearestFirst(rt: WebgpuPagesRuntime, ranks: readonly number[]) {
  const roots = rt.layout.selectionRoots,
    { frame } = rt.run
  let held = nearHeld.get(rt)
  if (!held) nearHeld.set(rt, (held = { from: [], views: new Map(), jump: 0, chosen: 0, near: [] }))
  const age = choiceAge(held, rt)
  if (held.from === ranks && frame - held.chosen < age) return held.near
  const all = [...held.views.values()],
    drawing = all.filter((view) => view.again || view.by)
  const by = drawing.length ? drawing : all
  for (const view of by) view.by = Float64Array.from(view.eye)
  const far = (rank: number) =>
    by.reduce(
      (least, { eye }) => Math.min(least, distanceSqVector3(roots[rank].world.elements, eye, 12)),
      Infinity,
    )
  const sorted = ranks
    .map((rank) => ({ rank, far: far(rank) }))
    .sort((a, b) => a.far - b.far || a.rank - b.rank)
  held.from = ranks
  held.chosen = frame
  held.jump = sorted[sorted.length >> 1].far / 4
  held.near = sorted.map(({ rank }) => rank)
  return held.near
}

/** @internal The placements of `ranks` whose poses the table has room for, all of them or the nearest, and the words they take (`posesWithin`). */
export function roomedPoses(rt: WebgpuPagesRuntime, ranks: readonly number[], source: PoseSource) {
  if (!ranks.length) return { ranks, room: 0 }
  const roots = rt.layout.selectionRoots,
    budget = poseBudget(rt)
  const all = posesWithin(roots, ranks, source, budget)
  if (all.count === ranks.length) return { ranks, room: all.room }
  const near = nearestFirst(rt, ranks)
  const { count, room } = posesWithin(roots, near, source, budget)
  if (!roomPassed.has(rt)) {
    roomPassed.add(rt)
    rt.diag.engineDiagnostic(
      'traced-poses-room',
      'The poses of the deformed objects pass their room in the table of the rays: the farthest are met at rest',
      { posed: count, asked: ranks.length },
    )
  }
  return { ranks: near.slice(0, count).sort((a, b) => a - b), room }
}

/** An image's poses: the frame they were read for, their source, the ranks that may have one and the words they take. */
type ImagePoses = { frame: number; source: PoseSource; ranks: readonly number[]; room: number }
const imagePosesHeld = new WeakMap<WebgpuPagesRuntime, ImagePoses>()

/** The poses of `rt`'s placements its traces read this image (`ImagePoses`), measured once an image whatever the traces that read
 *  them; none where the session deforms nothing or no placement of a run-time tree reads a record. */
function imagePoses(rt: WebgpuPagesRuntime) {
  const deformation = rt.vis.deformation
  if (!deformation?.any) return undefined
  let held = imagePosesHeld.get(rt)
  if (held?.frame !== rt.run.frame) {
    const source = posesOf(rt)!
    const { ranks, room } = roomedPoses(rt, posedRanks(rt, deformation), source)
    imagePosesHeld.set(rt, (held = { frame: rt.run.frame, source, ranks, room }))
  }
  return held.ranks.length ? held : undefined
}

/** The words the poses of `rt`'s deformed placements take in its traces (`posesWithin`): none where the session deforms nothing. */
export const imagePoseRoom = (rt: WebgpuPagesRuntime) => imagePoses(rt)?.room ?? 0

/**
 * THE SCENE TRACE `held` BROUGHT UP TO AN IMAGE: made once for its size and file (`ensureSceneTrace`; `why` says what the device's
 * budget refused), its any-hit test reading the atlas, the surfaces' records and the graph frame the rasters read and cutting by the
 * graph masks `maskHold` holds — until the atlas and the sampler are named, the stand-ins, and no placement marked masked —, its table
 * of placements brought level with the cut's roots — their copy words with them once this session draws copies of models' instances
 * (`WebgpuVisState.drawsCopies`, `sceneCopies.ts`): a session that draws none holds none, whatever another holds —, the poses of its
 * deformed placements written where a run-time tree of the scene deforms (`sceneTracePoses.ts`, their waves as last where `holdWaves`, the palettes of those that play a bank's
 * track copied by `copyPoses` before the rays) — and its parameters written for the image's `eye`. What the surface atlas's lighting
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
) {
  const selection = rt.run.gpuSelection
  const roots = rt.layout.selectionRoots
  const poses = imagePoses(rt)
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
  if (!sceneTrace) return made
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
  sceneTrace.writePoses(roots, poses?.ranks ?? NO_RANKS, poses?.source ?? NO_POSES, holdWaves)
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
 *  placements that play them (`copyPoses`). */
export function cullTracedPlacements(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  sceneTrace: SceneTrace,
  views: DagReadTables,
) {
  sceneTrace.copyPoses(encoder, rt.vis.concatPos)
  sceneTrace.cullPlacements(
    encoder,
    views,
    rt.run.gpuSelection?.previous,
    rt.run.gate,
    rt.vis.fadesCopies,
  )
}
