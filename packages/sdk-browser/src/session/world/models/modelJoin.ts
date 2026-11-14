import type { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import type { EngineSceneUpdates, PlacementGrowth } from '../../../placement/engineSceneUpdates.ts'
import type { PartitionCells } from '../../../geometry/partition/cells.ts'
import type { WorldRootsHold } from '../../../geometry/hlod/worldRoots.ts'
import { primitiveFinder } from '../../../scene/primitiveLookup.ts'
import { modelPartitions, type LoadedModel, type ModelRecord } from './loadedModel.ts'
import { createModelFates } from './modelFates.ts'
import type { WorldModels } from './models.ts'
import type { createWorldPoses } from '../poses/poses.ts'
import { rootedUnder } from '../../../scene/host/world/rooted.ts'
import { createDeferred, settledAll } from '../../../../../sdk-core/src/runtime/deferred.ts'
import { families } from '../../host/families.ts'
import { refusalOf } from '../../../placement/engineSceneUpdates.ts'
import type { Arrival } from '../leaving.ts'
import type { Walks } from './modelArrivalCode.ts'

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
 *  or parked (it left the scene: its rows are down and its cells let go). */
type Held = { state: 'joining' | 'refused' | 'parked' | 'shown' }

type Inputs = {
  scene: Object3D
  models: WorldModels
  poses: ReturnType<typeof createWorldPoses>
  /** Told, by name, what the session does not take. */
  refused: (what: string, reason: string) => void
}

/** What the joins of a models' set share: where each model and record stands, and the writes. */
type JoinContext = {
  held: Map<LoadedModel, Held>
  /** The join of each record the session holds or takes: a later placement of it waits for it,
   *  then adds its rows alone. */
  records: Map<ModelRecord, Promise<boolean>>
  /** The records whose cells the session primed, its join refused after or not: its engine reads
   *  their rows. Held weakly: a record no model holds any more is let go. */
  primed: WeakSet<ModelRecord>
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

/** Why the session cannot follow `model`'s partitions, if it cannot. */
const unfollowed = (model: LoadedModel, session: ModelSession) =>
  modelPartitions(model).length && !session.preparePartitions
    ? 'the session follows no partition added to it'
    : undefined
/** Why `model` cannot be handed to the session, if it cannot. */
const unfit = (model: LoadedModel, session: ModelSession) =>
  !session.addPlacements ? 'the session takes no source in place' : unfollowed(model, session)

/** Hands the model's content to the session: its cells first, then each source — or, a
 *  placement of a record the session holds already (`placeModel`), its rows and its cells
 *  alone: its sources, pages, images and world DAG are the session's already, its instance of
 *  the world DAG a row of its poses. */
async function join(
  ctx: JoinContext,
  model: LoadedModel,
  entry: Held,
  session: ModelSession,
  members: ReadonlySet<LoadedModel>,
) {
  const { held, refused } = ctx
  const refuse = (reason: string) => {
    if (held.get(model) !== entry) return // a session opened meanwhile holds the model by its open
    // A join its session's close ended refuses nothing (`refusalOf`): the next opening takes it.
    const why = refusalOf(session, reason)
    if (!why) return
    entry.state = 'refused'
    refused(`the model ${model.record.manifestUrl}`, why)
  }
  // A throw anywhere refuses the model by name: it never stays joining, and its join settles; one
  // destroyed meanwhile gives back what its join took.
  ctx.fates.joined(model)
  try {
    await joinSteps(ctx, model, entry, session, members, refuse)
  } catch (error) {
    refuse(String(error))
  } finally {
    ctx.fates.ended(model)
  }
}

/** `join`'s steps: a placement of a record the session holds its rows and cells alone, any other
 *  its record's content first. */
async function joinSteps(
  ctx: JoinContext,
  model: LoadedModel,
  entry: Held,
  session: ModelSession,
  members: ReadonlySet<LoadedModel>,
  refuse: (reason: string) => void,
) {
  const { held, records, models, write, settle } = ctx
  const partitions = modelPartitions(model)
  const taken = records.get(model.record)
  if (taken) {
    // Refused with its record: said of a placement still standing alone.
    if (!(await taken))
      return void (model._alive && refuse('the session refused the model it places again'))
    // Destroyed or forgotten meanwhile: nothing of it is placed.
    if (!model._alive || held.get(model) !== entry) return
    const why = unfollowed(model, session)
    if (why) return void refuse(why)
    // Its row of each source and of the world DAG's poses: a row past their buffers grows
    // them, and the session adds a root per new row — a new instance of the world DAG among
    // them.
    const grown = models.place(model, session)
    if (grown) return void refuse(grown)
    write(model)
    // Its cells share the rows the session reads for the record's other placements.
    if (partitions.length) await session.preparePartitions!(partitions, [], true)
    return settle(model, entry, session, members)
  }
  const { promise, resolve: took } = createDeferred<boolean>()
  records.set(model.record, promise)
  // Settled whatever happens, a throw included: a later placement of the record never waits
  // on a join that will not end.
  let done = false
  try {
    done = await content(ctx, model, entry, session, members, partitions, refuse)
  } finally {
    took(done) // not taken, let go — unless a session opened meanwhile holds it by its own open
    if (!done && records.get(model.record) === promise) records.delete(model.record)
  }
}

/** What of `model` the session did not take — `what`, for `reason` — said by name and left out:
 *  whether the join goes on with the rest. Not once the session closed (`refusalOf`), nor once one
 *  opened meanwhile holds the model by its open: nothing said, that session takes it whole. */
function leftOut(
  ctx: JoinContext,
  [model, entry]: readonly [LoadedModel, Held],
  session: ModelSession,
  what: string,
  reason: string,
) {
  const why = refusalOf(session, reason)
  if (!why || ctx.held.get(model) !== entry) return false
  ctx.refused(`${what} of ${model.record.manifestUrl}`, why)
  return true
}

type Drawn = ReturnType<WorldModels['drawsOf']>

/** `joining`'s sources `draws` handed to `session` one after the other, each by its primitive
 *  (`find`): whether its join goes on. None taken, the model is refused whole (`refuse`); else each
 *  one refused is said by name and left out (`leftOut`). A session closed meanwhile takes nothing
 *  more: the next opening takes the model whole. */
async function joinSources(
  ctx: JoinContext,
  joining: readonly [LoadedModel, Held],
  session: ModelSession,
  [draws, find]: readonly [Drawn['draws'], ReturnType<typeof primitiveFinder>],
  refuse: (reason: string) => void,
) {
  const refusals: [what: string, reason: string][] = []
  for (const source of draws) {
    const mesh = `${source.mesh}/${source.primitives ?? 0}`
    const primitive = find({ meshes: source.mesh, primitives: source.primitives })
    const reason = primitive
      ? await session.addPlacements!(source, primitive)
      : `no primitive for mesh ${mesh}`
    if (!reason) continue
    if (!refusalOf(session, reason)) return false
    refusals.push([`the mesh ${mesh}`, reason])
  }
  if (refusals.length && refusals.length === draws.length) return (refuse(refusals[0][1]), false)
  return refusals.every(([what, reason]) => leftOut(ctx, joining, session, what, reason))
}

/** The content of a record the session does not hold yet, handed through `model`: true once
 *  the session holds it — a source or its world DAG it refused said by name and left out, the
 *  rest joined and its cells followed all the same, as an open draws a model whose part it
 *  cannot read; refused whole when it takes none of its sources. */
async function content(
  ctx: JoinContext,
  model: LoadedModel,
  entry: Held,
  session: ModelSession,
  members: ReadonlySet<LoadedModel>,
  partitions: ReturnType<typeof modelPartitions>,
  refuse: (reason: string) => void,
) {
  const { models, write, settle } = ctx
  const opening = ctx.openings,
    joining = [model, entry] as const
  let primed = false
  /** Refused whole (`refuse`): the cells it primed handed back to the session, once — their rows
   *  parked, their reads let go —, never left placed and followed by none. A hand-back that throws
   *  is said as the refusal is; the fates give them back again once it is destroyed
   *  (`modelFates.ts`), a closed placement closing nothing twice. */
  const refuseWhole = (reason: string) => {
    refuse(reason)
    if (!primed || entry.state !== 'refused') return false
    primed = false
    session.leavePartitions?.(partitions)
    return false
  }
  try {
    const why = unfit(model, session)
    if (why) return refuseWhole(why)
    const { primitives, draws } = models.drawsOf(model)
    const roots = models.rootsOf(model) // its world DAG's pose is written with its meshes'
    write(model)
    // Its textures read the levels its own cache baked, as the open's read the session's.
    session.addTextureCaches?.(model.record.scene.textureCaches)
    const find = primitiveFinder(primitives)
    if (partitions.length) {
      await session.preparePartitions!(partitions, roots)
      primed = true
      // Primed for this session alone: one opened meanwhile holds the model by its own open.
      if (ctx.openings === opening) ctx.primed.add(model.record)
    }
    if (!(await joinSources(ctx, joining, session, [draws, find], refuseWhole))) return false
    // Its world DAG, once its sources wear its pages: the session draws it by the cut made over
    // every root. Refused, the cells are drawn by their objects alone, and it is said.
    for (const hold of roots) {
      const reason = await session.addWorldRoots?.(hold)
      if (reason && !leftOut(ctx, joining, session, 'the world DAG', reason)) return false
    }
  } catch (error) {
    return refuseWhole(String(error))
  }
  settle(model, entry, session, members)
  return true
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
 * functions the open runs on its content: its primitives enter the manifest, its meshes — each a
 * source with rows — are handed to the engine one after the other (`PlacementGrowth.addPlacements`,
 * the function a batch joins by), its partitions are placed for the view and followed from then on
 * (`ModelSession.preparePartitions`, `followPartitions`: the pages catalogued, the roots bound, the
 * first cells placed, as the open does), its world DAG is drawn once its sources are
 * (`PlacementGrowth.addWorldRoots`). A model the scene lost keeps its place: its rows are
 * parked and its cells let go, and it draws again where the scene takes it back. The session is
 * never opened again for a model.
 *
 * Cost of a model of P primitives and C meshes: the open's cost of its content, once — the
 * engine's, per source; the first view's cells, read and placed; nothing of the models already
 * held. A model that leaves or returns: its C rows written, its cells let go or placed anew.
 */
export function createModelJoins(inputs: Inputs) {
  const { poses } = inputs
  const ctx = joinContext(inputs)
  /** The joins in flight. */
  const flights = new Set<Promise<void>>()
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
      return settledAll(flights)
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

/** `createModelJoins`'s `reconcile`: the models destroyed forgotten, a session running or not;
 *  then each new member joins, each one back is drawn again, each one gone is parked but those that
 *  `stays` keeps drawn. */
function reconcileJoins(
  ctx: JoinContext,
  flights: Set<Promise<void>>,
  members: ReadonlySet<LoadedModel>,
  session?: ModelSession,
  stays?: (model: LoadedModel) => boolean,
) {
  const { held, write, fates } = ctx
  fates.forget(session)
  if (!session) return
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
      const done = join(ctx, model, joining, session, members).finally(() => flights.delete(done))
      flights.add(done)
    } else if (entry.state === 'parked') setParked(write, model, entry, session, false)
  }
  for (const [model, entry] of held)
    if (!members.has(model) && entry.state === 'shown' && !stays?.(model))
      setParked(write, model, entry, session, true)
}
