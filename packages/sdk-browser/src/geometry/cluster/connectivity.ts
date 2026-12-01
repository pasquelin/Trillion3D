/**
 * THE ENGINE'S CONNECTIVITY GATES, one per origin, about the network alone: every request `checked`
 * sends passes its origin's. A gate closes once `BURST_FAILURES` requests to its origin failed by
 * the network within `BURST_WINDOW_MS` — at the first while the platform says it is offline —, or
 * once a read spent its quick tries on the network (`close`): then no read of that origin sends a
 * request, each waits, holding its place, as long as it takes. At the end of each wait, a spread
 * one (`ladder`) growing while the link stays dead — `OFFLINE_LOOK_MS` while offline —, the gate
 * sends its own probe, never a read: a `HEAD` past every cache, `no-cors` (`probe`). Answered,
 * opaque as it may be, the gate opens; failed, it closes again. Its closings in a row are forgotten
 * once it stayed open `GATE_CAP_MS`; a closed gate nobody waits on is let go. The platform saying
 * the network may be back (`online`, the page shown again) opens every gate.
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

/** Whether `url`'s server answers a `HEAD` past every cache, `no-cors` — an opaque answer is one
 *  —, within `PROBE_TIMEOUT_MS`. */
export async function probe(url: string) {
  const signal = AbortSignal.timeout(PROBE_TIMEOUT_MS)
  try {
    const answer = await fetch(url, { method: 'HEAD', mode: 'no-cors', cache: 'no-store', signal })
    void answer.body?.cancel().catch(() => {})
    return true
  } catch {
    return false
  }
}

/** One origin's gate: its last network failures and the last address that failed; when its wait
 *  ends (0: open), when it last opened, its closings in a row, whether its probe is out; its reads
 *  waiting and what wakes them. */
type Gate = {
  failedAt: number[]
  url: string
  closedUntil: number
  openedAt: number
  closings: number
  probing: boolean
  waiting: number
  wake: ReturnType<typeof createDeferred<void>>
  armedAt: number
}
const gates = new Map<string, Gate>()
/** How many times each origin was reached — a read answered, its gate's probe answered. */
const reached = new Map<string, number>()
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
        ...{ probing: false, waiting: 0, wake: createDeferred<void>(), armedAt: Infinity },
      }),
    )
  return gate
}

/** The platform says the network may be back: every gate opens. */
const platformBack = () => gates.forEach((gate) => open(gate))
const shown = () => globalThis.document?.visibilityState === 'visible' && platformBack()
type Platform = Partial<Pick<EventTarget, 'addEventListener' | 'removeEventListener'>>
let listening = false
/** The platform is listened to while some gate is closed. */
function relisten() {
  const target = globalThis as Platform
  // A platform with no events (a worker's tests) is listened to once it has them.
  const want = closedGates > 0 && !!target.addEventListener
  if (want === listening) return
  listening = want
  const verb = want ? 'addEventListener' : 'removeEventListener'
  target[verb]?.('online', platformBack)
  target[verb]?.('offline', sayChange)
  globalThis.document?.[verb]('visibilitychange', shown)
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

/** `gate` leaves the closed ones: opened, or let go. */
function unclose(gate: Gate) {
  gate.closedUntil = 0
  closedGates--
  relisten()
  sayChange()
}

/** `gate` opens, if it was closed: its reads go. */
function open(gate: Gate) {
  gate.failedAt.length = 0
  if (!gate.closedUntil) return
  gate.openedAt = cpuNow()
  unclose(gate)
  wakeAll(gate)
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

/** `origin`'s gate, closed and nobody waiting on it, its probe back, is let go. */
function letGo(origin: string, gate: Gate) {
  if (!gate.closedUntil || gate.waiting || gate.probing) return
  gates.delete(origin)
  unclose(gate)
}

/** `origin`'s gate, its wait over, probes the last address that failed: answered, it opens and its
 *  origin counts reached; failed, it closes again — unless the platform opened it meanwhile. */
async function probed(origin: string, gate: Gate) {
  if (gate.probing) return
  gate.probing = true
  const answered = await probe(gate.url)
  gate.probing = false
  if (answered) {
    reached.set(origin, (reached.get(origin) ?? 0) + 1)
    open(gate)
  } else if (gate.closedUntil) close(gate, cpuNow())
  letGo(origin, gate)
}

/** A read waits on `origin`'s gate till it opens, or `signal` lets it go; each wait over, its
 *  probe. */
async function waitOpen(origin: string, gate: Gate, signal: AbortSignal | undefined) {
  if (!gate.waiting++) sayChange()
  try {
    while (gate.closedUntil) {
      if (cpuNow() >= gate.closedUntil) void probed(origin, gate)
      else wakeBy(gate, gate.closedUntil) // a timer that ran a little early: again at its end
      await waited(gate.wake.promise, signal)
    }
  } finally {
    if (!--gate.waiting) sayChange()
    letGo(origin, gate)
  }
}

/** The connectivity gates of `checked`'s requests, by origin. */
export const link = {
  /** Nothing while `origin`'s gate is open: a request goes at once. Else what resolves once it
   *  opens, or rejects with the reason of `signal` once it aborts. */
  ready(origin: string, signal?: AbortSignal) {
    const gate = gates.get(origin)
    return gate?.closedUntil ? waitOpen(origin, gate, signal) : undefined
  },
  /** A request to `origin` was answered: its origin reached, its failures in a row over. A gate
   *  open long enough to forget its closings is let go. */
  answered(origin: string) {
    reached.set(origin, (reached.get(origin) ?? 0) + 1)
    const gate = gates.get(origin)
    if (!gate) return
    gate.failedAt.length = 0
    if (!gate.closedUntil && cpuNow() - gate.openedAt >= GATE_CAP_MS) gates.delete(origin)
  },
  /** How many times `origin` was reached: a read that saw it move while it failed knows the
   *  network up there. */
  reached: (origin: string) => reached.get(origin) ?? 0,
  /** A request to `url` of `origin` failed by the network: offline, or a burst of them, closes an
   *  open gate. */
  failed(origin: string, url: string) {
    const gate = gateOf(origin),
      now = cpuNow()
    gate.url = url
    if (gate.closedUntil) return
    const { failedAt } = gate
    failedAt.push(now)
    if (failedAt.length > BURST_FAILURES) failedAt.shift()
    const burst = failedAt.length === BURST_FAILURES && now - failedAt[0] <= BURST_WINDOW_MS
    if (burst || offline()) close(gate, now)
  },
  /** A read of `url` spent its quick tries on the network: `origin`'s gate closes, its probe to
   *  decide when it goes again. */
  close(origin: string, url: string) {
    const gate = gateOf(origin)
    gate.url = url
    if (!gate.closedUntil) close(gate, cpuNow())
  },
  /** The host the world waits on now: a gate closed or waited on; none while the network is up. */
  waits() {
    for (const [origin, gate] of gates)
      if (gate.closedUntil || gate.waiting)
        return URL.canParse(origin) ? new URL(origin).host : origin
    return undefined
  },
  /** Hears each change of what `waits` may say, and the platform going offline; returns its
   *  remover. */
  listen: (hook: () => void) => changes.subscribe(hook),
}
