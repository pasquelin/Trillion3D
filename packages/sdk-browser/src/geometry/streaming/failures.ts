/**
 * WHEN A READ THAT FAILED IS ASKED AGAIN — the one policy of the page streamer's reads by key, and
 * of the baked texture levels (`materials/texture/heldLevels.ts`). A read whose cause may pass —
 * the network, a timeout, a rate limit, a server error, once `checked`'s quick tries are spent
 * (`transientError`) — is never given up: its key waits (`waiting`) a long spread wait, 30 s, then
 * 60 s, at most 2 min (`ladder`), never under the wait its server asked (`Retry-After`,
 * `retryAfterOf`), woken early once the platform says the network may be back (`onLinkBack`:
 * `online`, the page shown again); its askers wait on, the part drawn meanwhile by what is
 * resident. A read whose cause would fail again — a missing file (a 404), a refusal (a 403),
 * bytes that are not those announced — is asked again at once, by the next turn of the loop, as
 * many times as its owner's `retries` allow (`streamingRetryCount`: a negative count tries without
 * end; none given, `DEFAULT_STREAMING_RETRY_COUNT`), a wait only where its server asked one; past
 * them it is given up: its key is refused at once, no request ever sent for it, and the object it
 * belongs to (`objectOf`) is invalid: every key of that object is refused too, the ones waiting
 * included, none asked again for as long as the registry lives. While a wait runs, its key is held
 * back (`blocked`): the streamer's job waits, its askers still waiting on it, and is queued again
 * once its wait ends (`ended`); a level is refused until then, asked again by the next frame that
 * wants it. A failure is said (`onStalled`) once: when its key is given up — a first failure asked
 * again at once may pass, and is no news yet —, or, for a key that waits or is tried without end,
 * at its first failure in a row; again only after the key passed: the session tells its host
 * (`streamFailed`).
 *
 * A wait of 0 needs no timer: the key stands `over` at once, its read asked again by its owner.
 * The waits are one heap on their end (`math/src/sequence/heap.ts`) and one timer, set for the
 * first, and one listener of the platform while one runs: no timer and no listener per failure. A
 * failure stays, its tries counting on while its key is asked again, till the key passes
 * (`passed`), its owner lets it go (`leaves`) or the registry is cleared.
 */
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { retryAfterOf, transientError } from '../cluster/checked.ts'
import { ladder } from '../cluster/readBackoff.ts'
import { onLinkBack } from '../cluster/connectivity.ts'
import { createHeap } from '../../../../math/src/sequence/heap.ts'
import { DEFAULT_STREAMING_RETRY_COUNT } from '../../../../sdk-core/src/contracts/streamingOptions.ts'

/** The waits of a key whose cause may pass, ms: 30 s, doubling at each failure in a row, 2 min at most. */
const PASSING_BASE_MS = 30_000,
  PASSING_CAP_MS = 120_000

/** Where a key's failures in a row stand: a wait runs, no request sent for it (`waiting`); no wait
 *  runs, its key asked again, the failure remembered till it passes (`over`); or it is given up, no
 *  request ever sent for it (`refused`). */
type FailureState = 'waiting' | 'over' | 'refused'

/** A key's failures in a row: the last one's error, how many — in all, by a cause that would fail
 *  again (`refusals`), by one that may pass (`passing`) —, where they stand, whether they were said,
 *  when its wait ends and the wait its server asked (`floor`), and its place in the waits' heap, −1
 *  out of it. */
type ReadFailure = {
  key: string
  error: Error
  tries: number
  refusals: number
  passing: number
  state: FailureState
  said: boolean
  due: number
  floor: number
  slot: number
}

/** Why a read of a key is held back now (`blocked`): the error it is refused with, and whether it
 *  waits its turn or is refused for good. */
type Blocked = { readonly error: Error; readonly state: Exclude<FailureState, 'over'> }

/** How the failures are weighed and who hears them: `retries`, how many times a read that failed
 *  by a cause that would fail again is tried again before its key is given up, read at each
 *  failure — negative: without end; absent: `DEFAULT_STREAMING_RETRY_COUNT` —; `objectOf`, the
 *  object a key belongs to, the one a key given up makes invalid, if the keys belong to objects;
 *  `ended`, each wait over; `onStalled`, a failure said, once: its key given up (`givenUp`), or,
 *  waiting or tried without end, its first in a row. */
type FailurePolicy = {
  retries?: () => number
  objectOf?: (key: string) => number | undefined
  ended?: (key: string) => void
  onStalled?: (failure: { key: string; cause: unknown; givenUp: boolean }) => void
}

/** The error a read of `key` fails with, its `tries`-th failure in a row by `cause`: the key and
 *  the attempts in its details, for a wait that names whose page it is (`world.awaitPages`). */
function failedRead(key: string, tries: number, cause: unknown) {
  const times = tries === 1 ? 'one attempt' : `${tries} attempts`
  const message = `PAGE_STREAM_FAILED: ${key} after ${times}: ${String(cause)}`
  return Object.assign(new EngineError('PAGE_STREAM_FAILED', message, { key, attempts: tries }), {
    cause,
  })
}

/** The failures' due times: one heap on their end and one timer, set for the first; `due` hears
 *  each one over, taken out. While one waits, the platform is heard (`onLinkBack`): the network
 *  back, each wait ends now, or once the wait its server asked does (`floor`). */
function createWaits(due: (failure: ReadFailure) => void) {
  const waits = createHeap<ReadFailure>(
    (a, b) => a.due < b.due,
    (failure, at) => (failure.slot = at),
  )
  let timer: ReturnType<typeof setTimeout> | undefined,
    armed = Infinity,
    unheard: (() => void) | undefined
  const arm = () => {
    if (waits.size && !unheard) unheard = onLinkBack(back)
    else if (!waits.size && unheard) unheard = void unheard()
    const first = waits.items[0]?.due ?? Infinity
    if (first === armed) return
    clearTimeout(timer)
    armed = first
    if (first < Infinity) timer = setTimeout(wake, Math.max(0, first - cpuNow()))
  }
  const wake = () => {
    armed = Infinity
    const now = cpuNow()
    while (waits.size && waits.items[0].due <= now) due(take(waits.items[0]))
    arm()
  }
  const back = () => {
    const now = cpuNow()
    for (const failure of waits.items) failure.due = Math.max(now, failure.floor)
    const all = waits.items.slice()
    waits.clear()
    all.forEach((failure) => waits.push(failure))
    arm()
  }
  const take = (failure: ReadFailure) => {
    waits.take(failure.slot)
    failure.slot = -1
    return failure
  }
  return {
    /** `failure` waits till its `due`, or on to its new one. */
    wait(failure: ReadFailure) {
      if (failure.slot >= 0) waits.settle(failure.slot)
      else waits.push(failure)
      arm()
    },
    /** `failure` waits no more. */
    leave(failure: ReadFailure) {
      if (failure.slot < 0) return
      take(failure)
      arm()
    },
    clear() {
      waits.clear()
      arm()
    },
  }
}

/** A key's first failure in a row, before it is recorded. */
const fresh = (key: string): ReadFailure => ({
  ...{ key, error: new Error(), tries: 0, refusals: 0, passing: 0 },
  ...{ state: 'over', said: false, due: 0, floor: 0, slot: -1 },
})

/** What follows `failure`'s next failure, by `cause`, counted: a cause that may pass
 *  (`transientError`) is always tried again, after its long wait (`ladder`); one that would fail
 *  again is while its tries are within what the policy allows — or without end —, after the wait
 *  its server asked, 0 else, none ever when it is not tried again. `floor`, the wait its server
 *  asked; `endless`, whether the key is tried again whatever comes. */
function nextWait(policy: FailurePolicy, cause: unknown, failure: ReadFailure) {
  const floor = retryAfterOf(cause)
  if (transientError(cause)) {
    const wait = Math.max(floor, ladder(PASSING_BASE_MS, PASSING_CAP_MS, ++failure.passing))
    return { again: true, endless: true, wait, floor }
  }
  const allowed = policy.retries?.() ?? DEFAULT_STREAMING_RETRY_COUNT,
    endless = allowed < 0,
    again = endless || ++failure.refusals <= allowed
  return { again, endless, wait: again ? floor : Infinity, floor }
}

/** How many failures stand in each state, and the moves of a failure between them. */
function createStateCounts() {
  const counts: Record<FailureState, number> = { waiting: 0, over: 0, refused: 0 }
  return {
    /** A failure recorded for the first time stands `over`. */
    add: () => void counts.over++,
    /** `failure` stands at `state` from now on. */
    move(failure: ReadFailure, state: FailureState) {
      counts[failure.state]--
      counts[state]++
      failure.state = state
    },
    /** `failure` leaves its count. */
    drop: (failure: ReadFailure) => void counts[failure.state]--,
    /** Reads that failed and do not pass now: waiting their turn, or refused for good. */
    stalled: () => counts.waiting + counts.refused,
    reset() {
      counts.waiting = counts.over = counts.refused = 0
    },
  }
}

/** The objects a key was given up for (`objectOf`): why each is refused, every key it owns with it. */
function createInvalidObjects(objectOf: FailurePolicy['objectOf']) {
  const invalid = new Map<number, Blocked>()
  return {
    /** `key` is given up for `error`: its object, if it has one, is invalid from now on. */
    giveUp(key: string, error: Error) {
      const object = objectOf?.(key)
      if (object !== undefined && !invalid.has(object))
        invalid.set(object, { error, state: 'refused' })
    },
    /** Why `key` is refused because its object is invalid, if it is. */
    of(key: string) {
      const object = objectOf?.(key)
      return object === undefined ? undefined : invalid.get(object)
    },
    clear: () => invalid.clear(),
  }
}

/** What a failure is recorded in: the policy, the failures by key, the objects given up, their counts
 *  by state and the due times of the waits (`recordFailure`). */
type FailureBook = {
  policy: FailurePolicy
  failures: Map<string, ReadFailure>
  objects: ReturnType<typeof createInvalidObjects>
  counts: ReturnType<typeof createStateCounts>
  waits: ReturnType<typeof createWaits>
}

/** `key`'s read failed by `cause`, recorded in `book`: the error its read fails with, whether it is
 *  asked again rather than given up (`again`), whether a wait holds it back first (`waits`; none —
 *  asked again at once — else) and whether it is its first failure in a row (`first`)
 *  (`nextWait`). */
function recordFailure(
  { policy, failures, objects, counts, waits }: FailureBook,
  key: string,
  cause: unknown,
) {
  let failure = failures.get(key)
  if (!failure) {
    failures.set(key, (failure = fresh(key)))
    counts.add()
  }
  const tries = ++failure.tries,
    { again, endless, wait, floor } = nextWait(policy, cause, failure),
    asks = again && wait > 0
  failure.error = failedRead(key, tries, cause)
  failure.due = cpuNow() + wait
  failure.floor = cpuNow() + floor
  counts.move(failure, asks ? 'waiting' : again ? 'over' : 'refused')
  if (asks) waits.wait(failure)
  else waits.leave(failure)
  if (!again) objects.giveUp(key, failure.error)
  // Said once a failure: when given up, or, waiting or tried without end, at its first.
  if (!again || (endless && !failure.said)) {
    failure.said = true
    policy.onStalled?.({ key, cause, givenUp: !again })
  }
  return { error: failure.error, again, waits: asks, first: tries === 1 }
}

/** The failures of reads by key, weighed by `retries`, each wait over told to `ended`. */
export function createReadFailures(policy: FailurePolicy) {
  const failures = new Map<string, ReadFailure>()
  const objects = createInvalidObjects(policy.objectOf)
  const counts = createStateCounts()
  // A wait over: its key may be asked again, its tries remembered till it passes.
  const waits = createWaits((failure) => {
    counts.move(failure, 'over')
    policy.ended?.(failure.key)
  })
  const book: FailureBook = { policy, failures, objects, counts, waits }
  /** `key`'s failure leaves, out of the heap and out of its count — one whose wait runs stays, when
   *  `keepWaiting`. */
  const leave = (key: string, keepWaiting: boolean) => {
    const failure = failures.get(key)
    if (!failure || (keepWaiting && failure.state === 'waiting')) return
    waits.leave(failure)
    counts.drop(failure)
    failures.delete(key)
  }
  return {
    record: (key: string, cause: unknown) => recordFailure(book, key, cause),
    /** `key` was read: its failures in a row are over. */
    passed: (key: string) => leave(key, false),
    /** Why a read of `key` is held back now — refused for good, its object invalid, or waiting its
     *  turn —, if it is: no request is sent for it. */
    blocked(key: string): Blocked | undefined {
      const gone = objects.of(key)
      if (gone) return gone
      const failure = failures.get(key)
      return failure?.state === 'over' ? undefined : (failure as Blocked | undefined)
    },
    /** `key` is let go by its owner: its failure leaves, unless its wait runs. */
    leaves: (key: string) => leave(key, true),
    /** Reads that failed and do not pass now: waiting their turn, or refused for good. */
    count: counts.stalled,
    clear() {
      waits.clear()
      failures.clear()
      objects.clear()
      counts.reset()
    },
  }
}

export type ReadFailures = ReturnType<typeof createReadFailures>
