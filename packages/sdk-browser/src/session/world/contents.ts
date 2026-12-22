import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { createWorldCuts, type Cut } from './cuts.ts'
import { cameraView } from '../../camera/world.ts'
import { viewPerScan } from '../../geometry/work/host.ts'
import { firstMaterial } from '../../../../sdk-core/src/contracts/material.ts'
import { createWorldMaterials, type MaterialEntry } from './materials/materials.ts'
import { claimGraph } from '../../materials/graph/graphSaid.ts'
import { createDeclared } from './declared.ts'
import { createWorldBatches, type Seat } from './batches.ts'
import { createWorldRanks } from './ranks.ts'
import { createWorldModels } from './models/models.ts'
import { createWorldPoses } from './poses/poses.ts'
import type { Handed } from './poses/poseState.ts'
import type { Batch } from './seats.ts'
import { rootedUnder } from '../../scene/host/world/rooted.ts'
import { createModelJoins, type ModelSession } from './models/modelJoin.ts'
import { watchPlacement, type LoadedModel } from './models/loadedModel.ts'
import { createWorldMembers } from './members.ts'
import { modelTarget, worldPlacedTargets } from './models/placedTargets.ts'
import { worldAssemblies } from './worldAssemblies.ts'
import type { AssemblyHooks } from './assemblies/assemblyState.ts'
import { stepSpan } from './residentWait.ts'
import { leave, settle, waits, type Arrival, type Leavings } from './leaving.ts'
import type { Walks } from './models/modelArrivalCode.ts'
import { isLoadedModel } from '../../../../sdk-core/src/world/object/instances.ts'
import { msOn } from './quietWindow.ts'
import {
  noticeFolds,
  noticeNotDrawn,
  noticeDomainNotDrawn,
  noticeOverrideNotDrawn,
  noticeRefused,
  type WorldNotices,
} from '../../diagnostic/world/worldNotices.ts'
import { createPlacedMaterials } from './models/placedMaterials.ts'
import type { RootTarget } from '../../api/query/types.ts'

type Resolved = { cut: Cut; entry: MaterialEntry } | null

/**
 * What a world's scene draws, held as tables: each mesh resolved to its geometry resource and
 * its material entry (`resolve`, asynchronous — a resource is cut off the frame), then seated on
 * a row of its batch (`seat`, synchronous, before a frame). What the scene gains after the session
 * opened joins it in place — full rows grown (`growHeld`), a resource it does not read handed to it
 * (`joinNew`), a model with its partitions (`models/modelJoin.ts`) —, and what the session cannot
 * take is said by name (`noticeRefused`): the scene never asks for an opening. A mesh given another
 * batch draws from the row it holds until its new one draws (`handOver`). Its cells merge once
 * quiet on `clock`, a world's on a fixed time step (`assemblies/assemblyState.ts`), else the wall
 * clock, which a hand-over waits on too; they ask the runtime's frames by `hooks`.
 */
export function createWorldContents(
  scene: Object3D,
  notices: WorldNotices,
  clock?: Float64Array,
  hooks: AssemblyHooks = {},
) {
  const state = newContentsState(scene, notices, clock, hooks)
  const { materials, members, stale } = state
  return joined(
    {
      ...contentsTables(state),
      ...contentsMaterials(state),
      moved: (node: Object3D) => moved(state, node),
      get seatEpoch() {
        return state.seatEpoch
      },
      /** Resolves what changed (`resolve`); `landed` hears each mesh ready to seat, `counted` the
       *  meshes read and landed. */
      resolve: (landed?: () => void, counted?: Counted) => resolve(state, landed, counted),
      seat: (session?: ModelSession) => seat(state, session),
      handOver: (session?: ModelSession) => handOver(state, session),
      /** A mesh's geometry or material was written: it is read again on the next resolve, its
       *  geometry's change heard on this frame (`dynamic/dynamic.ts`, `heard`). */
      stale(mesh: Mesh) {
        members.retype(mesh)
        stale.add(mesh)
        state.cuts.dynamic.heard(mesh.geometry)
      },
      /** Whether an entry was repainted since the last take (`repainted`). */
      get repaintPending() {
        return materials.repaintPending
      },
      get staleCount() {
        return stale.size
      },
      dispose: () => dispose(state),
      /** `parent`'s children changed: read at the next resolve. */
      changed: members.changed,
      /** A node entered the scene (`SceneLink.entered`). */
      entered: members.entered,
      /** Whether the session draws `model`: joined and shown (`ModelJoins.shown`). */
      modelDrawn: (model: object) => state.joins.shown(model as LoadedModel),
      /** Settles once the batches and models handed to the session have been taken or refused. */
      get joining() {
        return joining(state)
      },
      plan: () => plan(state),
      /** The surfaces of the meshes the last opening found on their way, read live by its session
       *  (`MeasuredWorldOptions.declared`), until they joined. */
      declared: state.declared.surfaces,
      /** The revision of the scene's shape: it moves whenever a node, a loaded model among them,
       *  entered or left (`members.ts`, `shape`). */
      get shape() {
        return members.shape
      },
    },
    contentsReading(state),
  )
}

/** What a session's first image may wait for, mesh by mesh (`contentsArriving`): the meshes a
 *  resolution reads, and the count of their changes; and the joins ended. */
function contentsReading(state: ContentsState) {
  return {
    /** The meshes the resolution under way reads and has not landed yet: what a session's first
     *  image may wait for, mesh by mesh (`contentsArriving`); none listed outside a pass's read. */
    get reading(): ReadonlySet<Mesh> | undefined {
      return state.reading
    },
    /** The meshes the next resolve reads (`stale`): what a session's first image may wait for
     *  while the pass under way runs on (`contentsArriving`). */
    get toRead(): ReadonlySet<Mesh> {
      return state.stale
    },
    /** Moves at each change of `reading` and `toRead`, in place too: what reads them keeps what it
     *  found while it stands (`contentsArriving`). */
    get listed() {
      return state.lists.listed
    },
    /** The joins ended so far (`joinFlights.ts`). */
    get joined() {
      return state.batches.ended + state.joins.ended + state.dressing.ended
    },
  }
}

/** The tables a world's contents hold, which its runtime, its link and its session read. */
function contentsTables(state: ContentsState) {
  const { batches, members, poses } = state
  return {
    cuts: state.cuts,
    /** The static placements merged cell by cell (`worldAssemblies.ts`). */
    assemblies: state.assemblies,
    /** The models it lists, watched for their destroy (`createModelWatch`). */
    watch: state.watch,
    /** What it draws still though the scene lost it, as a ray's filter names it — no ray meets
     *  it (`raycast.ts`), as none meets a primitive pending its delete —: the meshes and models its
     *  change sets keep drawn as they leave, destroyed or not, and those the frame took away (`went`),
     *  a model as its graph at its placement; none while nothing leaves. */
    leftBehind: () => (state.leavings.length || state.went.size ? leftBehind(state) : undefined),
    /** Placements of an instanced mesh written or counted: rows written before the next frame. */
    instances: poses.instances,
    /** The row each seated mesh holds. */
    seats: batches.seats,
    /** The meshes moving to a row that waits on its pages, and whether one still does: what a wait
     *  for the world's image waits for (`readiness.ts`, `handingOf`). */
    handing: batches.handing,
    waitsOnHandOver: batches.waitsOnHandOver,
    poses,
    /** The meshes wearing a volume material: no surface of theirs is drawn. */
    volumes: members.volumes,
    /** The meshes wearing a decal material: no surface of theirs is drawn. */
    decals: members.decals,
    /** The planar reflections, cube captures and fog spheres the scene holds (`members.ts`). */
    placedObjects: members.placedObjects,
    /** The models' graphs and their rows (`models/models.ts`). */
    models: state.models,
    /** The loaded models the scene holds now, nested ones included (`members.ts`). */
    loaded: members.models,
    /** The meshes the scene draws now, a page's own made in code among them (`members.ts`). */
    meshes: members.meshes,
    /** What the world lends the engine of them (`PlacedTargets`). */
    placed: worldPlacedTargets(members),
  }
}

/** How a world's contents take a material written in place: its values, a placement's dress, the
 *  entries repainted. */
function contentsMaterials(state: ContentsState) {
  const { materials, members } = state
  return {
    /** Only the values of the graph `mesh`'s material wears moved (`SceneLink.values`): written in
     *  place into the entry it resolved to (`MaterialsTable.writeValues`), the mesh neither read
     *  again nor seated. False where it must be read again (`stale`): a mesh of several materials,
     *  a volume's or a decal's — no surface of theirs draws it —, or a material its entry cannot
     *  take in place. */
    writeValues: (mesh: Mesh) =>
      !Array.isArray(mesh.material) &&
      !members.volumes.has(mesh) &&
      !members.decals.has(mesh) &&
      materials.writeValues(mesh.material),
    /** A material a placement of a model wears was set or written: read at the next seat. */
    restyle: (model: LoadedModel) => state.dressing.restyle(model),
    /** The material entries repainted in place since the last call (`materials/materials.ts`). */
    repainted: materials.takeRepainted,
    /** Writes them into their surfaces, read again by the open session (`MaterialsTable.repaint`). */
    repaint: materials.repaint,
  }
}

/** What a world's contents hold (`createWorldContents`). */
type ContentsState = {
  scene: Object3D
  notices: WorldNotices
  cuts: ReturnType<typeof createWorldCuts>
  materials: ReturnType<typeof createWorldMaterials>
  poses: ReturnType<typeof createWorldPoses>
  batches: ReturnType<typeof createWorldBatches>
  ranks: ReturnType<typeof createWorldRanks>
  models: ReturnType<typeof createWorldModels>
  members: ReturnType<typeof createWorldMembers>
  joins: ReturnType<typeof createModelJoins>
  /** What each placement of a model wears in its slots (`models/placedMaterials.ts`). */
  dressing: ReturnType<typeof createPlacedMaterials>
  assemblies: ReturnType<typeof worldAssemblies>
  resolved: Map<Mesh, Resolved>
  /** The surfaces of the meshes the last opening found on their way, until they joined
   *  (`declared.ts`): what its session's preparation chooses its programs by, beside its pages. */
  declared: ReturnType<typeof createDeclared>
  stale: Set<Mesh>
  /** The count of changes of `stale` and `reading` (`listed`). */
  lists: { listed: number }
  unseated: Set<Mesh>
  /** The meshes the pass of the resolution under way reads and has not landed yet (`resolve`):
   *  none outside its read, which names nothing. */
  reading: Set<Mesh> | undefined
  /** The resources the open session reads: their pages stay served. */
  held: Set<Cut>
  /** Moves whenever a seat may have changed (`SceneLink.seatEpoch`). */
  seatEpoch: number
  /** The loaded models it lists, watched for their destroy (`createModelWatch`). */
  watch: ReturnType<typeof createModelWatch>
  /** The clock its frames live, in milliseconds in its slot `[0]`, none for the wall clock
   *  (`createWorldContents`). */
  clock: Float64Array | undefined
  /** When the last hand-over that left a mesh, a dress or a change set waiting ran (`handOver`). */
  handed: number | undefined
  /** The meshes and models a change set took away while it brought others, drawn until those
   *  draw (`leaving.ts`). */
  leavings: Leavings
  /** The copies written hidden whatever their chain till they draw whole (`holdCopies`,
   *  `poses.ts`). */
  hidden: Set<Object3D>
  /** What the scene gained (`came`) and lost (`went`) since the last prologue: the frame's change
   *  set, applied there (`applyChanges`), as the GPU scene applies the adds and removes queued
   * between two frames together — each read meanwhile, a resource cut as soon
   *  as its mesh came, as a proxy is made at its add. */
  came: Set<Object3D>
  went: Set<Object3D>
  /** Whether a take since the last resolve found a light entered or left (`take`). */
  lit: boolean
  /** The meshes its resolves read (`total`) and those that landed (`completed`), over the world's
   *  life: each only moves forward (`resolve`). */
  read: { completed: number; total: number }
  /** The models destroyed that the world still draws: let go with the change set that takes them
   *  away (`letModelGo`) — at once, or once what it brought draws. */
  destroyed: Set<LoadedModel>
  /** The rows meshes moved to and let go before their hand-over (`seats.ts`, `letGo`), told the
   *  session at its next hand-over step (`tellLetGone`). */
  letGone: Seat[]
}

/** The loaded models a world lists, each watched for its destroy — its own or a node's above it:
 *  the world drops it from its members at once — gone with the frame's change set, one it gained
 *  this frame never drawn —, and its joins hide its rows (`ModelJoins.told`) as the change set that
 *  took it away lets it go (`letModelGo`): at the next prologue, or once what that set brought
 *  draws, the destroyed model drawn meanwhile as it stood, never read — as the GPU scene deletes a
 *  primitive in the update that applies its removal. Disposed, the world is told nothing and owes nothing: the call a
 *  model keeps of it holds none of its tables. */
function createModelWatch() {
  const ref: { state: ContentsState | null } = { state: null }
  const gone = (model: LoadedModel) => {
    const { state } = ref
    if (!state) return false
    if (state.members.drop(model) && !state.came.delete(model)) state.went.add(model)
    if (stays(state, model)) state.destroyed.add(model)
    else state.joins.told(model)
    // Forgotten at the next reconcile, which the scene may never ask for: it is asked here.
    watch.asked()
    return true
  }
  const watch = {
    /** Asks the reconcile that forgets a model destroyed: set by the runtime (`runtime.ts`). */
    asked: () => {},
    /** The world the watch tells. */
    bind: (state: ContentsState) => void (ref.state = state),
    listed: (model: LoadedModel) => watchPlacement(model, gone),
    dispose: () => void (ref.state = null),
  }
  return watch
}

/** `contentsTables`'s `leftBehind`, while something leaves. */
function leftBehind({ leavings, went }: ContentsState) {
  const left: RootTarget[] = []
  const name = (node: Object3D) =>
    void left.push(isLoadedModel<LoadedModel>(node) ? modelTarget(node) : node)
  for (const { leavers } of leavings) leavers.forEach(name)
  went.forEach(name)
  return left
}

/** The batches of a world's contents, worn as its materials make their surfaces; a join that
 *  settles with meshes waiting in its batch asks the seat pass that grows its rows (`hooks.wake`);
 *  the row a mesh moves to is written at its pose as it is taken, hidden until its hand-over, and
 *  noted in `letGone` as it is let go before it, for the session's next hand-over step. */
function worldBatches(
  {
    poses,
    materials,
    ranks,
    letGone,
  }: Pick<ContentsState, 'poses' | 'materials' | 'ranks' | 'letGone'>,
  refused: (what: string, reason: string) => void,
  hooks: AssemblyHooks,
) {
  return createWorldBatches(
    poses.touchRange,
    (entry, cut, twoSided) => materials.surfaceOf(entry, cut.drawn, twoSided),
    ranks,
    refused,
    () => hooks.wake?.(true),
    (mesh, seat) => {
      mesh.updateWorldMatrix(true, false)
      poses.writeHidden(mesh, seat)
    },
    (seat) => void letGone.push(seat),
  )
}

/** The view the page workers take a world's cuts by: its own camera (`CutOrder`), read once per
 *  post of their queue into one view (`viewPerScan`). */
function cutView(camera: AssemblyHooks['camera']) {
  if (!camera) return undefined
  const view = { eye: new Float64Array(3), axis: new Float64Array(3), up: new Float64Array(3) }
  return viewPerScan(() => cameraView(camera(), view))
}

/** A set of meshes whose every change, in place too, moves `lists.listed` (`contents.listed`). */
class ListedSet<T> extends Set<T> {
  readonly lists: { listed: number }
  constructor(lists: { listed: number }, items: Iterable<T> = []) {
    super()
    this.lists = lists
    for (const item of items) this.add(item)
  }
  override add(item: T) {
    if (!this.has(item)) this.lists.listed++
    return super.add(item)
  }
  override delete(item: T) {
    const had = super.delete(item)
    if (had) this.lists.listed++
    return had
  }
  override clear() {
    if (this.size) this.lists.listed++
    super.clear()
  }
}

/** The models of a world's contents: their graphs and rows, the watch on their destroy, their
 *  joins to the session and the materials their placements wear. */
function contentsModels(
  scene: Object3D,
  notices: WorldNotices,
  {
    ranks,
    poses,
    materials,
    refused,
  }: Pick<ContentsState, 'ranks' | 'poses' | 'materials'> & {
    refused: (what: string, reason: string) => void
  },
) {
  const worldModels = createWorldModels(ranks)
  const watch = createModelWatch()
  const joins = createModelJoins({ scene, models: worldModels, poses, refused })
  const dressing = createPlacedMaterials({
    ...{ models: worldModels, materials, refused, record: joins.record },
    write: (model) => poses.writeModel(worldModels, model, rootedUnder(model, scene, true)),
    notDrawn: (what, reason) => noticeOverrideNotDrawn(notices, what, reason),
  })
  return { worldModels, watch, joins, dressing }
}

/** The state of a world's contents: the cuts, materials, poses and ranks, and the batches, members
 *  and joins built over them; its assemblies ask the runtime by `hooks`. */
function newContentsState(
  scene: Object3D,
  notices: WorldNotices,
  clock: Float64Array | undefined,
  hooks: AssemblyHooks,
): ContentsState {
  const cuts = createWorldCuts(notices, clock, cutView(hooks.camera)),
    lists = { listed: 0 },
    materials = materialsTelling(notices),
    hidden = new Set<Object3D>(),
    poses = createWorldPoses({
      held: hidden,
      keeps: (model) => stays(state, model),
      // The rows a mesh moves to follow it with the one it is drawn from, hidden.
      movesOf: (mesh) => batches.movesOf(mesh),
    })
  const ranks = createWorldRanks()
  const refused = (what: string, reason: string) => noticeRefused(notices, what, reason)
  const parts = { ranks, poses, materials, refused }
  const { worldModels, watch, joins, dressing } = contentsModels(scene, notices, parts)
  const letGone: Seat[] = []
  const batches = worldBatches({ poses, materials, ranks, letGone }, refused, hooks)
  const state: ContentsState = {
    // A merged cell's mesh stands in no scene: it is shown wherever it is seated once live (`shownIn`).
    assemblies: worldAssemblies({
      batches,
      shown: (mesh) => !hidden.has(mesh) && rootedUnder(mesh, scene, true),
      touch: poses.touch,
      writeOwner: (owner) => writeRow(state, owner),
      hold: (cut, held) => cuts.hold(cut, held),
      release: (cut) => cuts.release(cut),
      clock,
      ...hooks,
    }),
    ...{ scene, notices, cuts, materials, poses, ranks, letGone },
    models: worldModels,
    batches,
    members: createWorldMembers(scene, (model) => (watch.listed(model), dressing.restyle(model))),
    watch,
    joins,
    dressing,
    resolved: new Map(),
    declared: createDeclared(materials),
    stale: new ListedSet(lists),
    lists,
    unseated: new Set(),
    reading: undefined,
    held: new Set(),
    seatEpoch: 0,
    clock,
    handed: undefined,
    ...{ leavings: [], hidden, came: new Set(), went: new Set(), destroyed: new Set(), lit: false },
    read: { completed: 0, total: 0 },
  }
  watch.bind(state)
  return state
}

/** `node` moved, hid, showed or changed how it casts: its rows are written again before the next
 *  frame, and the merged cells under it are undone. */
function moved(state: ContentsState, node: Object3D) {
  state.poses.moved(node)
  state.assemblies.moved(node)
}

/** `mesh`, which left the scene, let go: no seat, no resource, nothing of it to read — `stale` is
 *  emptied by a resolve alone, which a headless world never runs (`runtime.ts`). */
function forget(state: ContentsState, mesh: Mesh) {
  state.seatEpoch++
  state.assemblies.left(mesh)
  state.resolved.delete(mesh)
  state.unseated.delete(mesh)
  state.stale.delete(mesh)
  state.cuts.leave(mesh)
  state.batches.unseat(mesh)
}

/** The world is gone: the surfaces and textures it built are given back, and what it owes the
 *  models destroyed it still drew. */
function dispose(state: ContentsState) {
  state.materials.dispose()
  state.watch.dispose()
  for (const model of state.destroyed) letModelGo(state, model)
  state.joins.dispose()
}

/** Whether the session draws `node` from rows, held hidden or not: a mesh seated on one, a model
 *  shown (`ModelJoins.shown`) — destroyed or not, as it stood. */
const drawing = (state: ContentsState, node: Object3D) =>
  isLoadedModel<LoadedModel>(node)
    ? state.joins.shown(node)
    : (state.batches.seats.get(node as Mesh)?.row ?? -1) >= 0

/** Whether `node`, which the scene lost, is drawn still: taken away this frame, leaving, or — a
 *  model — destroyed meanwhile; what its change set lets go (`letGo`), none else. */
const stays = (state: ContentsState, node: Object3D) =>
  state.went.has(node) ||
  state.destroyed.has(node as LoadedModel) ||
  waits(state.leavings, node, 'leavers')

/** What entered and left the scene since the last take joins the frame's change set (`queue`);
 *  the meshes that entered or moved between parents are read by the next resolve (`stale`), and a
 *  light that entered or left is said by it (`lit`). A resolve takes as it starts; the prologue
 *  takes what none took yet (`handOver`), so that the change set it applies holds every change
 *  made before its image, a resource read as soon as a resolve can. */
function take(state: ContentsState) {
  const { added, removed, moved, lights, models } = state.members.take()
  queue(state, added, removed, models)
  for (const list of [added, moved]) for (const mesh of list) state.stale.add(mesh)
  state.lit ||= lights
}

/** What hears the meshes a world's resolves read and landed (`resolve`): what a person waits for
 *  before its first session opens (`runtime.ts`, `worldResolution`). */
type Counted = (completed: number, total: number) => void

/** Resolves the meshes that entered the scene, moved between parents or were written (`take`).
 *  Each mesh is ready to seat as soon as its own resource lands, `landed` told: a mesh cut at once
 *  never waits for the slowest cut of its burst. `counted` hears the meshes read as a pass that
 *  reads any starts, and each as it lands, over the world's life (`read`): both counts only move
 *  forward, and the landed reach the read once the pass is through — those a throw leaves to the
 *  next pass counted out. True when a light entered or left with them. */
async function resolve(state: ContentsState, landed?: () => void, counted?: Counted) {
  const { members, stale, cuts, materials, read } = state
  take(state)
  const lights = state.lit
  state.lit = false
  const reading = [...stale].filter((mesh) => members.meshes.has(mesh))
  stale.clear()
  // A mesh read again is seated by this read alone: the resource its last read found, not seated
  // yet, may be released by this one (`createWorldCuts.of`) while a frame seats the others.
  reading.forEach((mesh) => state.unseated.delete(mesh))
  const waiting = (state.reading = new ListedSet(state.lists, reading))
  read.total += reading.length
  if (reading.length) counted?.(read.completed, read.total)
  const land = (mesh: Mesh, cut: Cut | null) => {
    if (waiting.delete(mesh)) counted?.(++read.completed, read.total)
    // One the scene lost meanwhile is seated no more; one its change set keeps drawn — a take of
    // the frame's prologue came between this read and its landing — is let go by that set alone.
    if (!members.meshes.has(mesh)) {
      if (!stays(state, mesh)) forget(state, mesh)
      return
    }
    state.resolved.set(
      mesh,
      cut && { cut, entry: materials.entryOf(firstMaterial(mesh.material)!) },
    )
    state.unseated.add(mesh)
    landed?.()
  }
  // Every resource is asked at once, its fresh read run at its turn of the main thread
  // (`cutContent.ts`, `createReadTurns`), each mesh landing as its own resource does: one whose read
  // fails lands refused (`createWorldCuts.of`), nothing to draw, what waits on it waiting no more.
  // Anything else that throws leaves the meshes not landed yet to the next resolution.
  await Promise.all(reading.map(async (mesh) => land(mesh, await cuts.of(mesh))))
    .catch((error) => {
      waiting.forEach((mesh) => stale.add(mesh))
      read.total -= waiting.size
      waiting.clear()
      throw error
    })
    .finally(() => {
      state.reading = undefined
      state.lists.listed++
    })
  // What the tables folded is said once, with the count of the burst that folded it.
  const folded = { geometries: cuts.counts.duplicates, materials: materials.counts.duplicates }
  noticeFolds(state.notices, folded)
  return lights
}

/** Whether `mesh`'s row is shown: a mesh of the scene while it and its ancestors are visible, a
 *  live merged cell's wherever it is seated. */
const shownIn = ({ scene, assemblies }: ContentsState, mesh: Mesh) =>
  assemblies.owns(mesh) || rootedUnder(mesh, scene, true)

/** Writes a seated mesh's world matrix and flag into its row; `handed`, the rows it was handed
 *  over from, its instances followed there (`poses/poseSeat.ts`, `writeSeat`). */
function writeRow(state: ContentsState, mesh: Mesh, handed?: Handed) {
  mesh.updateWorldMatrix(true, false)
  state.poses.writeSeat(mesh, state.batches.seats.get(mesh)!, shownIn(state, mesh), handed)
}

/**
 * Seats the meshes waiting in batches the session holds, their rows grown in place where the
 * session takes it (`grow`), each grown buffer's every row then sent again, and each mesh seated
 * writes its row.
 */
function growHeld(state: ContentsState, grow?: ModelSession) {
  const seated: Mesh[] = []
  writeSeated(
    state,
    state.batches.growHeld((mesh) => seated.push(mesh), grow),
    seated,
  )
}

/** Every row of each batch of `batches`, which joined or grew, sent again; then each mesh `seated`
 *  on them writes its row. */
function writeSeated(state: ContentsState, batches: readonly Batch[], seated: readonly Mesh[]) {
  for (const batch of batches) state.poses.touchRange(batch, 0, batch.rows!.capacity - 1)
  seated.forEach((mesh) => writeRow(state, mesh))
}

/** Seats the meshes resolved since the last call, writing the rows that were free, then — on a
 *  session that grows its buffers, `grow` — those a full buffer made wait. A blended or
 *  transmissive surface takes a row like any other: the session draws each row of it as its own
 *  blended draw, ordered by depth. */
function seat(state: ContentsState, session?: ModelSession) {
  const { batches, unseated } = state
  state.seatEpoch++
  growHeld(state, session) // the meshes that waited first: a row freed since goes to them before new ones
  const seating = [...unseated]
  unseated.clear()
  for (const mesh of seating) {
    const entry = state.resolved.get(mesh)
    if (entry === undefined) continue
    if (!entry) {
      // Its cell gives its rows back before the row is parked.
      state.assemblies.left(mesh)
      batches.unseat(mesh)
      continue
    }
    if (batches.seat(mesh, entry.cut, entry.entry)) writeRow(state, mesh)
    state.assemblies.seated(mesh, batches.seats.get(mesh)!.batch)
  }
  growHeld(state, session)
  joinNew(state, session)
  // A model the scene lost stays drawn till its change set lets it go (`stays`, `letModelGo`).
  state.joins.reconcile(state.members.models, session, (model) => stays(state, model))
  // After the joins: a variant joins once its record's own join settled.
  state.dressing.seat(state.members.models, session)
  // The meshes the opening declared that landed or left no longer wait; once none does, the list
  // empties as their joins settle.
  state.declared.settle(
    (mesh) => !state.members.meshes.has(mesh) || state.resolved.has(mesh),
    () => joining(state),
  )
}

/** The batches the session was not opened with join it, their rows written first. */
function joinNew(state: ContentsState, grow?: ModelSession) {
  const seated: Mesh[] = []
  const joined = state.batches.join((mesh) => seated.push(mesh), grow)
  for (const batch of joined) {
    // The session reads its resource from now on: its pages stay served, its rewritten vertices
    // are sent it (`Cut.held`).
    state.cuts.hold(batch.cut, true)
    state.held.add(batch.cut)
  }
  writeSeated(state, joined, seated)
}

/**
 * Each mesh given another batch is handed over to its new row once `session` draws it with the
 * pages the camera asks of it resident (`handMovesOver`), the meshes that left with others entering go once those draw
 * (`letLeaversGo`), and the batches their last wearer left leave it (`letGoEmptied`). What joined
 * the session since its last image joins its cut first, as that image's entry would join it
 * (`PlacementGrowth.joinLanded`): a row is handed over in the image that follows its join. True
 * while a mesh waits on a frame.
 */
function handOver(state: ContentsState, session?: ModelSession) {
  session?.joinLanded?.()
  // What changed since the last resolve took, taken now — read by the resolve it asks —, then the
  // frame's change set: what it takes away leaves now, or once what it brings draws.
  if (state.members.pending) {
    take(state)
    state.watch.asked()
  }
  if (state.came.size || state.went.size) applyChanges(state, session)
  // The rows let go since leave the camera's ask list before any row is asked for: one a mesh took
  // again is asked for anew.
  tellLetGone(state, session)
  // Counted on its frames' clock while a mesh, a dress or a change set waits (`stepSpan`): read
  // then alone.
  const waiting = state.batches.moving || state.dressing.waiting || state.leavings.length > 0
  const t = waiting ? msOn(state.clock) : 0,
    dt = waiting ? stepSpan(t, state.handed) : 0
  // Each step that makes a closure is called only while it has work: a function's context is made
  // as it starts, whatever it returns — an idle frame makes none.
  const moving = state.batches.moving && handMovesOver(state, dt, session)
  // A change set waits on what it brought, warmed a few frames at most once all of it draws.
  const leaving = state.leavings.length > 0 && letLeaversGo(state, dt, session)
  // Those the hand-overs and the leavers let go, before any source of theirs is.
  tellLetGone(state, session)
  if (leaving || state.hidden.size) holdCopies(state)
  // A session that cannot let go of a source keeps them all until the next opening (`plan`).
  if (session?.releasePlacements && state.batches.emptied) letGoEmptied(state, session)
  // A placement given another material is shown in it once it draws, as a mesh is.
  const dressing = state.dressing.handOver(session, dt)
  state.handed = moving || dressing || leaving ? t : undefined
  return dressing || moving || leaving
}

/** The rows meshes moved to and let go before their hand-over (`letGone`) leave the camera's ask
 *  list (`EngineSceneUpdates.sourceLetGo`): its cut walks them for no page any more, and a mesh that
 *  takes one again is asked for anew. A step with no session tells none; a session opened since
 *  lists none of the rows the last one let go, and is told of them as of any row it never listed.
 *  None let go: nothing read. */
function tellLetGone({ letGone }: ContentsState, session?: ModelSession) {
  if (!letGone.length) return
  const told = session?.sourceLetGo
  if (told)
    for (let k = 0; k < letGone.length; k++) {
      const { batch, row } = letGone[k]
      if (batch.rows) told(batch.rows, row)
    }
  letGone.length = 0
}

/** The meshes and models that left with others entering, let go in this write once those draw
 *  whole, or drew `WARMUP_FRAMES` frames — as `session` draws them (`batches.arrival`,
 *  `ModelJoins.arrival`), or nothing to draw (`leaving.ts`) —, or their set waited `LIVE_MS`, this
 *  call a frame `dt` long on its frames' clock. True while a set still waits. */
function letLeaversGo(state: ContentsState, dt: number, session?: ModelSession) {
  const resident = session?.sourceResident
  const arrival = (node: Object3D, walks: Walks): Arrival =>
    isLoadedModel<LoadedModel>(node)
      ? state.joins.arrival(node, walks, session)
      : state.resolved.get(node as Mesh) === null
        ? 'whole'
        : state.batches.arrival(node as Mesh, resident)
  let told = false
  for (const node of settle(state.leavings, arrival, dt)) told = letGo(state, node, session) || told
  // Forgotten at the next reconcile, which the scene may never ask for: it is asked here.
  if (told) state.watch.asked()
  return state.leavings.length > 0
}

/**
 * What a take found the scene gained and lost joins the frame's change set (`came`, `went`): a node
 * gained then lost before a prologue is never drawn — a mesh let go now, a model parked by the
 * reconcile —, one lost then gained back stays as it is. A model gained is held hidden from this
 * take until the prologue applies its set (`hidden`, `holdCopies`), as the GPU scene adds a
 * primitive at the update that applies the frame's changes: its join, which
 * starts before, writes it hidden from its first write — the rows of a placement the session draws
 * already, the cells its prime places and hands the session at once —, whether the set takes a
 * node away in this take or a later one; a model still joining is written by none but its join
 * (`flip`).
 */
function queue(
  state: ContentsState,
  added: Mesh[],
  removed: Mesh[],
  models: { added: LoadedModel[]; removed: LoadedModel[] },
) {
  const { came, went } = state
  for (const list of [added, models.added])
    for (const node of list) if (!went.delete(node)) came.add(node)
  for (const list of [removed, models.removed])
    for (const node of list)
      if (!came.delete(node)) went.add(node)
      else if (!isLoadedModel(node)) forget(state, node as Mesh)
  for (const model of models.added) if (came.has(model)) state.hidden.add(model)
}

/**
 * The frame's change set, applied before its image: what it took away leaves once all it brought
 * draws (`leaving.ts`) — a model `scene.load` added and the one it replaces, removed once the load
 * resolved, are one set —, at once when it brought none; what it brings back stays. While no set
 * waits, a set that only brings, or only takes away, makes none: what it took goes now.
 */
function applyChanges(state: ContentsState, session?: ModelSession) {
  const { came, went, leavings } = state
  state.came = new Set()
  state.went = new Set()
  const drawn = (node: Object3D) => !state.hidden.has(node) && drawing(state, node)
  const now =
    leavings.length || (came.size && went.size) ? leave(leavings, went, came, drawn) : went
  for (const node of now) letGo(state, node, session)
}

/**
 * The copies held hidden — written so whatever their chain (`hidden`, `poses.ts`), merged in no
 * cell — while a change set awaits them, and the models brought till the prologue applies their
 * set (`queue`), each one whose state flips written again in this write: a copy shown as what it
 * replaces leaves.
 */
function holdCopies(state: ContentsState) {
  for (const node of state.hidden)
    if (!waits(state.leavings, node, 'awaited')) flip(state, node, false)
  for (const { awaited } of state.leavings) for (const node of awaited) flip(state, node, true)
}

/** `node` held hidden, `on`, or no more: its rows written again where the session draws it, its
 *  merged cell undone or made again (`assemblies/`). A node destroyed is never written again: a
 *  mesh holds no row any more (`take`), a model's were hidden as its world let it go
 *  (`ModelJoins.told`), at the world it stood at. */
function flip(state: ContentsState, node: Object3D, on: boolean) {
  const { hidden } = state
  if (hidden.has(node) === on) return
  if (on) hidden.add(node)
  else hidden.delete(node)
  if (!node._alive || !drawing(state, node)) return
  if (!isLoadedModel<LoadedModel>(node)) writeRow(state, node as Mesh)
  else state.poses.writeModel(state.models, node, rootedUnder(node, state.scene, true))
  state.assemblies.moved(node)
}

/** `node`, which a change set took away, let go: a mesh forgotten, a model let go (`letModelGo`),
 *  true when it was destroyed. */
const letGo = (state: ContentsState, node: Object3D, session?: ModelSession) =>
  isLoadedModel<LoadedModel>(node)
    ? letModelGo(state, node, session)
    : (forget(state, node as Mesh), false)

/** `model`, which a change set took away, let go: destroyed, its rows hidden and its fate told
 *  (`ModelJoins.told`) — true —; else parked in this write where `session` draws it, else written
 *  hidden till the reconcile parks it, the scene holding it no more. */
function letModelGo(state: ContentsState, model: LoadedModel, session?: ModelSession) {
  if (state.destroyed.delete(model)) {
    state.joins.told(model)
    return true
  }
  if (session) state.joins.park(model, session)
  else state.poses.writeModel(state.models, model, false)
  return false
}

/**
 * The batches the session holds that their last wearer left (`batches.emptied`) — handed over, gone
 * from the world, a merged cell undone —, their join settled, leave the table (`seats.ts`,
 * `takeEmptied`) and `session` (`PlacementGrowth.releasePlacements`) — a mesh given another
 * material leaves its old batch of the same resource, whose records, classes and surface the
 * session holds no more —; the last of each resource leaves it with its pages, and the
 * resource, which no session reads any more, is let go as a mesh leaving it lets it go (`cuts.ts`,
 * `release`): its pages' bytes and its triangles.
 */
function letGoEmptied(state: ContentsState, session: ModelSession) {
  const { batches, held, cuts } = state
  let released = false
  batches.takeEmptied((batch, last) => {
    session.releasePlacements!(batch)
    released = true
    if (!last) return
    held.delete(batch.cut)
    cuts.hold(batch.cut, false)
  })
  if (released) keepWornEntries(state)
}

/** The material entries nothing wears any more are let go (`materials.keep`): none a mesh resolves
 *  to, a placement is handed over to (`dressing`) or a batch in the table is worn with — an edit
 *  that gave a mesh another entry lets the former go once its batch left, where the world kept
 *  every one, its copy of the material and its surfaces, till the next opening. */
function keepWornEntries(state: ContentsState) {
  const used = state.batches.entries()
  for (const resolved of state.resolved.values()) if (resolved) used.add(resolved.entry)
  for (const entry of state.dressing.entries()) used.add(entry)
  // Those of the surfaces the opening declares: the meshes on their way land on them (#1677).
  for (const entry of state.declared.entries) used.add(entry)
  state.materials.keep(used)
}

/**
 * Each mesh given another batch is handed over to its new row once `session` draws it with the
 * pages the camera asks of it resident (`seats.ts`, `handOver`): its new row written shown and the one it leaves parked in
 * the same write, its assemblies told the batch it now draws from, while one moves
 * (`batches.moving`). Its instances are followed from the rows it leaves, which the last drawn
 * frame drew them at, before that write lets them go (`Handed`). Counted on its frames' clock,
 * `dt` since its last step (`stepSpan`). True while one waits on a frame.
 */
function handMovesOver(state: ContentsState, dt: number, session?: ModelSession) {
  const { batches } = state
  const moved: [Mesh, Seat | undefined][] = []
  const pages = session?.sourceResident,
    asked = session?.sourceAsked,
    follow = session?.followPlacements
  const waiting = batches.handOver((mesh, left) => moved.push([mesh, left]), pages, dt, asked)
  // The seats it held are no parent's links any more (`PoseComposer.epoch`).
  if (moved.length) state.seatEpoch++
  for (const [mesh, left] of moved) {
    writeRow(state, mesh, left && follow && { from: left, follow })
    state.assemblies.seated(mesh, batches.seats.get(mesh)!.batch)
  }
  return waiting
}

/** What settles once the batches and models handed to the session have been taken or refused:
 *  none where nothing flies. */
function joining(state: ContentsState) {
  const { batches, joins, dressing } = state
  const flying = [batches.flying, joins.flying, dressing.flying].filter((flight) => !!flight)
  return flying.length ? Promise.all(flying) : undefined
}

/** The world's materials, telling `notices` what of them a surface does not draw: a parameter
 *  (`noticeNotDrawn`) or a material's domain (`noticeDomainNotDrawn`); what is said of the graph of
 *  a copy they make is said on `notices` alone (`claimGraph`). */
const materialsTelling = (notices: WorldNotices) =>
  createWorldMaterials(
    (parameter, reason) => noticeNotDrawn(notices, parameter, reason),
    (domain, reason) => noticeDomainNotDrawn(notices, domain, reason),
    (graph) => claimGraph(graph, notices),
  )

/** Sizes the batches and gathers what the next session opens on; marks it opened. Holds the
 *  resources it reads; `release` lets go of those only the session before read, once closed. */
function plan(state: ContentsState) {
  const { batches, scene, poses, members, cuts } = state
  state.seatEpoch++
  // It opens on what the scene holds: what the frame and its change sets took away goes — a model
  // destroyed among them told —, what they brought shows at the first prologue (`holdCopies`), a
  // model the frame brought at once — held by no set, it is written as it stands (`queue`).
  for (const node of state.went) letGo(state, node)
  for (const node of state.came) state.hidden.delete(node)
  state.came.clear()
  state.went.clear()
  for (const node of settle(state.leavings, () => 'whole')) letGo(state, node)
  const kept = batches.reopen()
  state.assemblies.reopened()
  scene.updateMatrixWorld()
  // Each wearer writes the rows it holds, once: an instanced mesh's every placement at once.
  for (const batch of kept)
    for (const mesh of batch.wearers) {
      const seat = batches.seats.get(mesh)
      if (seat && seat.row >= 0) poses.writeSeat(mesh, seat, shownIn(state, mesh))
    }
  // Each placement opens in the materials it wears, the variants none wears let go first.
  state.dressing.opened(members.models)
  for (const model of members.models) {
    state.models.rootsOf(model) // its draws, its world DAG's pose among them: written with them
    poses.writeModel(state.models, model, rootedUnder(model, scene, true))
  }
  poses.settle()
  // The meshes on their way — in the scene, their cut not landed — are declared to the session it
  // opens: it chooses its programs by them too, and each joins it as its cut lands (#1677).
  state.declared.declare([...members.meshes].filter((mesh) => !state.resolved.has(mesh)))
  state.joins.opened(members.models)
  keepWornEntries(state)
  const next = new Set(kept.map((batch) => batch.cut))
  for (const cut of next) cuts.hold(cut, true)
  const release = () => {
    for (const cut of state.held) if (!next.has(cut)) cuts.hold(cut, false)
    state.held = next
  }
  return {
    ...{ batches: kept, models: [...members.models], ranks: state.ranks },
    worldModels: state.models,
    release,
  }
}
