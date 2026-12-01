/**
 * THE ENGINE'S CONNECTIVITY GATES, one per origin: every request `checked` sends passes its
 * origin's. A gate closes once `BURST_FAILURES` requests to its origin failed by the network within
 * `BURST_WINDOW_MS` — at the first while the platform says it is offline, or once a read spent its
 * quick tries on the network —: then no read of that origin sends a request, a hundred reads
 * hammering a dead link no more, each waiting, as long as it takes. At the end of each wait, a
 * spread one (`ladder`) that grows while the link stays dead — `OFFLINE_LOOK_MS` while offline —,
 * the gate sends its own probe, never a read: a `HEAD` to the last address that failed, `no-cors`,
 * past every cache. Its answer, opaque as it may be, says the server is reached: the gate opens;
 * its failure says the network is down or the server dead: the gate closes again. A read that
 * fails by the network once a probe reached its server is no network down but its origin cut off —
 * CORS, a refusal —: said by name (`failed`). An ordinary answer, maybe a cache's or a service
 * worker's, opens no gate. Its closings in a row are forgotten once it stayed open `GATE_CAP_MS`.
 * The platform saying the network may be back (`online`, the page shown again) opens every gate; a
 * gate that opens wakes what waits on the network (`onLinkBack`).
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
/** How long a probe may take before it counts as failed, ms. */
const PROBE_TIMEOUT_MS = 10_000

const offline = () => globalThis.navigator?.onLine === false

/** One origin's gate: its last network failures and the last address that failed; when its wait
 *  ends (0: open), when it last opened, its closings in a row; whether its probe is out, whether a
 *  probe reached its server since an ordinary answer, how many probes found the network down; its
 *  reads waiting and what wakes them. */
type Gate = {
  failedAt: number[]
  url: string
  closedUntil: number
  openedAt: number
  closings: number
  probing: boolean
  reached: boolean
  downs: number
  waiting: number
  wake: ReturnType<typeof createDeferred<void>>
  armedAt: number
}
const gates = new Map<string, Gate>()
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
        ...{ failedAt: [], url: '', closedUntil: 0, openedAt: -Infinity, closings: 0 },
        ...{ probing: false, reached: false, downs: 0, waiting: 0, wake: createDeferred<void>() },
        armedAt: Infinity,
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
  target[verb]?.('offline', sayChange)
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
  gate.openedAt = cpuNow()
  closedGates--
  relisten()
  wakeAll(gate)
  sayChange()
  tellBack()
}

/** `gate` closes, or closes again, for its next wait: longer at each closing in a row, its count
 *  forgotten once it stayed open `GATE_CAP_MS`. */
function close(gate: Gate, now: number) {
  if (!gate.closedUntil) {
    if (now - gate.openedAt >= GATE_CAP_MS) gate.closings = 0
    closedGates++
    relisten()
    sayChange()
  }
  const wait = offline() ? OFFLINE_LOOK_MS : ladder(GATE_BASE_MS, GATE_CAP_MS, ++gate.closings)
  gate.closedUntil = now + wait
  gate.failedAt.length = 0
  wakeBy(gate, gate.closedUntil)
}

/** `gate`'s wait over, its probe: a `HEAD` past every cache to the last address that failed — any
 *  answer, opaque or not, opens it; a failure, or none within `PROBE_TIMEOUT_MS`, closes it again. */
function probe(gate: Gate) {
  if (gate.probing) return
  gate.probing = true
  const signal = AbortSignal.timeout(PROBE_TIMEOUT_MS)
  void fetch(gate.url, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal }).then(
    (answer) => {
      void answer.body?.cancel().catch(() => {})
      gate.probing = false
      gate.reached = true
      open(gate)
    },
    () => {
      gate.probing = false
      gate.reached = false
      gate.downs++
      close(gate, cpuNow())
    },
  )
}

/** A read waits on `gate` till it opens, or `signal` lets it go; each wait over, its probe. */
async function waitOpen(gate: Gate, signal: AbortSignal | undefined) {
  if (!gate.waiting++) sayChange()
  try {
    while (gate.closedUntil) {
      if (cpuNow() >= gate.closedUntil) probe(gate)
      else wakeBy(gate, gate.closedUntil) // a timer that ran a little early: again at its end
      await waited(gate.wake.promise, signal)
    }
  } finally {
    if (!--gate.waiting) sayChange()
  }
}

/** The connectivity gates of `checked`'s requests, by origin. */
export const link = {
  /** Nothing while `origin`'s gate is open: a request goes at once. Else what resolves once it
   *  opens, or rejects with the reason of `signal` once it aborts. A read never probes. */
  ready(origin: string, signal?: AbortSignal) {
    const gate = gates.get(origin)
    return gate?.closedUntil ? waitOpen(gate, signal) : undefined
  },
  /** A request to `origin` was answered: its failures in a row are over. It opens no gate — a
   *  cache may have answered —; a gate open long enough to forget its closings, idle, is let go. */
  answered(origin: string) {
    const gate = gates.get(origin)
    if (!gate) return
    gate.failedAt.length = 0
    gate.reached = false
    const calm = !gate.closedUntil && cpuNow() - gate.openedAt >= GATE_CAP_MS
    if (calm && !gate.waiting) gates.delete(origin)
  },
  /**
   * A request to `url` of `origin` failed by the network — `spent`, its read's quick tries with it.
   * Its server reached by a probe since, its origin is cut off — CORS, a refusal —: true, its gate
   * closed for the next probe. Else, offline, a burst of them, or `spent` close an open gate; one
   * closed already is closed again by its probe's failure alone.
   */
  failed(origin: string, url: string, spent = false) {
    const gate = gateOf(origin),
      now = cpuNow()
    gate.url = url
    if (gate.reached) return (gate.closedUntil || close(gate, now), true)
    if (gate.closedUntil) return false
    const { failedAt } = gate
    failedAt.push(now)
    if (failedAt.length > BURST_FAILURES) failedAt.shift()
    const burst = failedAt.length === BURST_FAILURES && now - failedAt[0] <= BURST_WINDOW_MS
    if (burst || spent || offline()) close(gate, now)
    return false
  },
  /** How many probes of `origin` found the network down: a cut-off origin's failures with one
   *  between are not in a row. */
  downs: (origin: string) => gates.get(origin)?.downs ?? 0,
  /** Whether the world waits on the network now: some gate closed, or some read waiting. */
  waits() {
    for (const gate of gates.values()) if (gate.closedUntil || gate.waiting) return true
    return false
  },
  /** Hears each change of what `waits` may say, and the platform going offline; returns its
   *  remover. */
  listen: (hook: () => void) => changes.subscribe(hook),
}
