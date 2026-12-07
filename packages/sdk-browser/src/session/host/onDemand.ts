import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { pause } from '../../geometry/cluster/checked.ts'
import { GATE_STEPS, link } from '../../geometry/cluster/connectivity.ts'
import {
  editedDirective,
  importDone,
  importRefusal,
  importSent,
  listenPolicy,
  policyBlocked,
  probeRefused,
} from '../../geometry/cluster/policyRefusals.ts'
import { RETRY_AFTER_CAP_MS } from '../../geometry/cluster/retryCap.ts'
import { HTTP_ACTIVITY_TIMEOUT_MS, letGo } from '../../geometry/cluster/activityWatch.ts'
import { FAMILY_LOAD_FAILED_ID } from './familyLoadFailedId.ts'
import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { later } from '../../frame/scheduling.ts'

/** The origin the family chunks are served from, beside this module: the gate their imports pass. */
const ORIGIN = new URL(import.meta.url).origin

/** The fragment of an address of a chunk's own (`ownAddress`). */
const OWN_FRAGMENT = /#t3d-import-\d+/g

/** `text` without the fragment of an address of a chunk's own: no message, probe or verdict names
 *  one. */
const plain = (text: string) => text.replace(OWN_FRAGMENT, '')

/** The words of a failed import's `cause`, no address of a chunk's own in them (`plain`). */
const said = (cause: unknown) => plain(String(cause))

/** The refusal of a family's round: its chunk absent or broken, the import's `cause` kept. */
const loadRefused = (family: string, cause: unknown) =>
  new EngineError(
    'FAMILY_LOAD_FAILED',
    `${FAMILY_LOAD_FAILED_ID} FAMILY_LOAD_FAILED: the ${family} family did not load: ${said(cause)}`,
    { id: FAMILY_LOAD_FAILED_ID, family, cause },
  )

/** The refusal of `family`, its import failing by `cause` at `address` — its chunk, else its
 *  origin's root — where the page's policy lets no probe of that origin tell a network outage from a
 *  missing file, once its gate's waits reached their longest (`GATE_STEPS`): the directive to widen
 *  named, as the policy wrote it. */
function untellable(family: string, cause: unknown, address: string) {
  const refusal = probeRefused(address) ?? { blocked: address, directive: 'connect-src' }
  const written = editedDirective(refusal)
  return new EngineError(
    'FAMILY_LOAD_FAILED',
    `${FAMILY_LOAD_FAILED_ID} FAMILY_LOAD_FAILED: the ${family} family did not load: the page's Content-Security-Policy (${refusal.directive}) lets no probe of ${new URL(address).origin} tell a network outage from a missing file, and its code still fails (${said(cause)}); allow that origin in ${written}`,
    { id: FAMILY_LOAD_FAILED_ID, family, cause, directive: refusal.directive, written },
  )
}

/** The words of an import whose fetch failed: Chromium's and Firefox's end with the module's
 *  address, or with no address where Firefox gives none; Safari's name none. */
const FETCH_FAILED =
  /dynamically imported module(?:: (\S+))?$|^Importing a module script failed\.?$/

/** What a failed import's `cause` says of its fetch: none where it is no fetch's failure — an error
 *  the module threw as it evaluated, a `TypeError` among them —, else the module's address where
 *  its words name one (`FETCH_FAILED`). */
function fetchFailure(cause: unknown) {
  const words = cause instanceof TypeError ? FETCH_FAILED.exec(cause.message) : null
  if (!words) return undefined
  const named = words[1]
  return { url: named !== undefined && URL.canParse(named) ? plain(named) : undefined }
}

/** The addresses of its own a chunk was asked at so far (`ownAddress`). */
let ownAddresses = 0

/** `url` at an address of its own, by a fragment the server never sees: a browser keeps a failed
 *  import's failure under its address — some never fetch it again —, but an import of another
 *  address is a fetch of its own (#1635). */
function ownAddress(url: string) {
  const own = new URL(url)
  own.hash = `t3d-import-${++ownAddresses}`
  return own.href
}

/**
 * Where a family's imports go (`onDemand`): as the bundle folds them (`undefined`) till one's fetch
 * fails; then, where the CDN bundle names its chunk (`at`), at an address of that chunk's own
 * (`ownAddress`), kept from round to round and made anew only after an import at it failed — at
 * most one per failed import, never one whose failure the browser keeps. A chunk the bundle does
 * not name — a module tree, another bundler's chunks — is asked again as it is: another address
 * would be another module, or the wrong one.
 */
function importAddresses() {
  let chunk: string | undefined, address: string | undefined
  return {
    /** The family's chunk in the CDN bundle, `undefined` outside it. */
    chunk: () => chunk,
    /** Where the next import goes. */
    address: () => address,
    /** `url` the chunk, where it is fetched over the network (`http:`, `https:`). */
    at(url: string) {
      const parsed = URL.canParse(url) ? new URL(url) : undefined
      if (parsed?.protocol === 'http:' || parsed?.protocol === 'https:') chunk = plain(parsed.href)
    },
    /** An import's fetch failed: the next goes to a new address of the chunk's own. */
    failed() {
      if (chunk) address = ownAddress(chunk)
    },
  }
}
type ImportAddresses = ReturnType<typeof importAddresses>

/** Whether `chunk` is served: a request past every cache, within the activity watch's wait,
 *  answered `ok` — its body let go at once. */
async function served(chunk: string) {
  try {
    const signal = AbortSignal.timeout(HTTP_ACTIVITY_TIMEOUT_MS)
    const response = await fetch(chunk, { cache: 'no-store', signal })
    letGo(response)
    return response.ok
  } catch {
    return false
  }
}

/** The refusal of `family`, whose import by `cause` failed again with its origin reached: where it
 *  was asked at an address of its chunk's own (`chunk`) and that chunk is served (`served`), a
 *  module the chunk imports keeps the failure of its fetch — no address of the chunk's own renews
 *  it — until the page reloads; else its chunk at fault (`loadRefused`). */
async function failedAgain(family: string, cause: unknown, chunk: string | undefined) {
  if (!chunk || !(await served(chunk))) return loadRefused(family, cause)
  return new EngineError(
    'FAMILY_LOAD_FAILED',
    `${FAMILY_LOAD_FAILED_ID} FAMILY_LOAD_FAILED: the ${family} family did not load: its chunk ${chunk} is served, but a module it imports keeps the failure of its fetch in this page until the page reloads (${said(cause)})`,
    { id: FAMILY_LOAD_FAILED_ID, family, cause, chunk, keptDependency: true },
  )
}

/**
 * `load`, a module's dynamic import, given the address `onDemand` passes once a fetch of its chunk
 * failed — the chunk's, of its own (`ownAddress`) —: that address imported as it is, past the
 * bundle's folding.
 */
export const orOwnAddress =
  <M>(load: () => Promise<M>) =>
  (address?: string) =>
    address === undefined
      ? load()
      : (import(/* webpackIgnore: true */ /* @vite-ignore */ address) as Promise<M>)

/** A failed import, as it is judged (`judged`): the address its error names, its origin, its mark
 *  (`importSent`), its family's refusal of the round before, and whether an `'untellable'` verdict
 *  would end it (`last`, `link.judge`). */
type Failure = {
  url: string | undefined
  origin: string
  since: number
  kept: EngineError | undefined
  last: boolean
}

/** How a failed import of `family`'s chunk, of `origin`, at `url` where its error names it, sent
 *  at `since` (`importSent`), ended by `cause`, judged as a read is
 *  (`../../geometry/cluster/checked.ts`): the module's own fault —
 *  an error of its evaluation, anything but an import's fetch failing (`fetchFailure`) —,
 *  `FAMILY_LOAD_FAILED`; the page's policy refusing it (`importRefusal`),
 *  `RESOURCE_BLOCKED_BY_POLICY` at once; else the read policy's judgement (`link.judge`): its
 *  address or its origin answered, its origin reached (`'reached'`); offline or silent, its gate
 *  closed, the import to wait there (`'network'`); no probe allowed to tell (`'untellable'`), the
 *  same, sent again at the end of each of its gate's waits — but at its `last`, which closes
 *  nothing: the import ends there. */
async function judged(family: string, cause: unknown, { url, origin, since, kept, last }: Failure) {
  if (!fetchFailure(cause)) return loadRefused(family, cause)
  const refusal = await importRefusal(url, since)
  if (refusal) {
    const code = url ?? refusal.blocked
    return policyBlocked(
      code,
      refusal,
      `the ${family} family's code ${code} may not be loaded: the page's Content-Security-Policy (${refusal.directive}) refuses it; allow that origin in ${editedDirective(refusal)}, or serve the engine from an origin it allows`,
      { family },
    )
  }
  // Refused by the policy at an earlier round — a dependency's violation the browser, keeping the
  // failure, fires no more —: refused so again, as the page's policy holds for its life.
  if (kept?.code === 'RESOURCE_BLOCKED_BY_POLICY') return kept
  const where = await link.judge(origin, url, undefined, true, last)
  if (where === 'address' || where === 'origin') return 'reached'
  return where === 'untellable' ? where : 'network'
}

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
function refusalsOf(refused: (error: EngineError) => void, ended: () => void) {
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
    /** A round refused by `error`: its pause begins, `refused` told. */
    refuse(error: EngineError) {
      refusedAt = cpuNow()
      refusal = error
      if (!ending) later(pauseEnd, RETRY_AFTER_CAP_MS)
      ending = true
      refused(refusal)
    },
    /** The module arrived: no refusal kept. */
    forget: () => void (refusal = undefined),
  }
}

/** One round's imports of `family`'s `load`, each behind the gate of its chunk's origin
 *  (`link.ready`) — waited on, the gate's own probe deciding: an import is never one —, each failure
 *  judged (`judged`): the module once one lands; the network's, the next import waits at the gate,
 *  as long as the network is down; its origin reached, the next goes at once, and reached again,
 *  the chunk itself is at fault — absent, refused, broken — or, asked at an address of its own, a
 *  module it imports (`failedAgain`); where no probe may tell, the platform online, sent again at
 *  each of its gate's waits and refused once they reached their longest (`untellable`); else the
 *  refusal judged, the round's before (`kept`) told to it. Each import goes where `targets` says:
 *  after a failed fetch, an address of the bundle chunk's own (`importAddresses`). */
async function imported<M>(
  family: string,
  load: (address?: string) => Promise<M>,
  targets: ImportAddresses,
  kept?: EngineError,
) {
  const chunk = targets.chunk()
  let origin = chunk ? new URL(chunk).origin : ORIGIN,
    reached = false,
    // Its failures in a row where no probe may tell (`'untellable'`), the platform online.
    untold = 0
  // Listened to before any import: the browser may fire a refusal's violation before it rejects.
  listenPolicy()
  for (;;) {
    const gate = link.ready(origin)
    if (gate) await gate
    // Out till judged; the violations heard so far: one heard after may be this import's.
    const since = importSent()
    const address = targets.address()
    try {
      return { landed: true as const, module: await load(address) }
    } catch (cause) {
      const fetched = fetchFailure(cause)
      if (fetched) targets.failed()
      const url = fetched && (fetched.url ?? chunk)
      if (url) origin = new URL(url).origin
      const last = untold === GATE_STEPS // one more untellable and it gives up
      const verdict = await judged(family, cause, { url, origin, since, kept, last })
      if (verdict instanceof EngineError) return { landed: false as const, refusal: verdict }
      if (verdict === 'reached' && reached) {
        const refusal = await failedAgain(family, cause, address === undefined ? undefined : chunk)
        return { landed: false as const, refusal }
      }
      reached = verdict === 'reached'
      untold = verdict === 'untellable' ? untold + 1 : 0
      if (untold > GATE_STEPS)
        return { landed: false as const, refusal: untellable(family, cause, url ?? `${origin}/`) }
    } finally {
      importDone()
    }
  }
}

/**
 * The engine's one on-demand loader: a module imported on its first use, which the
 * CDN bundle makes a chunk of its own (`scripts/build/bundle-fold.ts`) that a page without that family
 * never downloads. Its imports pass the connectivity gate of the chunks' origin (`link.ready`), the
 * gate the reads of that origin pass: no import is sent while they wait on the network. A failed
 * import carries no status; it is judged as a read is (`imported`): the network's waits at that
 * gate, as long as it takes — `world.loading` says it (`network`) —, and goes again once its probe
 * answers; the page's policy refusing it is `RESOURCE_BLOCKED_BY_POLICY` at once; a chunk absent or
 * broken — an error of its evaluation, or its import failing again with its origin reached — is
 * `FAMILY_LOAD_FAILED`; each names the family, told to `refused` once per round.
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
 * @param load - The module's dynamic import, a relative specifier as the bundle folds it; given an
 *   address — its bundle chunk's, of its own (`at`, `ownAddress`) —, the import of that address
 *   (`orOwnAddress`).
 * @param refused - Told each final refusal, the page's error channel.
 */
export function onDemand<M>(
  family: string,
  load: (address?: string) => Promise<M>,
  refused: (error: EngineError) => void,
) {
  let module: M | undefined, loading: Promise<void> | undefined
  const waiters = arrivalWaiters<M>()
  const refusals = refusalsOf(refused, () => waiters.pauseEnded())
  const targets = importAddresses()
  const round = async () => {
    waiters.prune()
    const wait = refusals.pauseLeft()
    if (wait > 0) await pause(wait)
    const tried = await imported(family, load, targets, refusals.refusal)
    if (tried.landed) {
      module = tried.module
      demand.arrived = true
      refusals.forget()
      waiters.tell(module)
      return
    }
    loading = undefined // the next ask tries again
    refusals.refuse(tried.refusal)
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
    /** `url`, the module's chunk in the CDN bundle, written there by the build: an import whose fetch
     *  failed goes again to an address of that chunk's own (`importAddresses`). */
    at: (url: string) => targets.at(url),
    settled: () => loading ?? Promise.resolve(),
    async load(): Promise<M> {
      if (module === undefined) await start()
      if (module === undefined) throw refusals.refusal
      return module
    },
  }
  return demand
}
