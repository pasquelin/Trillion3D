/**
 * THE ENGINE'S CONNECTIVITY GATES, one per origin, about the network alone: every request `checked`
 * sends passes its origin's. A gate closes once `BURST_FAILURES` different addresses of its origin
 * failed by the network within `BURST_WINDOW_MS` — one blocked address is no network down —, at
 * the first failure while the platform says it is offline, or once a read spent its quick tries on
 * the network with its origin not reached meanwhile (`close`): then no read of that origin sends a
 * request, each waits, holding its place, as long as it takes. At the end of each wait, a spread
 * one (`ladder`) growing while the link stays dead — `OFFLINE_LOOK_MS` while offline —, the gate
 * sends its own probe, never a read (`probe`), to the last address of its origin that answered,
 * else the first that failed and its root. Any answer opens the gate; a failure closes it again.
 * Its closings in a row are forgotten once it stayed open `GATE_CAP_MS`; a closed gate nobody
 * waits on is let go, what it knew kept. The platform saying the network may be back (`online`,
 * the page shown again) opens every gate, and the page's security policy refusing an address of an
 * origin opens that origin's (`policyRefusals.ts`). A worker's waits are told to the thread that
 * started it, whose `waits` says them as its own (`linkReport.ts`, `workerLink.ts`).
 */
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { waited } from '../../../../sdk-core/src/runtime/sharedRead.ts'
import { signalWith } from '../../../../sdk-core/src/runtime/followSignal.ts'
import { createListeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import { ladder } from './readBackoff.ts'
import { probeOutcome, type ProbeAnswer, type ProbeOutcome } from './probe.ts'
import { hearPolicy } from './policyRefusals.ts'
import { reportsUp, reportUp } from './linkReport.ts'

/** Network failures within `BURST_WINDOW_MS` that close a gate. */
const BURST_FAILURES = 3
const BURST_WINDOW_MS = 1_000
/** A gate's first wait, ms, doubling while its probe fails, at most `GATE_CAP_MS`. */
const GATE_BASE_MS = 500
const GATE_CAP_MS = 8_000
/** The waits of a gate till its longest (`GATE_CAP_MS`): what an import no probe may tell is sent
 *  again at most, plus that longest one (`../../session/host/onDemand.ts`). */
export const GATE_STEPS = Math.log2(GATE_CAP_MS / GATE_BASE_MS) + 1
/** A gate's wait while the platform says it is offline, ms: its probe goes that often. */
const OFFLINE_LOOK_MS = 8_000
/** What an address's own probe is still given once its origin's answered, ms (`judged`): a late
 *  answer is its own — CORS, a refusal —, a probe still out then is a block. */
const ADDRESS_GRACE_MS = 3_000

/** Whether the platform says it is offline. */
export const offline = () => globalThis.navigator?.onLine === false

/** One origin's gate: its origin, when each address of it last failed by the network, the last
 *  address of it answered and the first that failed — what its probe asks (`addressOf`) —, when
 *  its origin was last reached (`reachedAt`, of `reaches`); when its wait ends
 *  (0: open), when it last opened, its closings in a row, whether its probe is out; its reads
 *  waiting and what wakes them. */
type Gate = {
  origin: string
  failedAt: Map<string, number>
  answered: string | undefined
  failedUrl: string | undefined
  reachedAt: number
  closedUntil: number
  openedAt: number
  closings: number
  probing: boolean
  asking: Promise<ProbeOutcome> | undefined
  waiting: number
  wake: ReturnType<typeof createDeferred<void>>
  armedAt: number
}
const gates = new Map<string, Gate>()
/** The origins reached in all — a read answered, a gate's probe answered —: a gate's `reachedAt`. */
let reaches = 0
let closedGates = 0
/** The host each worker this thread started waits on, as it reported it (`link.heard`). */
const workers = new Map<object, string>()
const changes = createListeners()
const sayChange = () => changes.tell((error) => console.error('[trillion3d]', error))

// A worker tells the thread that started it each change of what its reads wait on: that thread's
// world says it as it says its own (`linkReport.ts`).
let reported: string | null = null,
  closeHeard = false
changes.subscribe(() => {
  if (!reportsUp()) return
  const waits = link.waits() ?? null
  if (waits === reported) return
  reported = waits
  if (waits !== null) hearClose()
  reportUp({ waits })
})

/** A worker that closes itself (`close()`) while it waits takes its wait back first: the thread
 *  that started it hears no other end of a worker gone by its own hand. */
function hearClose() {
  const scope = globalThis as { close?: () => void }
  const close = scope.close
  if (closeHeard || typeof close !== 'function') return
  closeHeard = true
  scope.close = () => {
    if (reported !== null) reportUp({ waits: (reported = null) })
    close.call(globalThis)
  }
}

/** `origin`'s gate, open as it is made. */
function gateOf(origin: string) {
  let gate = gates.get(origin)
  if (!gate)
    gates.set(
      origin,
      (gate = {
        ...{ origin, failedAt: new Map(), answered: undefined, failedUrl: undefined, reachedAt: 0 },
        ...{ closedUntil: 0, openedAt: -Infinity, closings: 0 },
        ...{ probing: false, asking: undefined, waiting: 0, wake: createDeferred<void>() },
        armedAt: Infinity,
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
 *  supersedes is left to run: a read woken early only looks again. Nobody waiting, it is let go. */
function wakeBy(gate: Gate, at: number) {
  const now = cpuNow()
  if (gate.armedAt <= at && gate.armedAt > now) return
  gate.armedAt = at
  const ring = () => {
    if (gate.armedAt === at) gate.armedAt = Infinity
    wakeAll(gate)
    letGo(gate)
  }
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
  gate.failedAt.clear()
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
  gate.failedAt.clear()
  wakeBy(gate, gate.closedUntil)
}

/** `gate`, closed and nobody waiting on it, its probe back, is let go: open again, the platform
 *  heard no more for it, what it knew of its origin kept — when it was reached, its neutral address:
 *  one small record per origin that ever failed. */
function letGo(gate: Gate) {
  if (gate.closedUntil && !gate.waiting && !gate.probing) unclose(gate)
}

/** What `gate`'s probe asks: the last address of its origin answered, else the first that failed,
 *  else its root. */
const addressOf = (gate: Gate) => gate.answered ?? gate.failedUrl ?? `${gate.origin}/`

/** What `gate`'s origin says to its probe (`probeOutcome`): its address (`addressOf`), or — none
 *  of it answered yet, the first that failed silent, a blocked one maybe — its root. Answered by
 *  either, it answers; silent by either, it is silent — a root the page's policy refuses to probe
 *  says nothing of an outage of its reads' folder —; else it cannot be probed. */
async function reachable(gate: Gate): Promise<ProbeOutcome> {
  const first = await probeOutcome(addressOf(gate))
  if (first === 'answered' || gate.answered || gate.failedUrl === undefined) return first
  const root = await probeOutcome(`${gate.origin}/`)
  return root === 'answered' ? root : first === 'silent' ? first : root
}

/** `gate`'s one probe of its origin in flight (`reachable`), shared by whoever asks meanwhile. */
const asked = (gate: Gate) =>
  (gate.asking ??= reachable(gate).finally(() => (gate.asking = undefined)))

/** `gate`, its wait over, probes its origin (`reachable`): answered, it opens and its origin counts
 *  reached; silent, it closes again — unless the platform opened it meanwhile. Where the page's
 *  policy lets no probe tell (`'unprobeable'`), what waits there is the probe: the gate opens at the
 *  end of each wait — never while the platform says offline —, its origin not counted reached, and
 *  what fails again closes it for the next. */
async function probed(gate: Gate) {
  if (gate.probing) return
  gate.probing = true
  const said = await asked(gate)
  gate.probing = false
  if (said === 'answered') gate.reachedAt = ++reaches
  if (said === 'answered' || (said === 'unprobeable' && !offline())) open(gate)
  else if (gate.closedUntil) close(gate, cpuNow())
  letGo(gate)
}

/** Where a request to `url`, an address of `gate`'s origin, failed (`Verdict`): the two probes sent
 *  together — `url`'s own, none where it is unknown, and the gate's (`asked`) —, `'address'` once
 *  its own answered; `'origin'` once only the gate's did, its own given `ADDRESS_GRACE_MS` more —
 *  none, `hasty`, for a caller that needs no more than an answer —; once neither answered, none where
 *  one was silent, else `'untellable'`.
 *  `signal` aborting rejects with its reason. Decided, its address's
 *  probe still out is let go (`stop`): no request is left open behind it; the gate's, shared, runs
 *  on for its gate. What `url`'s own probe heard is told to `heard` (`probeOutcome`). */
function judged(
  gate: Gate,
  url: string | undefined,
  signal: AbortSignal | undefined,
  hasty: boolean,
  heard?: (answer: ProbeAnswer) => void,
) {
  const stop = new AbortController()
  return new Promise<Verdict>((resolve, reject) => {
    let address: ProbeOutcome | undefined = url === undefined ? 'unprobeable' : undefined,
      origin: ProbeOutcome | undefined
    let grace: ReturnType<typeof setTimeout> | undefined
    const end = (verdict: Verdict) => (clearTimeout(grace), stop.abort(), resolve(verdict))
    const failed = (error: unknown) => (clearTimeout(grace), stop.abort(), reject(error))
    const settle = () => {
      if (address === 'answered') end('address')
      else if (origin === 'answered' && (hasty || address !== undefined)) end('origin')
      else if (origin === 'answered') grace ??= setTimeout(() => end('origin'), ADDRESS_GRACE_MS)
      else if (address !== undefined && origin !== undefined)
        end(address === 'silent' || origin === 'silent' ? undefined : 'untellable')
    }
    if (url !== undefined)
      probeOutcome(url, signalWith(stop.signal, signal), heard).then(
        (said) => ((address = said), settle()),
        failed,
      )
    waited(asked(gate), signal).then((said) => ((origin = said), settle()), failed)
  })
}

/** Where a failed request is at fault (`link.judge`): its address alone, answering its probe;
 *  its address, its origin answering; nowhere a probe may tell, the page's policy refusing them all
 *  — what failed is then the probe of its gate (`probed`) —; none, the network down. */
type Verdict = 'address' | 'origin' | 'untellable' | undefined

// An origin the page's policy refuses is no network down: its gate opens, and each read waiting
// there goes back to its request, refused by name (`checked.ts`).
hearPolicy((origin) => {
  const gate = gates.get(origin)
  if (gate) open(gate)
})

/** A read waits on `gate` till it opens, or `signal` lets it go; each wait over, its probe. */
async function waitOpen(gate: Gate, signal: AbortSignal | undefined) {
  if (!gate.waiting++) sayChange()
  try {
    while (gate.closedUntil) {
      if (cpuNow() >= gate.closedUntil) void probed(gate)
      else wakeBy(gate, gate.closedUntil) // a timer that ran a little early: again at its end
      await waited(gate.wake.promise, signal)
    }
  } finally {
    if (!--gate.waiting) sayChange()
    letGo(gate)
  }
}

/** The connectivity gates of `checked`'s requests, by origin. */
export const link = {
  /** Nothing while `origin`'s gate is open: a request goes at once. Else what resolves once it
   *  opens, or rejects with the reason of `signal` once it aborts. */
  ready(origin: string, signal?: AbortSignal) {
    const gate = gates.get(origin)
    return gate?.closedUntil ? waitOpen(gate, signal) : undefined
  },
  /** A request to `url` of `origin` was answered: its origin reached, `url` the address its gate's
   *  probe asks from now on, its network failures over. */
  answered(origin: string, url: string) {
    const gate = gateOf(origin)
    gate.reachedAt = ++reaches
    gate.answered = url
    gate.failedAt.clear()
  },
  /** When `origin` was last reached, of all origins' reaches: a read that saw it move while it
   *  failed knows the network up there. */
  reached: (origin: string) => gates.get(origin)?.reachedAt ?? 0,
  /** A request to `url` of `origin` failed by the network: offline, or `BURST_FAILURES` different
   *  addresses within `BURST_WINDOW_MS`, close an open gate. */
  failed(origin: string, url: string) {
    const gate = gateOf(origin),
      now = cpuNow(),
      { failedAt } = gate
    gate.failedUrl ??= url
    if (gate.closedUntil) return
    failedAt.set(url, now)
    for (const [address, at] of failedAt) if (now - at > BURST_WINDOW_MS) failedAt.delete(address)
    if (failedAt.size >= BURST_FAILURES || offline()) close(gate, now)
  },
  /** Whether `origin`'s neutral address answers its probe (`probe`), till `signal` lets it go: the
   *  network up there, whatever one address of it does. */
  probe: async (origin: string, signal?: AbortSignal) =>
    (await waited(asked(gateOf(origin)), signal)) === 'answered',
  /**
   * Where a request to `url` of `origin` that failed by the network is at fault (`judged`):
   * `'address'` where its own probe answered (CORS, a refusal), `'origin'` where only its origin
   * answered (a block); `'untellable'` where the page's policy refuses every probe, none — offline,
   * a probe silent —, `origin`'s gate closed in both, where what failed waits. The one judgement of
   * a read whose quick tries are spent (`checked.ts`) and of a failed import of the engine's code
   * (`../../session/host/onDemand.ts`), `hasty`: it needs no more than an answer, and its chunk is
   * no address for its gate's probe — a read's tells more. `last`: an `'untellable'` verdict ends
   * the caller, who will wait at the gate no more — it closes nothing, no wait left shown for it.
   * `signal` aborting rejects with its reason. What `url`'s probe heard — its status, its type —
   * is told to `heard`.
   */
  async judge(
    origin: string,
    url: string | undefined,
    signal?: AbortSignal,
    hasty = false,
    last = false,
    heard?: (answer: ProbeAnswer) => void,
  ) {
    const verdict = offline() ? undefined : await judged(gateOf(origin), url, signal, hasty, heard)
    const waits = verdict === undefined || (verdict === 'untellable' && !last)
    if (waits) link.close(origin, hasty ? undefined : url)
    return verdict
  },
  /** A request of `url` of `origin` — none for an import, whose chunk its gate's probe does not ask
   *  — failed by the network after its tries, its origin not reached meanwhile: `origin`'s gate
   *  closes, its probe to decide when it goes again. */
  close(origin: string, url?: string) {
    const gate = gateOf(origin)
    gate.failedUrl ??= url
    if (!gate.closedUntil) close(gate, cpuNow())
  },
  /** The host the world waits on now: a gate closed or waited on, this thread's or a worker's it
   *  started (`heard`); none while the network is up. */
  waits() {
    for (const [origin, gate] of gates)
      if (gate.closedUntil || gate.waiting)
        return URL.canParse(origin) ? new URL(origin).host : origin
    for (const host of workers.values()) return host
    return undefined
  },
  /** What a worker this thread started waits on (`host`), told by its reports (`workerLink.ts`);
   *  none (`null`) once it waits no more or is gone. */
  heard(worker: object, host: string | null) {
    if (host === (workers.get(worker) ?? null)) return
    if (host === null) workers.delete(worker)
    else workers.set(worker, host)
    sayChange()
  },
  /** Hears each change of what `waits` may say, and the platform going offline; returns its
   *  remover. */
  listen: (hook: () => void) => changes.subscribe(hook),
}
