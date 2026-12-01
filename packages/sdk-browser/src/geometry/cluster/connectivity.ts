/**
 * THE ENGINE'S CONNECTIVITY GATES, one per origin: every request `checked` sends passes its
 * origin's. A gate closes once `BURST_FAILURES` requests to its origin failed by the network within
 * `BURST_WINDOW_MS` — at the first while the platform says it is offline —: then no read of that
 * origin sends a request, a hundred reads hammering a dead link no more, for a spread wait
 * (`ladder`) that grows while the link stays dead — `OFFLINE_LOOK_MS` while offline. Its wait
 * over, one request alone goes as the probe: an answer, whatever its status, opens the gate; a
 * failure closes it again. Its closings in a row are forgotten only once it stayed open
 * `GATE_CAP_MS`: an answer from the HTTP cache or a service worker does not make it flap. The
 * platform saying the network may be back (`online`, the page shown again) opens every gate; a
 * gate that opens wakes what waits on the network (`onLinkBack`). A gate closed while another
 * origin answered since is its origin's alone — a dead server, CORS —: its reads wait no more but
 * fail at once (`ready`), and the network is not what the world waits for (`waits`).
 */
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { waited } from '../../../../sdk-core/src/runtime/sharedRead.ts'
import { createListeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import { ladder } from './readBackoff.ts'

/** Network failures within `BURST_WINDOW_MS` that close a gate. */
const BURST_FAILURES = 3
const BURST_WINDOW_MS = 1_000
/** A gate's first wait, ms, doubling while its probe fails, at most `GATE_CAP_MS`. */
const GATE_BASE_MS = 500
const GATE_CAP_MS = 8_000
/** A gate's wait while the platform says it is offline, ms: its probe goes that often. */
const OFFLINE_LOOK_MS = 8_000

const offline = () => globalThis.navigator?.onLine === false

/** One origin's gate: its last network failures; when its wait ends (0: open), since when it is
 *  closed, when it last opened, its closings in a row, its probe out; its reads waiting and what
 *  wakes them, and when its timer is armed for. */
type Gate = {
  failedAt: number[]
  closedUntil: number
  closedSince: number
  openedAt: number
  closings: number
  probe: object | undefined
  waiting: number
  wake: ReturnType<typeof createDeferred<void>>
  armedAt: number
}
const gates = new Map<string, Gate>()
/** When any origin last answered. */
let answeredAt = -Infinity
let closedGates = 0
const changes = createListeners()
const sayChange = () => changes.tell((error) => console.error('[trillion3d]', error))

/** `origin`'s gate, open as it is made. */
function gateOf(origin: string) {
  let gate = gates.get(origin)
  if (!gate)
    gates.set(
      origin,
      (gate = {
        ...{ failedAt: [], closedUntil: 0, closedSince: 0, openedAt: -Infinity, closings: 0 },
        ...{ probe: undefined, waiting: 0, wake: createDeferred<void>(), armedAt: Infinity },
      }),
    )
  return gate
}

/** What waits on the network, told the platform says it may be back or a gate opened. */
const backHooks = new Set<() => void>()
const tellBack = () => [...backHooks].forEach((hook) => hook())
/** The platform says the network may be back: every gate opens, what waits is told. */
const platformBack = () => (gates.forEach((gate) => open(gate)), tellBack())
const shown = () => globalThis.document?.visibilityState === 'visible' && platformBack()
type Platform = Partial<Pick<EventTarget, 'addEventListener' | 'removeEventListener'>>
let listening = false
/** The platform is listened to while some hook hears it or some gate is closed. */
function relisten() {
  const target = globalThis as Platform
  // A platform with no events (a worker's tests) is listened to once it has them.
  const want = (backHooks.size > 0 || closedGates > 0) && !!target.addEventListener
  if (want === listening) return
  listening = want
  const verb = want ? 'addEventListener' : 'removeEventListener'
  target[verb]?.('online', platformBack)
  globalThis.document?.[verb]('visibilitychange', shown)
}

/** Hears the network say it may be back — `online`, the page shown again, a gate that opens —
 *  until the returned stop runs: what waits on the network wakes early. */
export function onLinkBack(hook: () => void) {
  backHooks.add(hook)
  relisten()
  return () => void (backHooks.delete(hook) && relisten())
}

/** Every read waiting on `gate` looks again. */
function wakeAll(gate: Gate) {
  const { wake } = gate
  gate.wake = createDeferred()
  wake.resolve()
}

/** A timer wakes `gate`'s reads by `at`, unless one still to run wakes them sooner; one it
 *  supersedes is left to run: a read woken early only looks again. */
function wakeBy(gate: Gate, at: number) {
  const now = cpuNow()
  if (gate.armedAt <= at && gate.armedAt > now) return
  gate.armedAt = at
  const ring = () => (gate.armedAt === at && (gate.armedAt = Infinity), wakeAll(gate))
  setTimeout(ring, Math.max(0, at - now))
}

/** `gate` opens, if it was closed: its reads go, what waits on the network is told. */
function open(gate: Gate) {
  gate.failedAt.length = 0
  if (!gate.closedUntil) return
  gate.closedUntil = 0
  gate.probe = undefined
  gate.openedAt = cpuNow()
  closedGates--
  relisten()
  wakeAll(gate)
  sayChange()
  tellBack()
}

/** `gate` closes for its next wait: longer at each closing in a row, its count forgotten once it
 *  stayed open `GATE_CAP_MS`. */
function close(gate: Gate, now: number) {
  if (!gate.closedUntil) {
    if (now - gate.openedAt >= GATE_CAP_MS) gate.closings = 0
    gate.closedSince = now
    closedGates++
    relisten()
    sayChange()
  }
  const wait = offline() ? OFFLINE_LOOK_MS : ladder(GATE_BASE_MS, GATE_CAP_MS, ++gate.closings)
  gate.closedUntil = now + wait
  gate.failedAt.length = 0
  gate.probe = undefined
  wakeBy(gate, gate.closedUntil)
}

/** Whether `gate` is closed while another origin answered since: its origin alone is cut off. */
const isolated = (gate: Gate) => gate.closedUntil > 0 && answeredAt > gate.closedSince && !offline()

/** Whether `read` must wait on `gate` now: its wait running, or its probe out; its wait over and
 *  no probe out, `read` is the probe. */
function down(gate: Gate, read: object) {
  if (!gate.closedUntil) return false
  if (cpuNow() < gate.closedUntil || gate.probe) return true
  gate.probe = read
  return false
}

/** `read` waits on `gate` till it may go — false —, or till its origin is found cut off alone —
 *  true —, or `signal` lets it go. */
async function waitOpen(gate: Gate, read: object, signal: AbortSignal | undefined) {
  if (!gate.waiting++) sayChange()
  try {
    for (;;) {
      if (!down(gate, read)) return false
      if (isolated(gate)) return true
      // A timer that ran a little early wakes them again at its end; a probe out, its outcome.
      if (cpuNow() < gate.closedUntil) wakeBy(gate, gate.closedUntil)
      await waited(gate.wake.promise, signal)
    }
  } finally {
    if (!--gate.waiting) sayChange()
  }
}

/** The connectivity gates of `checked`'s requests, by origin; `read`, the read a request is of. */
export const link = {
  /** Nothing while `origin`'s gate is open: a request goes at once. Else what resolves once one may
   *  go — false —, or once its origin is found cut off alone — true —, or rejects with the reason
   *  of `signal` once it aborts. */
  ready(origin: string, read: object, signal?: AbortSignal) {
    const gate = gateOf(origin)
    return down(gate, read) ? waitOpen(gate, read, signal) : undefined
  },
  /** A request to `origin` was answered, whatever its status: its link is up. */
  answered(origin: string) {
    answeredAt = cpuNow()
    open(gateOf(origin))
    // Another origin's reads waiting on a closed gate look again: theirs alone may be cut off.
    if (!closedGates) return
    gates.forEach((gate) => gate.waiting && wakeAll(gate))
    sayChange()
  },
  /** A request of `read` to `origin` failed by the network: offline, a burst of them, or the
   *  probe's failure, closes its gate. Whether it was the probe — its failure is the gate's, not
   *  its read's. */
  failed(origin: string, read: object) {
    const gate = gateOf(origin),
      now = cpuNow(),
      probe = gate.probe === read
    if (gate.closedUntil) {
      if (probe || now >= gate.closedUntil) close(gate, now)
      return probe
    }
    const { failedAt } = gate
    failedAt.push(now)
    if (failedAt.length > BURST_FAILURES) failedAt.shift()
    const burst = failedAt.length === BURST_FAILURES && now - failedAt[0] <= BURST_WINDOW_MS
    if (burst || offline()) close(gate, now)
    return false
  },
  /** A request of `read` that passed `origin`'s gate left with no outcome — its caller let it go
   *  —: if it was the probe, another read goes in its place. */
  dropped(origin: string, read: object) {
    const gate = gateOf(origin)
    if (gate.probe !== read) return
    gate.probe = undefined
    wakeAll(gate)
  },
  /** Whether the network is up as `origin` sees it: its gate open, or another origin answered
   *  since it closed. */
  up: (origin: string) => !gateOf(origin).closedUntil || isolated(gateOf(origin)),
  /** Whether the world waits on the network now: some read waits on a gate, or a gate is closed,
   *  but for one whose origin alone is cut off. */
  waits() {
    for (const gate of gates.values())
      if ((gate.waiting > 0 || gate.closedUntil > 0) && !isolated(gate)) return true
    return false
  },
  /** Hears each change of what `waits` may say; returns its remover. */
  listen: (hook: () => void) => changes.subscribe(hook),
}
