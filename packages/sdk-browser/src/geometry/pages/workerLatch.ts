import { holdIdle } from '../../frame/scheduling.ts'
import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'

/** How long a worker no task asked is kept: the tasks of a camera's moves and of its pauses share
 *  one; a page at rest gives its threads back, and its next task makes them again.
 *  @internal */
export const WORKER_IDLE_MS = 10_000

/** What a latch holds: a worker that says whether it lives and what it owes, and retires. */
type Latched = { readonly alive: boolean; readonly owed: number; retire(): void }
/** A worker's start probe: whether it serves. */
type Probe<T> = (worker: T) => Promise<boolean>

/** The latch `createWorkerLatch` makes. */
class WorkerLatch<T extends Latched> {
  readonly #make: () => T | undefined
  readonly #probe: Probe<T> | undefined
  readonly #idle: ReturnType<typeof holdIdle>
  readonly #idleMs: number
  /** When a task last opened it, on the engine's CPU clock (`cpuNow`) — a wall clock set back, a
   *  resume or a correction, holds nothing for the jump —, written in place: a use stamps it, and
   *  the one idle wait armed (`#armed`) is armed again for the time left when it runs out. */
  readonly #used = new Float64Array(1)
  #armed = false
  #held: T | undefined
  /** `undefined` until the probe answered, then its verdict; false once broken. */
  #started: boolean | undefined
  #epoch = 0

  constructor(make: () => T | undefined, probe: Probe<T> | undefined, idleMs: number) {
    this.#make = make
    this.#probe = probe
    this.#idle = holdIdle(idleMs)
    this.#idleMs = idleMs
  }

  /** The epoch a task is asked under: one more at each release. */
  get epoch() {
    return this.#epoch
  }

  /** The worker if it serves now, `undefined` otherwise; none made for a task `asked` under an
   *  epoch released since. */
  open(asked = this.#epoch) {
    if (asked !== this.#epoch || this.#started === false) return undefined
    if (!this.#held) {
      const made = this.#make()
      if (!made) return undefined
      this.#held = made
      if (this.#probe) void this.#probe(made).then((ok) => this.#answered(made, ok))
      else this.#started = true
    }
    this.#used[0] = cpuNow()
    if (!this.#armed) this.#arm(this.#idleMs)
    if (this.#started && !this.#held.alive) this.#started = false
    return this.#started ? this.#held : undefined
  }

  /** The worker made so far, alive or not. */
  get held() {
    return this.#held
  }

  /** Whether it broke: its tasks run on the main thread until `release`. */
  get broken() {
    return this.#started === false
  }

  /** The worker retired without cutting a task in flight, and the epoch closed: a task asked
   *  before makes none, the next one asked makes it again. */
  release() {
    this.#idle.stop()
    this.#armed = false
    this.#letGo()
    this.#epoch++
  }

  /** The worker retired without cutting a task in flight; the next use makes it again. */
  #letGo() {
    this.#held?.retire()
    this.#held = undefined
    this.#started = undefined
  }

  /** The one idle wait, armed for `ms`. */
  #arm(ms: number) {
    this.#armed = true
    this.#idle.restart(this.#idled, ms)
  }

  /** The idle wait ran out: armed again for what is left of the hold since the last task; past it,
   *  no task asked it for its hold, and it retires once it owes no answer — unless it broke, dead
   *  since its last task included, which only a release forgets. */
  readonly #idled = (): void => {
    this.#armed = false
    const left = this.#idleMs - msSince(this.#used[0])
    if (left > 0) return this.#arm(left)
    if (this.#started && this.#held?.alive === false) this.#started = false
    if (this.#started === false) return
    if (this.#held?.owed) this.#arm(this.#idleMs)
    else this.#letGo()
  }

  /** The probe's verdict on `made`, unless it was released since. */
  #answered(made: T, ok: boolean) {
    if (this.#held !== made) return
    this.#started = ok
    if (!ok) this.#held = undefined
  }
}

/**
 * A WORKER THAT MAY FAIL, AND THE MAIN THREAD BEHIND IT: the one lifecycle of the page tasks' pool
 * (`../work/host.ts`) and of the integration lane (`../integration/host.ts`), over the engine's worker
 * host (`../../session/host/workerPool.ts`). Made at its first use; it serves once its start probe said yes —
 * at once without a probe —, and is latched broken when the probe says no or the worker dies after:
 * its tasks then run on the main thread for the rest of the session, as relaunching a lost worker
 * on every task would turn a failure into a loop. Nothing waits on the probe: until it answers, the
 * caller runs its task on the main thread, so no task ever depends on a worker starting.
 *
 * Nothing keeps a worker its tasks no longer ask. Each release is an epoch: a task opens the latch
 * with the epoch it was asked under (`epoch`), and one a release overtook — a closed world's, still
 * waiting as the world closed — makes no worker, which nothing would retire, and runs on the main
 * thread. A worker no task asked for `idleMs` retires as well once it owes no answer, its epoch
 * kept: the next task makes it again.
 */
export function createWorkerLatch<T extends Latched>(
  make: () => T | undefined,
  probe?: Probe<T>,
  idleMs = WORKER_IDLE_MS,
) {
  return new WorkerLatch(make, probe, idleMs)
}
