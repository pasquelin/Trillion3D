import { modelPartitions, releasePlacement, type LoadedModel } from './loadedModel.ts'
import type { ModelSession } from './modelJoin.ts'

/**
 * What a world still owes a model it draws, from its first join to the release of its rank once
 * destroyed (`releasePlacement`): whether it was destroyed, whether the world forgot it — no
 * entry of it held —, the joins of it still running — their cells may be primed at its rank —,
 * and its cells, to give back to the session that holds them — followed first when a join primed
 * them, which no frame follows —, until that session takes them or goes with them.
 */
type Fate = {
  destroyed: boolean
  forgotten: boolean
  joins: number
  cells?: { session: ModelSession; follow: boolean }
}

/** `model`'s cells given back to the session that holds them; one that refuses now — a capture
 *  under way — is asked again at the next settle. */
function giveCellsBack(model: LoadedModel, fate: Fate) {
  const { session, follow } = fate.cells!
  const partitions = modelPartitions(model)
  try {
    if (follow) session.followPartitions?.(partitions)
    session.leavePartitions?.(partitions)
    fate.cells = undefined
  } catch {
    // Kept: asked again.
  }
}

/** Gives back what can be of `model`: its cells, if their session takes them; its rank, once its
 *  world forgot it, no join of it runs and no cell of it is held. Returns whether nothing is owed
 *  any more. */
function settled(model: LoadedModel, fate: Fate) {
  if (fate.cells) giveCellsBack(model, fate)
  if (fate.joins || fate.cells || (fate.destroyed && !fate.forgotten)) return false
  if (fate.destroyed) releasePlacement(model)
  return true
}

/**
 * The fates of the models a world draws (`Fate`): each join counted, each destroy told, each
 * destroyed model forgotten — `forgetHeld` drops what the world holds of it — at a reconcile or an
 * opening, and its rank given back once nothing of it is held any more. A session that closes takes
 * the cells it held with it.
 */
export function createModelFates(forgetHeld: (model: LoadedModel) => void) {
  const fates = new Map<LoadedModel, Fate>()
  /** The session the world reconciles with, none until the first reconcile after an opening. */
  let current: ModelSession | undefined
  const fateOf = (model: LoadedModel) => {
    let fate = fates.get(model)
    if (!fate) fates.set(model, (fate = { destroyed: false, forgotten: false, joins: 0 }))
    return fate
  }
  const settle = (model: LoadedModel, fate: Fate) => settled(model, fate) && fates.delete(model)
  return {
    /** A join of `model` begins. */
    joined: (model: LoadedModel) => void fateOf(model).joins++,
    /** A join of `model` on `session` ended: destroyed meanwhile, the cells it primed on a session
     *  still open are given back. */
    ended(model: LoadedModel, session: ModelSession) {
      const fate = fateOf(model)
      fate.joins--
      if (fate.destroyed && session === current && modelPartitions(model).length)
        fate.cells = { session, follow: true }
      settle(model, fate)
    },
    /** `model` was destroyed: forgotten at the next reconcile or opening (`forget`). */
    told: (model: LoadedModel) => void (fateOf(model).destroyed = true),
    /** Forgets every model destroyed since — its cells given back to `session`; none runs, none
     *  holds them —, and gives back what was owed. */
    forget(session?: ModelSession) {
      if (session) current = session
      for (const [model, fate] of fates) {
        if (fate.destroyed && !fate.forgotten) {
          fate.forgotten = true
          forgetHeld(model)
          if (session && modelPartitions(model).length) fate.cells ??= { session, follow: false }
        }
        settle(model, fate)
      }
    },
    /** The session closed — an opening, the world disposed —: the cells it held went with it. */
    closed() {
      current = undefined
      for (const fate of fates.values()) fate.cells = undefined
    },
  }
}
