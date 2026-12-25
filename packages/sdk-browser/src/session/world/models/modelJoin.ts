import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { EngineSceneUpdates, PlacementGrowth } from '../../../placement/engineSceneUpdates.ts'
import type { MeshFile } from '../../../lighting/meshFiles.ts'
import type { PartitionCells } from '../../../geometry/partition/cells.ts'
import type { WorldRootsHold } from '../../../geometry/hlod/worldRoots.ts'
import {
  modelPartitions,
  modelsStanding,
  type LoadedModel,
  type ModelRecord,
} from './loadedModel.ts'
import { createModelFates } from './modelFates.ts'
import type { WorldModels } from './models.ts'
import type { createWorldPoses } from '../poses/poses.ts'
import { rootedUnder } from '../../../scene/host/world/rooted.ts'
import { createJoinFlights, type JoinFlights } from '../joinFlights.ts'
import { families } from '../../host/families.ts'
import type { Arrival } from '../leaving.ts'
import type { Walks } from './modelArrivalCode.ts'
import { join } from './modelJoinSteps.ts'

/** What a running session lends the models joining it: the engine's growth, how a joined source's
 *  pages draw, and the partitions it follows (`api/sceneApi.ts`). */
export type ModelSession = PlacementGrowth & {
  /** How a joined source's row draws (`EngineSceneUpdates.sourcePages`): the engine's own. */
  sourcePages?: EngineSceneUpdates['sourcePages']
  /** How a row a mesh waits on its hand-over to draws under the camera's last readback
   *  (`EngineSceneUpdates.sourceAsked`): the engine's own, the world's seats' read. */
  sourceAsked?: EngineSceneUpdates['sourceAsked']
  /** A row a mesh waited on its hand-over to, let go before it (`EngineSceneUpdates.sourceLetGo`):
   *  the engine's own, told by the world's seats. */
  sourceLetGo?: EngineSceneUpdates['sourceLetGo']
  /** The rows a mesh handed over draws from, told the rows it left: its motion measured from
   *  where the last drawn frame drew it (`EngineSceneUpdates['followPlacements']`). */
  followPlacements?: EngineSceneUpdates['followPlacements']
  /** `placedAgain`: the cells of a model placed again, whose rows the session reads already. */
  preparePartitions?(
    cells: readonly PartitionCells[],
    roots: readonly WorldRootsHold[],
    placedAgain?: boolean,
  ): Promise<void>
  followPartitions?(cells: readonly PartitionCells[]): void
  leavePartitions?(cells: readonly PartitionCells[]): void
}

/** Where a model stands in the session: being joined, refused by it, or held — drawn (`shown`),
 *  or parked (it left the scene: its rows are down and its cells let go) —; `primed` once its join
 *  primed its cells for the session, which a join that ends refused owes back (`ModelFates.ended`). */
export type Held = { state: 'joining' | 'refused' | 'parked' | 'shown'; primed?: boolean }

type Inputs = {
  scene: Object3D
  models: WorldModels
  poses: ReturnType<typeof createWorldPoses>
  /** Told, by name, what the session does not take. */
  refused: (what: string, reason: string) => void
}

/** What the joins of a models' set share: where each model and record stands, and the writes. */
export type JoinContext = {
  held: Map<LoadedModel, Held>
  /** The join of each record the session holds or takes: a later placement of it waits for it,
   *  then adds its rows alone. */
  records: Map<ModelRecord, Promise<boolean>>
  /** The records whose cells the session primed, its join refused after or not: its engine reads
   *  their rows. Held weakly: a record no model holds any more is let go. */
  primed: WeakSet<ModelRecord>
  /** The caches whose meshes' fields and imprints the session follows, by the record they are of
   *  (`PlacementGrowth.followMeshFiles`). */
  files: Map<ModelRecord, MeshFile>
  /** How many sessions opened: what a join knows the session it primed for by. */
  openings: number
  models: WorldModels
  refused: Inputs['refused']
  /** The model's rows written from the model as it stands. */
  write: (model: LoadedModel) => void
  /** What the world owes the models it draws, each join counted (`modelFates.ts`). */
  fates: ReturnType<typeof createModelFates>
  /** Once `model` joined: parked if it left the scene meanwhile, drawn else — unless a session
   *  opened meanwhile holds it by its own open (`opened`). */
  settle: (
    model: LoadedModel,
    entry: Held,
    session: ModelSession,
    members: ReadonlySet<LoadedModel>,
  ) => void
}

/** Parks `model`, which the scene lost — rows down, cells given back —, or draws it again, the
 *  scene took it back. */
function setParked(
  write: (model: LoadedModel) => void,
  model: LoadedModel,
  entry: Held,
  session: ModelSession,
  parked: boolean,
) {
  const partitions = modelPartitions(model)
  entry.state = parked ? 'parked' : 'shown'
  write(model)
  if (!partitions.length) return
  if (parked) session.leavePartitions?.(partitions)
  else session.followPartitions?.(partitions)
}

/**
 * THE MODELS OF A WORLD AND ITS RUNNING SESSION. A model the scene gained joins the session by the
 * functions the open runs on its content (`modelJoinSteps.ts`): its primitives enter the manifest,
 * its meshes — each a source with rows — are handed to the engine all at once
 * (`PlacementGrowth.addPlacements`, the function a batch joins by), its partitions are placed for
 * the view and followed from then on (`ModelSession.preparePartitions`, `followPartitions`: the
 * pages catalogued, the roots bound, the first cells placed, as the open does), its world DAG is
 * drawn once its sources are (`PlacementGrowth.addWorldRoots`). A model the scene lost keeps its
 * place: its rows are parked and its cells let go, and it draws again where the scene takes it
 * back. The session is never opened again for a model.
 *
 * Cost of a model of P primitives and C meshes: the open's cost of its content, once — the
 * engine's, per source; the first view's cells, read and placed; nothing of the models already
 * held. A model that leaves or returns: its C rows written, its cells let go or placed anew.
 */
export function createModelJoins(inputs: Inputs) {
  const { poses } = inputs
  const ctx = joinContext(inputs)
  /** The joins in flight. */
  const flights = createJoinFlights()
  const { held, records, fates } = ctx
  return {
    /** A session opens on `members`: every one of them is in it, a model destroyed meanwhile
     *  forgotten first. */
    opened(members: Iterable<LoadedModel>) {
      // The session before is gone, and the cells it held with it; the next takes those owed since.
      fates.closed(true)
      fates.forget()
      held.clear()
      records.clear()
      ctx.primed = new WeakSet()
      ctx.files.clear()
      ctx.openings++
      for (const model of members) {
        held.set(model, { state: 'shown' })
        records.set(model.record, Promise.resolve(true))
      }
    },
    ...leavingJoins(ctx, poses),
    /** The world is gone: what it owed the models destroyed is given back, its session's cells with
     *  it. */
    dispose() {
      fates.closed()
      fates.forget()
    },
    /** Settles once the joins in flight have; none, nothing. */
    get flying() {
      return flights.flying
    },
    /** The joins ended so far. */
    get ended() {
      return flights.ended
    },
    /** The models the scene holds now against those the session holds: a new one joins, one that
     *  left is parked — unless it `stays` drawn, what replaces it not drawn yet (`park`) —, one
     *  that returned is drawn again. */
    reconcile: (
      members: ReadonlySet<LoadedModel>,
      session?: ModelSession,
      stays?: (model: LoadedModel) => boolean,
    ) => reconcileJoins(ctx, flights, members, session, stays),
    /** The session's join of `record`, true once it holds its sources, while it holds or takes
     *  it; none for a record it never took. */
    record: (record: ModelRecord) => records.get(record),
  }
}

/** How the joins let a model go that the scene lost, while it drew or once destroyed — or that a
 *  change list brought, which what it took away waits on (`../leaving.ts`). */
function leavingJoins(ctx: JoinContext, poses: Inputs['poses']) {
  const { held, models, fates } = ctx
  return {
    /** `model`, which the scene listed, was destroyed — or a node above it — and is let go: its rows
     *  are hidden at once, never read from it again — its cells too, where the session drew them —,
     *  and the world forgets it at its next reconcile or opening (`ModelFates.forget`). What its
     *  world tells it to call (`watchPlacement`), once nothing it took away with it waits on what
     *  it brought. */
    told(model: LoadedModel) {
      poses.forgetModel(models, model)
      for (const cells of modelPartitions(model)) cells.show(false)
      fates.told(model)
    },
    /** Whether the session draws `model` (`Held`, `shown`). */
    shown: (model: LoadedModel) => held.get(model)?.state === 'shown',
    /** How far `model`, which a change set brought, draws (`Arrival`): coming while it joins or
     *  before its join begins; drawn once joined — the pages that cover it loaded before its roots
     *  joined the cut —, whole once every page of it is resident (`modelArrivalCode.ts`, its walk
     *  kept in the set's `walks`; its family's, fetched by the first set that awaits a model, drawn
     *  till it lands), or once refused by the session — said by name, it never draws. */
    arrival(model: LoadedModel, walks: Walks, session?: ModelSession): Arrival {
      const code = families.modelArrival.get()
      const state = held.get(model)?.state
      if (state !== 'shown') return state === 'refused' ? 'whole' : 'coming'
      return code?.drawnWhole(models.drawsOf(model), model, walks, session) ? 'whole' : 'drawn'
    },
    /** `model`, which the scene lost while it drew, is parked now, in the write before the frame
     *  that draws what replaces it. */
    park(model: LoadedModel, session: ModelSession) {
      const entry = held.get(model)
      if (entry?.state === 'shown') setParked(ctx.write, model, entry, session, true)
    },
  }
}

/** What the joins of a world read: its holds and records, its models, how a model's rows are
 *  written from it as it stands, what it owes the models it draws, and what a join ends on. */
function joinContext({ scene, models, poses, refused }: Inputs): JoinContext {
  const held = new Map<LoadedModel, Held>()
  const records: JoinContext['records'] = new Map()
  const write = (model: LoadedModel) => {
    model.updateWorldMatrix(true, false)
    poses.writeModel(models, model, rootedUnder(model, scene, true))
  }
  const ctx: JoinContext = {
    held,
    records,
    primed: new WeakSet(),
    files: new Map(),
    openings: 0,
    models,
    refused,
    write,
    fates: createModelFates(
      (model) => held.delete(model),
      (model) => records.has(model.record) || ctx.primed.has(model.record),
      refused,
    ),
    settle: (model, entry, session, members) => {
      if (model._alive && held.get(model) === entry)
        setParked(write, model, entry, session, !members.has(model))
    },
  }
  return ctx
}

/** Tells `session` whose meshes' fields and imprints the scene reads, where that changed: each
 *  record the scene holds a placement of, until none of its placements stands — one the scene lost
 *  keeps them, as it keeps its place. A joining model's are read beside its pages. */
function followFiles(ctx: JoinContext, members: ReadonlySet<LoadedModel>, session: ModelSession) {
  const { files, models } = ctx
  if (!session.followMeshFiles) return
  let changed = false
  for (const record of files.keys()) if (!modelsStanding(record)) changed = files.delete(record)
  for (const model of members) {
    const { record } = model
    if (files.has(record)) continue
    const { metadata, base } = record
    files.set(record, { metadata, base, offset: models.drawsOf(model).offset })
    changed = true
  }
  if (changed) session.followMeshFiles([...files.values()])
}

/** `createModelJoins`'s `reconcile`: the models destroyed forgotten, a session running or not;
 *  then each new member joins, each one back is drawn again, each one gone is parked but those that
 *  `stays` keeps drawn. */
function reconcileJoins(
  ctx: JoinContext,
  flights: JoinFlights,
  members: ReadonlySet<LoadedModel>,
  session?: ModelSession,
  stays?: (model: LoadedModel) => boolean,
) {
  const { held, write, fates } = ctx
  fates.forget(session)
  if (!session) return
  followFiles(ctx, members, session)
  // Copies placed while their model's one cell was still to read take its rows once it is,
  // grown in place, as a placement joining takes its own — written unless they stay as they were,
  // the scene lost them or destroyed them, never read again (`stays`).
  ctx.models.joinCells(session, (model, why) => {
    if (why) ctx.refused(`the copies of ${model.record.manifestUrl}`, why)
    else if (held.get(model)?.state !== 'refused' && !stays?.(model)) write(model)
  })
  for (const model of members) {
    const entry = held.get(model)
    if (!entry) {
      const joining: Held = { state: 'joining' }
      held.set(model, joining)
      flights.fly(join(ctx, model, joining, session, members))
    } else if (entry.state === 'parked') setParked(write, model, entry, session, false)
  }
  for (const [model, entry] of held)
    if (!members.has(model) && entry.state === 'shown' && !stays?.(model))
      setParked(write, model, entry, session, true)
}
