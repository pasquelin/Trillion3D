/**
 * The calls of WASI preview 1 each thread of the module answers itself, touching nothing another
 * thread shares: its arguments and environment, the clocks, random bytes, a nap, a yield. The
 * clocks are one for every thread — the page's time origin plus its time since —, so an instant one
 * thread takes compares with another's. A nap is the thread's own wait on a word no one wakes.
 */
import { CLOCK, ERRNO, EVENT, SUBSCRIPTION, SUBSCRIPTION_ABSTIME } from './wasiLayout.ts'
import type { Call } from './mailbox.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'

const encoder = new TextEncoder()

/** The worker's time origin: its whole milliseconds, in nanoseconds, and the rest, in ms. */
const ORIGIN_NS = BigInt(Math.floor(performance.timeOrigin)) * 1_000_000n
const ORIGIN_REST = performance.timeOrigin - Math.floor(performance.timeOrigin)

/** Nanoseconds since the epoch, the same clock in every worker of the page: the time origin's
 *  whole milliseconds apart from the rest, so no nanosecond is lost to a double's 53 bits. */
export const wasiNow = () => ORIGIN_NS + BigInt(Math.round((ORIGIN_REST + performance.now()) * 1e6))

/** The monotonic clock every thread reads through `last`, the latest time any gave: never earlier
 *  than one another thread read, whatever the small skews of their time origins. */
function monotonic(last: BigInt64Array) {
  const now = wasiNow()
  for (;;) {
    const seen = Atomics.load(last, 0)
    const time = now > seen ? now : seen
    if (time === seen || Atomics.compareExchange(last, 0, seen, time) === seen) return time
  }
}

/** `strings` laid as WASI lays its arguments: their pointers at `list`, their bytes at `bytes`. */
function layStrings(memory: ArrayBufferLike, strings: readonly string[], [list, bytes]: number[]) {
  const view = new DataView(memory)
  const out = new Uint8Array(memory)
  let at = bytes
  strings.forEach((string, k) => {
    const encoded = encoder.encode(`${string}\0`)
    view.setUint32(list + 4 * k, at, true)
    out.set(encoded, at)
    at += encoded.length
  })
  return ERRNO.SUCCESS
}

/** The count of `strings` and their bytes, each ended by a zero, written at `count` and `size`. */
function sizeStrings(memory: ArrayBufferLike, strings: readonly string[], [count, size]: number[]) {
  const view = new DataView(memory)
  const bytes = strings.reduce((sum, s) => sum + encoder.encode(s).length + 1, 0)
  view.setUint32(count, strings.length, true)
  view.setUint32(size, bytes, true)
  return ERRNO.SUCCESS
}

/** A clock subscription's wait in milliseconds from now: its delay, or its time less now. */
function waitOf(view: DataView, at: number) {
  const timeout = view.getBigUint64(at + SUBSCRIPTION.TIMEOUT, true)
  const absolute = (view.getUint16(at + SUBSCRIPTION.FLAGS, true) & SUBSCRIPTION_ABSTIME) !== 0
  const left = absolute ? timeout - wasiNow() : timeout
  return left > 0n ? Number(left) / 1e6 : 0
}

/**
 * `poll_oneoff` over clocks alone — the module's threads read no stream through a poll —: the
 * nearest waited for on `nap`, every clock due by then written as an event: the error code.
 */
function pollClocks(
  memory: () => ArrayBufferLike,
  nap: Int32Array,
  [from, into, count, out]: number[],
) {
  const view = new DataView(memory())
  const waits: number[] = []
  for (let k = 0; k < count; k++) {
    const at = from + k * SUBSCRIPTION.BYTES
    if (view.getUint8(at + SUBSCRIPTION.TAG) !== 0) return ERRNO.NOTSUP
    waits.push(waitOf(view, at))
  }
  const wait = minOf(waits)
  if (wait > 0 && wait < Infinity) Atomics.wait(nap, 0, 0, wait)
  // Another thread may have grown the memory meanwhile: its view is taken anew.
  const after = new DataView(memory())
  let fired = 0
  waits.forEach((due, k) => {
    if (due > wait) return
    const event = into + fired++ * EVENT.BYTES
    const userdata = after.getBigUint64(from + k * SUBSCRIPTION.BYTES + SUBSCRIPTION.USERDATA, true)
    after.setBigUint64(event + EVENT.USERDATA, userdata, true)
    after.setUint16(event + EVENT.ERROR, 0, true)
    after.setUint8(event + EVENT.TYPE, 0)
  })
  after.setUint32(out, fired, true)
  return ERRNO.SUCCESS
}

/** The thread's own calls, its memory read through `memory`, its arguments `args`, the monotonic
 *  clock every thread shares in `clock` (`monotonic`); its environment empty. */
export function wasiSystem(
  memory: () => ArrayBufferLike,
  args: readonly string[],
  clock: SharedArrayBuffer,
): Record<string, Call> {
  const last = new BigInt64Array(clock)
  // The word a nap waits on: never written, never woken.
  const nap = new Int32Array(new SharedArrayBuffer(4))
  // A 32-bit argument comes from WebAssembly signed: an address past 2 GiB is read unsigned, as the
  // host's calls read theirs (`mailbox.ts`).
  const n = (word: number | bigint) => Number(word) >>> 0
  return {
    args_get: (list, bytes) => layStrings(memory(), args, [n(list), n(bytes)]),
    args_sizes_get: (count, size) => sizeStrings(memory(), args, [n(count), n(size)]),
    environ_get: () => ERRNO.SUCCESS,
    environ_sizes_get: (count, size) => sizeStrings(memory(), [], [n(count), n(size)]),
    clock_res_get(id, out) {
      if (n(id) > CLOCK.THREAD_CPUTIME) return ERRNO.INVAL
      new DataView(memory()).setBigUint64(n(out), 1000n, true)
      return ERRNO.SUCCESS
    },
    clock_time_get(id, _precision, out) {
      if (n(id) > CLOCK.THREAD_CPUTIME) return ERRNO.INVAL
      const time = n(id) === CLOCK.REALTIME ? wasiNow() : monotonic(last)
      new DataView(memory()).setBigUint64(n(out), time, true)
      return ERRNO.SUCCESS
    },
    random_get(at, length) {
      // The random source fills no shared memory: filled apart, then copied, at most 64 KiB a time.
      const out = new Uint8Array(memory(), n(at), n(length))
      for (let k = 0; k < out.length; k += 65536) {
        const chunk = new Uint8Array(Math.min(65536, out.length - k))
        crypto.getRandomValues(chunk)
        out.set(chunk, k)
      }
      return ERRNO.SUCCESS
    },
    poll_oneoff: (subscriptions, events, count, out) =>
      pollClocks(memory, nap, [n(subscriptions), n(events), n(count), n(out)]),
    sched_yield: () => ERRNO.SUCCESS,
    proc_raise: () => ERRNO.NOSYS,
  }
}
