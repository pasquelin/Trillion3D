import { modelPartitions, releasePlacement, type LoadedModel } from './loadedModel.ts'
import { NO_SESSION } from '../../../geometry/partition/noSession.ts'
import { entryOf } from '../../../../../math/src/sequence/counts.ts'
import type { ModelSession } from './modelJoin.ts'

/**
 * What a world still owes a model it draws, from its first join to the release of its rank once
 * destroyed (`releasePlacement`): whether it was destroyed, whether the world forgot it — no
 * entry of it held —, the joins of it still running — their cells may be primed at its rank —,
 * and whether its cells are still placed, destroyed (`owed`): followed, or primed by a join.
 */
type Fate = {
  destroyed: boolean
  forgotten: boolean
  joins: number
  owed: boolean
}

const newFate = (): Fate => ({ destroyed: false, forgotten: false, joins: 0, owed: false })

/** `model`'s cells given back: to `session`, the one the world reconciles with when it holds the
 *  model's record, whose engine hears the rows parked — one that refuses now, a capture under way,
 *  is asked again at the next settle —; or, none, parked as they stand, no engine reading them
 *  (`NO_SESSION`). */
function giveCellsBack(
  model: LoadedModel,
  fate: Fate,
  session: ModelSession | undefined,
  said: Said,
) {
  const partitions = modelPartitions(model)
  if (!session) return void (fate.owed = !parked(model, partitions, said))
  try {
    session.leavePartitions?.(partitions)
  } catch {
    return // Kept: asked again.
  }
  fate.owed = false
}

/** How a world says what it could not do (`Inputs.refused`). */
type Said = (what: string, reason: string) => void

/** `model`'s `partitions` closed with no session to tell, each whatever another's close throws:
 *  whether all were. A throw is said, never cutting the opening or reconcile under way short, and
 *  the close asked again at the next settle. */
function parked(model: LoadedModel, partitions: ReturnType<typeof modelPartitions>, said: Said) {
  let all = true
  for (const cells of partitions)
    try {
      cells.close(NO_SESSION)
    } catch (error) {
      all = false
      said(`the cells of ${model.record.manifestUrl}`, `not let go: ${String(error)}`)
    }
  return all
}

/** A destroyed model's cells, if it has any, are owed. */
const owe = (model: LoadedModel, fate: Fate) =>
  void (fate.owed ||= modelPartitions(model).length > 0)

/** Gives back what can be of `model` once no join of it runs — one would place its cells again —:
 *  its cells, to the session the world reconciles with, or parked with none and none `awaited`;
 *  its rank, once its world forgot it and no cell of it is held. Returns whether nothing is owed
 *  any more. */
function settled(
  model: LoadedModel,
  fate: Fate,
  session: ModelSession | undefined,
  awaited: boolean,
  said: Said,
) {
  if (fate.owed && !fate.joins && (session || !awaited)) giveCellsBack(model, fate, session, said)
  if (fate.joins || fate.owed || (fate.destroyed && !fate.forgotten)) return false
  if (fate.destroyed) releasePlacement(model)
  return true
}

/** The cells still owed parked, no engine to tell; those a join still running places again are
 *  given back as it ends. */
function parkOwed(fates: ReadonlyMap<LoadedModel, Fate>, said: Said) {
  for (const [model, fate] of fates)
    if (fate.owed && !fate.joins) giveCellsBack(model, fate, undefined, said)
}

/**
 * The fates of the models a world draws (`Fate`): each join counted, each destroy told, each
 * destroyed model forgotten — `forgetHeld` drops what the world holds of it — at a reconcile or an
 * opening, its cells given back to the session the world reconciles with — or parked as the
 * session closes —, and its rank given back once nothing of it is held any more.
 */
export function createModelFates(
  forgetHeld: (model: LoadedModel) => void,
  holds: (model: LoadedModel) => boolean,
  said: Said,
) {
  const fates = new Map<LoadedModel, Fate>()
  /** The session the world reconciles with, none until the first reconcile after an opening; and
   *  whether one opens meanwhile — on the partitions of models destroyed since, which it follows
   *  till its first reconcile hands them back to it (`forget`). */
  let current: ModelSession | undefined,
    awaited = false
  const fateOf = (model: LoadedModel) => entryOf(fates, model, newFate)
  /** The session that takes `model`'s cells: the current, if it holds its record. */
  const taker = (model: LoadedModel) => (current && holds(model) ? current : undefined)
  const settle = (model: LoadedModel, fate: Fate) =>
    settled(model, fate, taker(model), awaited, said) && fates.delete(model)
  return {
    /** A join of `model` begins. */
    joined: (model: LoadedModel) => void fateOf(model).joins++,
    /** A join of `model` ended: destroyed meanwhile, or `refused` once it primed its cells, the
     *  cells it primed are given back — to whichever session the world reconciles with now, asked
     *  again where it refuses (`giveCellsBack`). */
    ended(model: LoadedModel, refused: boolean) {
      const fate = fateOf(model)
      fate.joins--
      if (fate.destroyed || refused) owe(model, fate) // a join may have placed them again
      settle(model, fate)
    },
    /** `model` was destroyed: its cells owed, it is forgotten at the next reconcile or opening
     *  (`forget`). */
    told(model: LoadedModel) {
      const fate = fateOf(model)
      fate.destroyed = true
      owe(model, fate)
    },
    /** Forgets every model destroyed since — none runs, none holds it —, and gives back what was
     *  owed: the cells to `session`, now the one the world reconciles with. */
    forget(session?: ModelSession) {
      if (session) {
        current = session
        awaited = false
      }
      for (const [model, fate] of fates) {
        if (fate.destroyed && !fate.forgotten) forgetHeld(model)
        fate.forgotten ||= fate.destroyed
        settle(model, fate)
      }
    },
    /** The session closed — an opening (`next`), the world disposed —: the cells still owed are
     *  parked now, before the next session reads the rows — no engine to tell, the next reads them
     *  as they stand. Its partitions outlive the session; a join still running owes them again as
     *  it ends, and a model destroyed from now on waits for the next session. */
    closed(next = false) {
      current = undefined
      awaited = next
      parkOwed(fates, said)
    },
  }
}
