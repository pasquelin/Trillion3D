/**
 * The calls a thread of the module makes to the host worker, answered before the thread goes on:
 * each thread has a mailbox in shared memory — its state, the call, the answer, the arguments —,
 * writes its call there, rings the host's bell and waits on its own state; the host, which never
 * blocks, wakes on the bell, takes every call it finds, and answers each in its mailbox, at once or
 * once a promise settles, waking the thread that waits on it. A thread making one call at a time,
 * the host sees each thread's calls in their order and all of them in the order they came.
 */

/** The most arguments a call takes (`path_open`'s nine). */
const MAX_ARGS = 12
/** A mailbox's head, four words — state, call, answer, then the count of arguments and which of
 *  them are 64-bit (`COUNT_SHIFT`) —, then the arguments, one 64-bit word each. */
const HEAD_WORDS = 4
export const MAILBOX_BYTES = HEAD_WORDS * 4 + MAX_ARGS * 8

/** Where the count of arguments sits in the head's last word, above the mask of the 64-bit ones. */
const COUNT_SHIFT = 16

const IDLE = 0
const ASKED = 1
const TAKEN = 2
const ANSWERED = 3

/** A mailbox's views: its head, its arguments as 64-bit words, and as 32-bit halves, low first. */
export interface Mailbox {
  head: Int32Array
  args: BigInt64Array
  halves: Uint32Array
}

/** The views of the mailbox in `buffer`. */
export function mailboxOf(buffer: SharedArrayBuffer): Mailbox {
  return {
    head: new Int32Array(buffer, 0, HEAD_WORDS),
    args: new BigInt64Array(buffer, HEAD_WORDS * 4, MAX_ARGS),
    halves: new Uint32Array(buffer, HEAD_WORDS * 4, MAX_ARGS * 2),
  }
}

/**
 * Call `call` with `args` made from the thread that owns `box`, the host's `bell` rung: the answer,
 * once the host gave it. The thread waits all along; a worker may.
 */
export function callHost(box: Mailbox, bell: Int32Array, call: number, args: (number | bigint)[]) {
  if (args.length > MAX_ARGS) throw new Error(`a host call takes at most ${MAX_ARGS} arguments`)
  let wide = 0
  for (let k = 0; k < args.length; k++) {
    const arg = args[k]
    // A 32-bit argument comes from WebAssembly signed; every one WASI and the GPU take is
    // unsigned, as its low half reads it.
    if (typeof arg === 'bigint') {
      wide |= 1 << k
      box.args[k] = arg
    } else box.halves[2 * k] = arg
  }
  box.head[1] = call
  box.head[3] = wide | (args.length << COUNT_SHIFT)
  Atomics.store(box.head, 0, ASKED)
  Atomics.add(bell, 0, 1)
  Atomics.notify(bell, 0)
  for (let state = ASKED; state !== ANSWERED; state = Atomics.load(box.head, 0))
    Atomics.wait(box.head, 0, state)
  const answer = box.head[2]
  Atomics.store(box.head, 0, IDLE)
  return answer
}

/** A call's answer: an error code or a value, at once or once the host can give it. */
export type Answer = number | Promise<number>
/** A call as the host serves it: its arguments as the thread passed them. */
export type Call = (...args: (number | bigint)[]) => Answer
/** What the host does with a call: its answer, at once or later. */
type Serve = (call: number, args: (number | bigint)[], thread: number) => Answer

/** `answer` given in `box`, its thread woken. */
function answer(box: Mailbox, value: number) {
  box.head[2] = value
  Atomics.store(box.head, 0, ANSWERED)
  Atomics.notify(box.head, 0)
}

/** The call waiting in `box`, taken: its number and arguments, each as the thread passed it. */
function take(box: Mailbox) {
  Atomics.store(box.head, 0, TAKEN)
  const shape = box.head[3]
  const args: (number | bigint)[] = []
  for (let k = 0; k < shape >>> COUNT_SHIFT; k++)
    args.push(shape & (1 << k) ? box.args[k] : box.halves[2 * k])
  return { call: box.head[1], args }
}

/** The call waiting in `box`, if one is, served by `serve`; a call that throws, or whose promise
 *  rejects, answers its failure (`failureOf`). */
function serveBox(box: Mailbox, thread: number, serve: Serve, failureOf: (call: number) => number) {
  if (Atomics.load(box.head, 0) !== ASKED) return
  const { call, args } = take(box)
  let value: Answer
  try {
    value = serve(call, args, thread)
  } catch {
    value = failureOf(call)
  }
  if (typeof value === 'number') answer(box, value)
  else
    value.then(
      (v) => answer(box, v),
      () => answer(box, failureOf(call)),
    )
}

/** The longest the host serves on end, in ms, before it lets the device's answers in: they come as
 *  tasks of the worker, which a loop that never waits would keep out. */
const SERVING_SLICE_MS = 1

/**
 * Serves the calls of the mailboxes `boxes` holds (thread number → mailbox) with `serve`, waking on
 * `bell`, until it is stopped (`stop`, which rings the bell). A call that throws, or whose promise
 * rejects, answers its failure (`failureOf`): an error code, no object, a refused thread.
 */
export function serveMailboxes(
  bell: Int32Array,
  boxes: Map<number, Mailbox>,
  serve: Serve,
  failureOf: (call: number) => number,
) {
  let stopped = false
  const turn = new MessageChannel()
  const nextTask = () =>
    new Promise<void>((resolve) => {
      turn.port1.onmessage = () => resolve()
      turn.port2.postMessage(null)
    })
  const served = (async () => {
    let since = performance.now()
    while (!stopped) {
      const rung = Atomics.load(bell, 0)
      // A call served may stop the host (an exit): the calls after it wait, never served.
      boxes.forEach((box, thread) => stopped || serveBox(box, thread, serve, failureOf))
      if (Atomics.load(bell, 0) === rung) {
        const waited = waitAsync(bell, 0, rung, Infinity)
        if (waited.async) await waited.value
        since = performance.now()
      } else if (performance.now() - since > SERVING_SLICE_MS) {
        await nextTask()
        since = performance.now()
      }
    }
  })().finally(() => turn.port1.close())
  return {
    served,
    stop() {
      stopped = true
      Atomics.add(bell, 0, 1)
      Atomics.notify(bell, 0)
    },
  }
}

/** `Atomics.waitAsync` (ES2024), which the repository's library does not type yet. */
const waitAsync = (
  Atomics as unknown as {
    waitAsync(
      array: Int32Array,
      index: number,
      value: number,
      timeout: number,
    ): { async: false; value: string } | { async: true; value: Promise<string> }
  }
).waitAsync
