import { joined } from '../../../../sdk-core/src/runtime/joined.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { createWorldCuts, type Cut } from './cuts.ts'
import { firstMaterial } from '../../../../sdk-core/src/contracts/material.ts'
import { createWorldMaterials, type MaterialEntry } from './materials/materials.ts'
import { createWorldBatches } from './batches.ts'
import { createWorldRanks } from './ranks.ts'
import { createWorldModels } from './models/models.ts'
import { createWorldPoses } from './poses/poses.ts'
import { rootedUnder } from '../../scene/host/world/rooted.ts'
import { createModelJoins, type ModelSession } from './models/modelJoin.ts'
import { watchPlacement, type LoadedModel } from './models/loadedModel.ts'
import { createWorldMembers } from './members.ts'
import { worldPlacedTargets } from './models/placedTargets.ts'
import { createWorldAssemblies } from './assemblies/assemblies.ts'
import type { AssemblyHooks } from './assemblies/assemblyState.ts'
import { stepSpan } from './residentWait.ts'
import { leave, settle, type Leavings } from './leaving.ts'
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import {
  noticeFolds,
  noticeNotDrawn,
  noticeDomainNotDrawn,
  noticeOverrideNotDrawn,
  noticeRefused,
  type WorldNotices,
} from '../../diagnostic/world/worldNotices.ts'
import { createPlacedMaterials } from './models/placedMaterials.ts'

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
  clock?: () => number,
  hooks: AssemblyHooks = {},
) {
  const state = newContentsState(scene, notices, clock, hooks)
  const { materials, members, stale } = state
  return joined({
    ...contentsTables(state),
    ...contentsMaterials(state),
    moved: (node: Object3D) => moved(state, node),
    get seatEpoch() {
      return state.seatEpoch
    },
    /** Resolves what changed (`resolve`); `landed` hears each mesh ready to seat. */
    resolve: (landed?: () => void) => resolve(state, landed),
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
    /** The world is gone: the surfaces and textures it built are given back. */
    dispose: () => (materials.dispose(), state.watch.dispose(), state.joins.dispose()),
    /** `parent`'s children changed: read at the next resolve. */
    changed: members.changed,
    /** A node entered the scene (`SceneLink.entered`). */
    entered: members.entered,
    /** Settles once the batches and models handed to the session have been taken or refused. */
    get joining() {
      return joining(state)
    },
    plan: () => plan(state),
    /** The revision of the scene's shape: it moves whenever a node, a loaded model among them,
     *  entered or left (`members.ts`, `shape`). */
    get shape() {
      return members.shape
    },
  })
}

/** The tables a world's contents hold, which its runtime, its link and its session read. */
function contentsTables(state: ContentsState) {
  const { batches, members, poses } = state
  return {
    cuts: state.cuts,
    /** The static placements merged cell by cell (`assemblies/assemblies.ts`). */
    assemblies: state.assemblies,
    /** The models it lists, watched for their destroy (`createModelWatch`). */
    watch: state.watch,
    /** Placements of an instanced mesh written or counted: rows written before the next frame. */
    instances: poses.instances,
    /** The row each seated mesh holds. */
    seats: batches.seats,
    poses,
    /** The meshes wearing a volume material: no surface of theirs is drawn. */
    volumes: members.volumes,
    /** The meshes wearing a decal material: no surface of theirs is drawn. */
    decals: members.decals,
    /** The planar reflections, reflection captures and local fog volumes the scene holds (`members.ts`). */
    placedObjects: members.placedObjects,
    /** The models' graphs and their rows (`models/models.ts`). */
    models: state.models,
    /** The loaded models the scene holds now, nested ones included (`members.ts`). */
    loaded: members.models,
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
  assemblies: ReturnType<typeof createWorldAssemblies>
  resolved: Map<Mesh, Resolved>
  stale: Set<Mesh>
  unseated: Set<Mesh>
  /** The resources the open session reads: their pages stay served. */
  held: Set<Cut>
  /** Moves whenever a seat may have changed (`SceneLink.seatEpoch`). */
  seatEpoch: number
  /** The loaded models it lists, watched for their destroy (`createModelWatch`). */
  watch: ReturnType<typeof createModelWatch>
  /** The clock its frames live, none for the wall clock (`createWorldContents`). */
  clock: (() => number) | undefined
  /** When the last hand-over that left a mesh or a dress waiting ran (`handOver`). */
  handed: number | undefined
  /** The meshes a change list took away while it brought others, drawn until those draw
   *  (`leaving.ts`). */
  leavings: Leavings
}

/** The loaded models a world lists, each watched for its destroy — its own or a node's above it:
 *  the world drops it from its members at once and its joins hide its rows (`ModelJoins.told`).
 *  Disposed, the world is told nothing and owes nothing: the call a model keeps of it holds none of
 *  its tables. */
function createModelWatch() {
  const ref: { state: ContentsState | null } = { state: null }
  const gone = (model: LoadedModel) => {
    if (!ref.state) return false
    ref.state.members.drop(model)
    ref.state.joins.told(model)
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

/** The batches of a world's contents, worn as its materials make their surfaces; a join that
 *  settles with meshes waiting in its batch asks the seat pass that grows its rows (`hooks.wake`). */
function worldBatches(
  { poses, materials, ranks }: Pick<ContentsState, 'poses' | 'materials' | 'ranks'>,
  refused: (what: string, reason: string) => void,
  hooks: AssemblyHooks,
) {
  return createWorldBatches(
    poses.touchRange,
    (entry, cut, twoSided) => materials.surfaceOf(entry, cut.drawn, twoSided),
    ranks,
    refused,
    () => hooks.wake?.(true),
  )
}

/** The state of a world's contents: the cuts, materials, poses and ranks, and the batches, members
 *  and joins built over them; its assemblies ask the runtime by `hooks`. */
function newContentsState(
  scene: Object3D,
  notices: WorldNotices,
  clock: (() => number) | undefined,
  hooks: AssemblyHooks,
): ContentsState {
  const cuts = createWorldCuts(notices, clock),
    materials = materialsTelling(notices),
    poses = createWorldPoses()
  const ranks = createWorldRanks()
  const refused = (what: string, reason: string) => noticeRefused(notices, what, reason)
  const worldModels = createWorldModels(ranks)
  const watch = createModelWatch()
  const joins = createModelJoins({ scene, models: worldModels, poses, refused })
  const dressing = createPlacedMaterials({
    ...{ models: worldModels, materials, refused, record: joins.record },
    write: (model) => poses.writeModel(worldModels, model, rootedUnder(model, scene, true)),
    notDrawn: (what, reason) => noticeOverrideNotDrawn(notices, what, reason),
  })
  const batches = worldBatches({ poses, materials, ranks }, refused, hooks)
  const state: ContentsState = {
    // A merged cell's mesh stands in no scene: it is shown wherever it is seated once live (`shownIn`).
    assemblies: createWorldAssemblies({
      batches,
      shown: (mesh) => rootedUnder(mesh, scene, true),
      touch: poses.touch,
      writeOwner: (owner) => writeRow(state, owner),
      hold: (cut, held) => cuts.hold(cut, held),
      release: (cut) => cuts.release(cut),
      clock,
      ...hooks,
    }),
    ...{ scene, notices, cuts, materials, poses, ranks },
    models: worldModels,
    batches,
    members: createWorldMembers(scene, (model) => (watch.listed(model), dressing.restyle(model))),
    watch,
    joins,
    dressing,
    resolved: new Map(),
    stale: new Set(),
    unseated: new Set(),
    held: new Set(),
    seatEpoch: 0,
    clock,
    handed: undefined,
    leavings: [],
  }
  watch.bind(state)
  // A resource that took its roots once its meshes were seated: they join their assemblies.
  cuts.rooted = (mesh) => {
    const seat = batches.seats.get(mesh)
    if (seat) state.assemblies.seated(mesh, seat.batch)
  }
  return state
}

/** `node` moved, hid, showed or changed how it casts: its rows are written again before the next
 *  frame, and the merged cells under it are undone. */
function moved(state: ContentsState, node: Object3D) {
  state.poses.moved(node)
  state.assemblies.moved(node)
}

function forget(state: ContentsState, mesh: Mesh) {
  state.seatEpoch++
  state.assemblies.left(mesh)
  state.resolved.delete(mesh)
  state.unseated.delete(mesh)
  state.cuts.leave(mesh)
  state.batches.unseat(mesh)
}

/** Resolves the meshes that entered the scene or were written; forgets those that left — drawn
 *  until those that entered with them draw (`leaving.ts`). Each mesh is ready to seat as soon as its
 *  own resource lands, `landed` told: a mesh cut at once never waits for the slowest cut of its
 *  burst. True when a light entered or left with them. */
async function resolve(state: ContentsState, landed?: () => void) {
  const { members, stale, cuts, materials } = state
  const { added, removed, lights } = members.take()
  const drawn = (mesh: Mesh) => (state.batches.seats.get(mesh)?.row ?? -1) >= 0
  for (const mesh of leave(state.leavings, removed, added, drawn)) forget(state, mesh)
  const reading = [...new Set([...added, ...stale])].filter((mesh) => members.meshes.has(mesh))
  stale.clear()
  // A mesh read again is seated by this read alone: the resource its last read found, not seated
  // yet, may be released by this one (`createWorldCuts.of`) while a frame seats the others.
  reading.forEach((mesh) => state.unseated.delete(mesh))
  const waiting = new Set(reading)
  const land = (mesh: Mesh, cut: Cut | null) => {
    waiting.delete(mesh)
    if (!members.meshes.has(mesh)) return forget(state, mesh)
    state.resolved.set(
      mesh,
      cut && { cut, entry: materials.entryOf(firstMaterial(mesh.material)!) },
    )
    state.unseated.add(mesh)
    landed?.()
  }
  // Every resource is read at once. A read that throws leaves the meshes not landed yet to the
  // next resolution.
  await Promise.all(reading.map(async (mesh) => land(mesh, await cuts.of(mesh)))).catch((error) => {
    waiting.forEach((mesh) => stale.add(mesh))
    throw error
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

/** Writes a seated mesh's world matrix and flag into its row. */
function writeRow(state: ContentsState, mesh: Mesh) {
  mesh.updateWorldMatrix(true, false)
  state.poses.writeSeat(mesh, state.batches.seats.get(mesh)!, shownIn(state, mesh))
}

/**
 * Seats the meshes waiting in batches the session holds, their rows grown in place where the
 * session takes it (`grow`), each grown buffer's every row then sent again, and each mesh seated
 * writes its row.
 */
function growHeld(state: ContentsState, grow?: ModelSession) {
  const seated: Mesh[] = []
  for (const batch of state.batches.growHeld((mesh) => seated.push(mesh), grow))
    state.poses.touchRange(batch, 0, batch.rows!.capacity - 1)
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
  state.joins.reconcile(state.members.models, session)
  // After the joins: a variant joins once its record's own join settled.
  state.dressing.seat(state.members.models, session)
}

/** The batches the session was not opened with join it, their rows written first. */
function joinNew(state: ContentsState, grow?: ModelSession) {
  const seated: Mesh[] = []
  for (const batch of state.batches.join((mesh) => seated.push(mesh), grow)) {
    state.poses.touchRange(batch, 0, batch.rows!.capacity - 1)
    // The session reads its resource from now on: its pages stay served, its rewritten vertices
    // are sent it (`Cut.held`).
    state.cuts.hold(batch.cut, true)
    state.held.add(batch.cut)
  }
  seated.forEach((mesh) => writeRow(state, mesh))
}

/**
 * Each mesh given another batch is handed over to its new row once `session` draws it with every
 * page resident (`handMovesOver`), the meshes that left with others entering go once those draw
 * (`letLeaversGo`), and the batches the hand-overs emptied leave it (`letGoEmptied`). What joined
 * the session since its last image joins its cut first, as that image's entry would join it
 * (`PlacementGrowth.joinLanded`): a row is handed over in the image that follows its join. True
 * while a mesh waits on a frame.
 */
function handOver(state: ContentsState, session?: ModelSession) {
  session?.joinLanded?.()
  // Counted on its frames' clock while a mesh, a dress or a leaver waits (`stepSpan`): read then
  // alone.
  const waits = state.batches.moving || state.dressing.waiting || state.leavings.length > 0
  const t = waits ? (state.clock?.() ?? cpuNow()) : 0,
    dt = waits ? stepSpan(t, state.handed) : 0
  const moving = handMovesOver(state, dt, session)
  if (state.leavings.length) letLeaversGo(state, dt, session)
  letGoEmptied(state, session)
  // A placement given another material is shown in it once it draws, as a mesh is.
  const dressing = state.dressing.handOver(session, dt)
  const leaving = state.leavings.length > 0
  state.handed = moving || dressing || leaving ? t : undefined
  return dressing || moving || leaving
}

/** The meshes that left with others entering, let go in this write once those are drawn as far
 *  as they will be — by `session` (`batches.settled`), or nothing to draw (`leaving.ts`). */
function letLeaversGo(state: ContentsState, dt: number, session?: ModelSession) {
  const arrived = (mesh: Mesh) =>
    state.resolved.get(mesh) === null || state.batches.settled(mesh, session?.sourceResident)
  for (const mesh of settle(state.leavings, arrived, dt)) forget(state, mesh)
}

/**
 * The batches a hand-over emptied, their join settled, leave the table (`seats.ts`,
 * `takeEmptied`); the last of each resource leaves `session` with its pages
 * (`PlacementGrowth.releasePlacements`), and the resource, which no session reads any more, is let
 * go as a mesh leaving it lets it go (`cuts.ts`, `release`): its pages' bytes and its triangles. A
 * session that cannot let go of a source keeps them all until the next opening (`plan`).
 */
function letGoEmptied(state: ContentsState, session?: ModelSession) {
  const { batches, held, cuts } = state
  if (!session?.releasePlacements || !batches.emptied) return
  batches.takeEmptied((batch, last) => {
    if (!last) return
    session.releasePlacements!(batch)
    held.delete(batch.cut)
    cuts.hold(batch.cut, false)
  })
}

/**
 * Each mesh given another batch is handed over to its new row once `session` draws it with every
 * page resident (`seats.ts`, `handOver`): its new row written shown and the one it leaves parked in
 * the same write, its assemblies told the batch it now draws from. Counted on its frames' clock,
 * `dt` since its last step (`stepSpan`). True while one waits on a frame.
 */
function handMovesOver(state: ContentsState, dt: number, session?: ModelSession) {
  const { batches } = state
  if (!batches.moving) return false
  const moved: Mesh[] = []
  const waiting = batches.handOver((mesh) => moved.push(mesh), session?.sourceResident, dt)
  // The seats it held are no parent's links any more (`PoseComposer.epoch`).
  if (moved.length) state.seatEpoch++
  for (const mesh of moved) {
    writeRow(state, mesh)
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
 *  (`noticeNotDrawn`) or a material's domain (`noticeDomainNotDrawn`). */
const materialsTelling = (notices: WorldNotices) =>
  createWorldMaterials(
    (parameter, reason) => noticeNotDrawn(notices, parameter, reason),
    (domain, reason) => noticeDomainNotDrawn(notices, domain, reason),
  )

/** Sizes the batches and gathers what the next session opens on; marks it opened. Holds the
 *  resources it reads; `release` lets go of those only the session before read, once closed. */
function plan(state: ContentsState) {
  const { batches, scene, poses, members, cuts } = state
  state.seatEpoch++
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
  state.joins.opened(members.models)
  const used = new Set<MaterialEntry>(
    [...state.resolved.values()].flatMap((r) => (r ? [r.entry] : [])),
  )
  for (const entry of state.dressing.entries()) used.add(entry)
  state.materials.keep(used)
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
