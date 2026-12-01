import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { pause } from '../../geometry/cluster/checked.ts'
import { link } from '../../geometry/cluster/connectivity.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { FAMILY_LOAD_FAILED_ID } from './familyLoadFailedId.ts'
import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { later } from '../../frame/scheduling.ts'

/** The imports of a family's round. */
export const HTTP_ATTEMPTS = 2
/** The origin the family chunks are served from, beside this module: the gate their imports pass. */
const ORIGIN = new URL(import.meta.url).origin

/** The refusal of a family's round: every attempt failed, the last `cause` kept. */
const loadRefused = (family: string, cause: unknown) =>
  new EngineError(
    'FAMILY_LOAD_FAILED',
    `${FAMILY_LOAD_FAILED_ID} FAMILY_LOAD_FAILED: the ${family} family did not load after ${HTTP_ATTEMPTS} attempts: ${String(cause)}`,
    { id: FAMILY_LOAD_FAILED_ID, family, attempts: HTTP_ATTEMPTS, cause },
  )

/** What is left of the pause a refusal at `refusedAt` keeps before the next round: the HTTP loader's
 *  longest wait (`RETRY_AFTER_CAP_MS`) on the engine's one CPU clock; none once it passed. */
const pauseLeft = (refusedAt: number) => RETRY_AFTER_CAP_MS - msSince(refusedAt)

/** Who waits for a family's module (`waitArrival`): each holder held weakly, with what tells it — a
 *  function of the holder that captures none of it —, so a holder let go leaves a dead reference
 *  alone, dropped as another is added and at each round; told, then forgotten, at the round that
 *  brings the module; told too at the end of each refused round's pause where it asks it
 *  (`paused`), and kept waiting. */
function arrivalWaiters<M>() {
  type Waiter = {
    holder: WeakRef<object>
    tell(holder: object, module: M): void
    paused?(holder: object): void
  }
  let waiting: Waiter[] = []
  const prune = () => void (waiting = waiting.filter(({ holder }) => holder.deref()))
  return {
    prune,
    add<H extends object>(
      holder: H,
      tell: (holder: H, module: M) => void,
      paused?: (holder: H) => void,
    ) {
      prune()
      waiting.push({
        holder: new WeakRef(holder),
        tell: tell as Waiter['tell'],
        paused: paused as Waiter['paused'],
      })
    },
    /** A refused round's pause ended: each holder that asks it told (`paused`), kept waiting. */
    pauseEnded() {
      prune()
      for (const { holder, paused } of waiting) {
        const held = holder.deref()
        if (held && paused) paused(held)
      }
    },
    tell(module: M) {
      const told = waiting
      waiting = []
      for (const { holder, tell } of told) {
        const held = holder.deref()
        if (held) tell(held, module)
      }
    },
  }
}

/** The refusals of a family's rounds (`onDemand`): the last one, told to `refused` as it is made,
 *  and the pause it keeps before the next round, whose end is told to `ended` — who waits for the
 *  module (`waitArrival`'s `paused`): a view at rest asks the next round. */
function refusalsOf(family: string, refused: (error: EngineError) => void, ended: () => void) {
  let refusal: EngineError | undefined,
    refusedAt = -Infinity,
    // Whether the end of a refused round's pause is timed (`pauseEnd`): one timer for every refusal.
    ending = false
  // Told once the pause has passed on the engine's clock, which `resting` reads: a timer that fired
  // before — timers and that clock drift apart, a later refusal moved the pause — is set again for
  // what is left.
  const pauseEnd = () => {
    const left = pauseLeft(refusedAt)
    if (left > 0) return void later(pauseEnd, left)
    ending = false
    ended()
  }
  return {
    /** The last round's refusal, none once the module arrived. */
    get refusal() {
      return refusal
    },
    /** What is left of the last refusal's pause: none once it passed. */
    pauseLeft: () => pauseLeft(refusedAt),
    /** A round refused, `cause` its last attempt's failure: its pause begins, `refused` told. */
    refuse(cause: unknown) {
      refusedAt = cpuNow()
      refusal = loadRefused(family, cause)
      if (!ending) later(pauseEnd, RETRY_AFTER_CAP_MS)
      ending = true
      refused(refusal)
    },
    /** The module arrived: no refusal kept. */
    forget: () => void (refusal = undefined),
  }
}

/** One round's imports of `load`, `HTTP_ATTEMPTS` at most, each behind the gate of the chunks'
 *  origin as `round` (`link.ready`): the module once one lands, else the last failure. */
async function imported<M>(load: () => Promise<M>, round: object) {
  let cause: unknown
  for (let tried = 0; tried < HTTP_ATTEMPTS; tried++) {
    const gate = link.ready(ORIGIN, round)
    if (gate && (await gate)) {
      cause = `cannot reach ${ORIGIN}: network or CORS`
      continue
    }
    try {
      const module = await load()
      // Passed a gate that was closed, it shows the origin answers.
      if (gate) link.answered(ORIGIN)
      return { landed: true as const, module }
    } catch (error) {
      cause = error
      link.dropped(ORIGIN, round) // its gate's probe, it may have been: another goes
    }
  }
  return { landed: false as const, cause }
}

/**
 * The engine's one on-demand loader: a module imported on its first use, which the
 * CDN bundle makes a chunk of its own (`scripts/build/bundle-fold.ts`) that a page without that family
 * never downloads. An import that fails is tried again at once, `HTTP_ATTEMPTS` in all — a failed
 * import carries no status: the network's, worth a second try —, each behind the connectivity
 * gate of the chunks' origin (`link.ready`): no import is sent while the reads of that origin wait
 * on the network, and one whose origin alone is cut off is a failed try. What still fails is a
 * `FAMILY_LOAD_FAILED` naming the family, told to `refused` once per round.
 * A refusal is not kept for the session: the next ask starts a new round, once the longest wait
 * of the HTTP loader (`RETRY_AFTER_CAP_MS`) has passed since it on the engine's one CPU clock
 * (`../../diagnostic/time/stopwatch.ts`). `get` starts the import and
 * answers the module once it has arrived, `undefined` until then; `held` answers it the same and
 * starts nothing, for a reader that must never fetch it; `waitArrival` tells a holder once it has,
 * whichever round brings it, and starts nothing either; `resting` says its last round was refused
 * and the pause before the next still runs — what a caller that may go on without it waits not
 * for —; `arrived` says it has;
 * `settled` answers the round in flight — one promise for the whole round, never rejected — and
 * `load` waits for the module itself, refused as the round was. A frame never reads a module that
 * has not arrived: what uses it waits for it first (`families.ts`).
 * @param family - The family's name, which its refusal names.
 * @param load - The module's dynamic import, a relative specifier as the bundle folds it.
 * @param refused - Told each final refusal, the page's error channel.
 */
export function onDemand<M>(
  family: string,
  load: () => Promise<M>,
  refused: (error: EngineError) => void,
) {
  let module: M | undefined, loading: Promise<void> | undefined
  const waiters = arrivalWaiters<M>()
  const refusals = refusalsOf(family, refused, () => waiters.pauseEnded())
  const round = async () => {
    waiters.prune()
    const wait = refusals.pauseLeft()
    if (wait > 0) await pause(wait)
    const tried = await imported(load, round)
    if (tried.landed) {
      module = tried.module
      demand.arrived = true
      refusals.forget()
      waiters.tell(module)
      return
    }
    loading = undefined // the next ask tries again
    refusals.refuse(tried.cause)
  }
  const start = () => (loading ??= round())
  // `arrived` a data field set as it lands: an accessor would make the family a dictionary.
  const demand = {
    get(): M | undefined {
      if (module === undefined) void start()
      return module
    },
    /** The module once it arrived, `undefined` before: no import started. */
    held: (): M | undefined => module,
    /** `tell(holder, module)` once the module arrives, whichever round brings it — at once where it
     *  has —, and `paused(holder)` at the end of each refused round's pause before, `holder` held
     *  weakly (`arrivalWaiters`); starts no import. */
    waitArrival<H extends object>(
      holder: H,
      tell: (holder: H, module: M) => void,
      paused?: (holder: H) => void,
    ) {
      if (module === undefined) waiters.add(holder, tell, paused)
      else tell(holder, module)
    },
    /** Whether its last round was refused and the pause before the next still runs: no wait is owed. */
    resting: () => module === undefined && refusals.pauseLeft() > 0,
    /** Whether the module is here. */
    arrived: false,
    settled: () => loading ?? Promise.resolve(),
    async load(): Promise<M> {
      if (module === undefined) await start()
      if (module === undefined) throw refusals.refusal
      return module
    },
  }
  return demand
}
