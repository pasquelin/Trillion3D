/**
 * THE ENGINE'S ONE CONNECTIVITY GATE, every request `checked` sends passing it. The link is down
 * while the platform says it is offline (`navigator.onLine` false), or once `BURST_FAILURES`
 * requests failed by the network within `BURST_WINDOW_MS`: then no read sends a request — each
 * waits, a hundred reads hammering a dead link no more — for a spread wait (`ladder`) that grows
 * while the link stays dead, or until the platform says it is back (`online`, or the page shown
 * again). Its wait over, one request alone goes as the probe: an answer, whatever its status, opens
 * the gate to all; a failure closes it again, longer. Its reads wait on no timer of their own: a
 * timer for the gate's end, and one listener of the platform while some read waits.
 */
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { waited } from '../../../../sdk-core/src/runtime/sharedRead.ts'
import { createListeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import { ladder } from './readBackoff.ts'

/** Network failures within `BURST_WINDOW_MS` that close the gate. */
const BURST_FAILURES = 3
const BURST_WINDOW_MS = 1_000
/** The gate's first wait, ms, doubling while its probe fails, at most `GATE_CAP_MS`. */
const GATE_BASE_MS = 500
const GATE_CAP_MS = 8_000
/** How often a read waiting on an offline platform looks again, ms, should `online` never come. */
const OFFLINE_LOOK_MS = 8_000

/** What the platform tells: back online, or the page shown again. */
const backHooks = new Set<() => void>()
const heardBack = () => [...backHooks].forEach((hook) => hook())
const shown = () => globalThis.document?.visibilityState === 'visible' && heardBack()
type Platform = Partial<Pick<EventTarget, 'addEventListener' | 'removeEventListener'>>
const platform = () => globalThis as Platform

/**
 * Hears the platform say the network may be back — `online`, or the page shown again
 * (`visibilitychange` to visible) — until the returned stop runs: what waits on the network wakes
 * early. The platform is listened to only while someone hears it.
 */
export function onLinkBack(hook: () => void) {
  if (!backHooks.size) {
    platform().addEventListener?.('online', heardBack)
    globalThis.document?.addEventListener('visibilitychange', shown)
  }
  backHooks.add(hook)
  return () => {
    if (!backHooks.delete(hook) || backHooks.size) return
    platform().removeEventListener?.('online', heardBack)
    globalThis.document?.removeEventListener('visibilitychange', shown)
  }
}

const offline = () => globalThis.navigator?.onLine === false

/** The gate: the times of the last network failures; when its wait ends (0: open), how many
 *  times in a row it closed, whether its probe is out; the reads waiting and what wakes them. */
const gate = {
  failedAt: [] as number[],
  closedUntil: 0,
  closings: 0,
  probing: false,
  waiting: 0,
  wake: createDeferred<void>(),
  armedAt: Infinity,
  leaveBack: undefined as (() => void) | undefined,
}
const changes = createListeners()
const sayChange = () => changes.tell((error) => console.error('[trillion3d]', error))

/** Every read waiting looks again. */
function wakeAll() {
  const { wake } = gate
  gate.wake = createDeferred()
  wake.resolve()
}

/** A timer wakes the reads waiting by `at`, unless one still to run wakes them sooner; one it
 *  supersedes is left to run: a read woken early only looks again. */
function wakeBy(at: number) {
  const now = cpuNow()
  if (gate.armedAt <= at && gate.armedAt > now) return
  gate.armedAt = at
  setTimeout(
    () => {
      if (gate.armedAt === at) gate.armedAt = Infinity
      wakeAll()
    },
    Math.max(0, at - now),
  )
}

/** The gate opens: the link answered, or the platform says it is back. */
function open() {
  gate.closedUntil = gate.closings = gate.failedAt.length = 0
  gate.probing = false
  wakeAll()
}

/** The gate closes for its next wait, longer at each closing in a row. */
function close(now: number) {
  gate.closedUntil = now + ladder(GATE_BASE_MS, GATE_CAP_MS, ++gate.closings)
  gate.failedAt.length = 0
  gate.probing = false
  wakeBy(gate.closedUntil)
}

/** Whether a read must wait now: offline, the gate's wait running, or its probe out. */
function down(now: number) {
  if (offline()) return true
  if (!gate.closedUntil) return false
  if (now < gate.closedUntil || gate.probing) return true
  gate.probing = true // its wait over: this read is the probe
  return false
}

/** A read waits on the gate till it may go, or `signal` lets it go. */
async function waitOpen(signal: AbortSignal | undefined) {
  if (!gate.waiting++) {
    gate.leaveBack = onLinkBack(open)
    sayChange()
  }
  try {
    for (let now = cpuNow(); down(now); now = cpuNow()) {
      // A timer that ran a little early wakes them again at the gate's end; a probe out, its
      // outcome wakes them.
      if (offline()) wakeBy(now + OFFLINE_LOOK_MS)
      else if (now < gate.closedUntil) wakeBy(gate.closedUntil)
      await waited(gate.wake.promise, signal)
    }
  } finally {
    if (!--gate.waiting) {
      gate.leaveBack?.()
      sayChange()
    }
  }
}

/** The connectivity gate of `checked`'s requests. */
export const link = {
  /** Nothing while the link is up: a request goes at once. Else what resolves once one may go, or
   *  rejects with the reason of `signal` once it aborts. */
  ready: (signal?: AbortSignal) => (down(cpuNow()) ? waitOpen(signal) : undefined),
  /** A request was answered, whatever its status: the link is up. */
  answered() {
    if (gate.closedUntil || gate.failedAt.length) open()
  },
  /** A request failed by the network: a burst of them, or the probe's failure, closes the gate. */
  failed() {
    const now = cpuNow(),
      { failedAt } = gate
    if (gate.closedUntil) return void (now >= gate.closedUntil && close(now))
    failedAt.push(now)
    if (failedAt.length > BURST_FAILURES) failedAt.shift()
    if (failedAt.length === BURST_FAILURES && now - failedAt[0] <= BURST_WINDOW_MS) close(now)
  },
  /** A request that passed left with no outcome — its caller let it go —: if it was the probe,
   *  another read goes in its place. */
  dropped() {
    if (!gate.probing) return
    gate.probing = false
    wakeAll()
  },
  /** Whether some read waits on the network now. */
  waits: () => gate.waiting > 0,
  /** Hears each start and end of a wait on the network (`waits`); returns its remover. */
  listen: (hook: () => void) => changes.subscribe(hook),
}
