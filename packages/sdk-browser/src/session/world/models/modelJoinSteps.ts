/**
 * ONE MODEL'S JOIN OF THE RUNNING SESSION (`modelJoin.ts`, `reconcile`): a placement of a record
 * the session holds adds its rows and its cells alone; any other hands the session its record's
 * content — its cells first, then its sources all at once, then its world DAG —, what the
 * session does not take of it said by name and left out (`leftOut`), the model refused whole
 * where it takes none of its sources or nothing can be handed, its primed cells owed back
 * (`ModelFates.ended`).
 */
import { followFiles } from './modelJoinFiles.ts'
import type { DrawSource } from '../../../geometry/selection/drawSource.ts'
import { primitiveFinder } from '../../../scene/primitiveLookup.ts'
import { modelPartitions, type LoadedModel } from './loadedModel.ts'
import type { WorldModels } from './models.ts'
import { createDeferred } from '../../../../../sdk-core/src/runtime/deferred.ts'
import { refusalOf } from '../../../placement/engineSceneUpdates.ts'
import type { Held, JoinContext, ModelSession } from './modelJoin.ts'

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
export async function join(
  ctx: JoinContext,
  model: LoadedModel,
  entry: Held,
  session: ModelSession,
  members: ReadonlySet<LoadedModel>,
) {
  const joining = [model, entry] as const
  const refuse = (reason: string): false => (
    leftOut(ctx, joining, session, `the model ${model.record.manifestUrl}`, reason, true),
    false
  )
  // A throw anywhere refuses the model by name: it never stays joining, and its join settles; one
  // destroyed meanwhile, or refused once it primed its cells, gives back what its join took.
  ctx.fates.joined(model)
  try {
    await joinSteps(ctx, model, entry, session, members, refuse)
  } catch (error) {
    refuse(String(error))
  } finally {
    // Refused by the session that holds it once its cells were primed: its join owes them back.
    const refused = entry.state === 'refused' && ctx.held.get(model) === entry
    if (refused) followFiles(ctx, members, session)
    ctx.fates.ended(model, refused && entry.primed === true)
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
  refuse: (reason: string) => false,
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

/** What of `model` the session did not take — `what`, named whole, for `reason` — said by name
 *  and left out, the model refused (`Held.state`) where it is the model `whole`: whether it is, and
 *  the join goes on with the rest. Not once the session closed (`refusalOf`), nor once one opened
 *  meanwhile holds the model by its open: nothing said, that session takes it whole. */
function leftOut(
  ctx: JoinContext,
  [model, entry]: readonly [LoadedModel, Held],
  session: ModelSession,
  what: string,
  reason: string,
  whole = false,
) {
  const why = refusalOf(session, reason)
  if (!why || ctx.held.get(model) !== entry) return false
  if (whole) entry.state = 'refused'
  ctx.refused(what, why)
  return true
}

/** `source` handed to `session` by its primitive (`find`): why the session did not take it — its
 *  primitive missing among the reasons —, none where it did. A model's sources join by it, and a
 *  placement's material variants (`placedMaterials.ts`). */
export const placeSource = (
  session: ModelSession,
  find: ReturnType<typeof primitiveFinder>,
  source: DrawSource,
) => {
  const primitive = find({ meshes: source.mesh, primitives: source.primitives })
  return primitive
    ? session.addPlacements!(source, primitive)
    : `no primitive for mesh ${source.mesh}/${source.primitives ?? 0}`
}

type Drawn = ReturnType<WorldModels['drawsOf']>

/** `joining`'s sources `draws` handed to `session` all at once, each by its primitive (`find`),
 *  their answers read in their order: whether its join goes on. None waits for another to land: one
 *  after the other, a city's objects read their cover one at a time. None taken, the model is
 *  refused whole (`refuse`); else each one refused is said by name and left out (`leftOut`). A
 *  session closed meanwhile answers each its close: the next opening takes the model whole. */
async function joinSources(
  ctx: JoinContext,
  joining: readonly [LoadedModel, Held],
  session: ModelSession,
  [draws, find]: readonly [Drawn['draws'], ReturnType<typeof primitiveFinder>],
  refuse: (reason: string) => false,
) {
  const url = joining[0].record.manifestUrl
  const refusals: [what: string, reason: string][] = []
  const reasons = await Promise.all(draws.map((source) => placeSource(session, find, source)))
  for (const [at, source] of draws.entries()) {
    const reason = reasons[at]
    if (!reason) continue
    if (!refusalOf(session, reason)) return false
    refusals.push([`the mesh ${source.mesh}/${source.primitives ?? 0} of ${url}`, reason])
  }
  if (refusals.length && refusals.length === draws.length) return refuse(refusals[0][1])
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
  refuse: (reason: string) => false,
) {
  const { models, write, settle } = ctx
  const opening = ctx.openings,
    joining = [model, entry] as const
  try {
    const why = unfit(model, session)
    if (why) return refuse(why)
    const { primitives, draws } = models.drawsOf(model)
    const roots = models.rootsOf(model) // its world DAG's pose is written with its meshes'
    write(model)
    // Its textures read the levels its own cache baked, as the open's read the session's.
    session.addTextureCaches?.(model.record.scene.textureCaches)
    const find = primitiveFinder(primitives)
    if (partitions.length) {
      await session.preparePartitions!(partitions, roots)
      // Refused whole from now on, its join owes them back (`ModelFates.ended`): never left placed
      // and followed by none.
      entry.primed = true
      // Primed for this session alone: one opened meanwhile holds the model by its own open.
      if (ctx.openings === opening) ctx.primed.add(model.record)
    }
    if (!(await joinSources(ctx, joining, session, [draws, find], refuse))) return false
    // Its world DAG, once its sources wear its pages: the session draws it by the cut made over
    // every root. Refused, the cells are drawn by their objects alone, and it is said.
    for (const hold of roots) {
      const reason = await session.addWorldRoots?.(hold)
      if (!reason) continue
      const what = `the world DAG of ${model.record.manifestUrl}`
      if (!leftOut(ctx, joining, session, what, reason)) return false
    }
  } catch (error) {
    return refuse(String(error))
  }
  settle(model, entry, session, members)
  return true
}
