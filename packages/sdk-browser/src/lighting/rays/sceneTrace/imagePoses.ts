import { viewKey } from '../../../frame/backend/state/viewKey.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { MIB } from '../../../../../math/src/constants.ts'
import { floorPow2 } from '../../../../../math/src/scalar/integers.ts'
import { distanceSqVector3 } from '../../../../../math/src/vector/vector.ts'
import type { RayTracing } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import { tracedPoseSource, type SessionDeformation } from '../../../modules/deformation/engine.ts'
import { storageBufferCap } from '../../../session/memory/pools.ts'
import { posesWithin, type PoseSource } from './poseSource.ts'
import { leftOutOf, rayTracingOf, sceneHeldOf } from './runtimeRays.ts'
import { poseRoomLeft, sceneTraceWords, type SceneTrace } from './sceneTraceResources.ts'

// The placements whose poses an image's traces read, and how many of them the device has room for (`sceneTraceImage.ts`).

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
 *  length, the compaction it holds (`ranksEpoch`) and those let go for good (`rootsLeft`), the roots with a record of their own, those
 *  parked or drawn again (`rests`), and the banked roots a frame plays. */
type PosedHeld = {
  roots: readonly unknown[]
  count: number
  epoch: number
  left: number
  records: number
  rests: number
  leftOut: ReturnType<typeof leftOutOf>
  playing: readonly unknown[]
  ranks: readonly number[]
}
const posedHeld = new WeakMap<SessionDeformation, PosedHeld>()

/**
 * The ranks of `rt`'s roots that may have a pose: those that place a run-time tree and read a record — their own
 * (`SessionDeformation.recordRanks`) or a bank's track (`tracks.playing`) —, increasing. None let go for good (`ClusterRoot.left`) nor
 * parked by a class move (`ClusterRoot.retired`), nor whose tree the rays leave out (`leftOutOf`). Read again only once the roots grew, left, were
 * compacted, or the records, the banked roots or the trees left out changed: no image walks the cut's roots for them.
 */
export function posedRanks(
  rt: Pick<WebgpuPagesRuntime, 'layout'>,
  deformation: SessionDeformation,
) {
  const roots = rt.layout.selectionRoots,
    { ranksEpoch: epoch, rootsLeft: left } = rt.layout,
    records = deformation.recordRanks,
    playing = deformation.tracks.playing,
    rests = deformation.rests(),
    leftOut = leftOutOf(rt.layout)
  const held = posedHeld.get(deformation)
  if (
    held?.roots === roots &&
    held.count === roots.length &&
    held.epoch === epoch &&
    held.left === left &&
    held.records === records.length &&
    held.rests === rests &&
    held.leftOut === leftOut &&
    held.playing === playing
  )
    return held.ranks
  const ranks = new Set<number>()
  const add = (rank: number) => {
    const root = roots[rank]
    const tree = root?.rayTracing
    if (tree && !root.left && !root.retired && !leftOut?.has(tree)) ranks.add(rank)
  }
  records.forEach(add)
  for (const { rank } of playing) add(rank)
  const sorted = [...ranks].sort((a, b) => a - b)
  posedHeld.set(deformation, {
    roots,
    count: roots.length,
    epoch,
    left,
    records: records.length,
    rests,
    leftOut,
    playing,
    ranks: sorted,
  })
  return sorted
}

/** The bytes the poses of a scene take at most, whatever the device holds; a power of two, as their room is. */
const POSE_BYTES_MOST = 64 * MIB
/** Said once a session: the placements past the poses' room, met at rest by the rays. */
const roomPassed = new WeakSet<WebgpuPagesRuntime>()

/** The words the poses of `rt`'s scene may take: what one binding leaves past the rest of the table, so that a crowd's poses never make the device
 *  refuse the scene's rays. */
function poseBudget(rt: WebgpuPagesRuntime) {
  const file = sceneHeldOf(rt.layout) ?? rayTracingOf(rt)
  const placements = rt.layout.selectionRoots.length
  // The table with the least room for poses, so that their index is counted, and with the copy words where the session draws copies.
  const others = file
    ? sceneTraceWords(file, placements, rt.run.gpuSelection, 1, rt.vis.drawsCopies).table * 4
    : 0
  const left = storageBufferCap(rt.gpu.device?.limits) - others
  return left < 4 ? 0 : floorPow2(Math.min(POSE_BYTES_MOST, left)) / 4
}

/** The images a choice of the poses holds for while the eye stays: what deforms may come nearer to it. */
const CHOICE_IMAGES = 60

/** A view's choice of the poses, once they pass their room: the ranks read, the nearest to its eye first, the eye and the image it was made by, and the
 *  square of how far that eye may move before it is made again. */
type NearChoice = {
  from: readonly number[]
  near: readonly number[]
  eye: Float64Array
  chosen: number
  slack: number
}
const nearHeld = new WeakMap<object, NearChoice>()

/** The placements of `ranks`, the nearest to the eye of the view `rt` draws first: each view's own choice, a capture's as another's. Made again once the
 *  eye moved a quarter of the distance of the first placement left out: all that is within three quarters of it has its pose, the view still or not. */
function nearestFirst(rt: WebgpuPagesRuntime, ranks: readonly number[]) {
  const roots = rt.layout.selectionRoots,
    { frame, gate } = rt.run,
    { eye } = gate.cam,
    key = viewKey(rt.gpu)
  const held = nearHeld.get(key)
  if (
    held?.from === ranks &&
    frame - held.chosen < CHOICE_IMAGES &&
    distanceSqVector3(eye, held.eye) <= held.slack
  )
    return held
  const sorted = ranks
    .map((rank) => ({ rank, far: distanceSqVector3(roots[rank].world.elements, eye, 12) }))
    .sort((a, b) => a.far - b.far || a.rank - b.rank)
  const choice: NearChoice = {
    from: ranks,
    near: sorted.map(({ rank }) => rank),
    eye: Float64Array.from(eye),
    chosen: frame,
    slack: 0,
  }
  nearHeld.set(key, choice)
  return choice
}

/** @internal The placements of `ranks` whose poses fit `budget` words — the table's room, by default —, all of them or the nearest, and the
 *  words they take (`posesWithin`). */
export function roomedPoses(
  rt: WebgpuPagesRuntime,
  ranks: readonly number[],
  source: PoseSource,
  budget = ranks.length ? poseBudget(rt) : 0,
) {
  if (!ranks.length) return { ranks, room: 0 }
  const roots = rt.layout.selectionRoots
  const all = posesWithin(roots, ranks, source, budget)
  if (all.count === ranks.length) return { ranks, room: all.room }
  const choice = nearestFirst(rt, ranks),
    { near } = choice
  const { count, room } = posesWithin(roots, near, source, budget)
  choice.slack = distanceSqVector3(roots[near[count]].world.elements, choice.eye, 12) / 16
  if (!roomPassed.has(rt)) {
    roomPassed.add(rt)
    rt.diag.engineDiagnostic(
      'traced-poses-room',
      'The poses of the deformed objects pass their room in the table of the rays or in the memory budget: the farthest are met at rest',
      { posed: count, asked: ranks.length },
    )
  }
  return { ranks: near.slice(0, count).sort((a, b) => a - b), room }
}

/** An image's poses: the view and the frame they were read for, the trees the rays left out then, their source, the ranks that may have one and the words they take. */
type ImagePoses = {
  view: object
  frame: number
  leftOut: ReturnType<typeof leftOutOf>
  source: PoseSource
  ranks: readonly number[]
  room: number
}
const imagePosesHeld = new WeakMap<WebgpuPagesRuntime, ImagePoses>()

/** The poses of `rt`'s placements its traces read this image (`ImagePoses`), measured once an image whatever the traces that read
 *  them; none where the session deforms nothing or no placement of a run-time tree reads a record. */
function imagePoses(rt: WebgpuPagesRuntime) {
  const deformation = rt.vis.deformation
  if (!deformation?.any) return undefined
  const view = viewKey(rt.gpu),
    leftOut = leftOutOf(rt.layout)
  let held = imagePosesHeld.get(rt)
  // A tree the budget left out within the image (`fewerDeformed`) has no record in the table: no pose either.
  if (held?.frame !== rt.run.frame || held.view !== view || held.leftOut !== leftOut) {
    const source = posesOf(rt)!
    const { ranks, room } = roomedPoses(rt, posedRanks(rt, deformation), source)
    imagePosesHeld.set(rt, (held = { view, frame: rt.run.frame, leftOut, source, ranks, room }))
  }
  // Met at rest until the pass that poses the meshes runs: its compile starts with the first placement that asks it.
  if (!held.ranks.length || !rt.vis.deformationCompute?.traced.ready(rt.run.gate)) return undefined
  return held
}

/** The words the poses of `rt`'s deformed placements take in its traces (`posesWithin`): none where the session deforms nothing. */
export const imagePoseRoom = (rt: WebgpuPagesRuntime) => imagePoses(rt)?.room ?? 0

/**
 * The poses of `rt`'s image that the trace `held`, brought up to `file` and the cut, takes on `device`: all the image has where the trace holds
 * room for them, or can be made with it; else as many, the nearest first, as the device leaves room for (`poseRoomLeft`). A crowd's poses never
 * make the device refuse the rays of the whole scene: the farthest are met at rest, and said.
 */
export function admittedPoses(
  rt: WebgpuPagesRuntime,
  held: SceneTrace | undefined,
  device: GPUDevice,
  file: RayTracing,
) {
  const poses = imagePoses(rt)
  if (!poses || !rt.vis.deformation) return poses
  const placements = rt.layout.selectionRoots.length,
    { gpuSelection } = rt.run,
    left = poseRoomLeft(held, device, file, placements, gpuSelection, rt.vis.drawsCopies)
  if (poses.room <= left) return poses
  const { source } = poses
  const { ranks, room } = roomedPoses(rt, posedRanks(rt, rt.vis.deformation), source, left)
  return { ...poses, ranks, room }
}
