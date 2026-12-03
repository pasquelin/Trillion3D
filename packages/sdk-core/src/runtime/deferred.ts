/** A promise and the native functions that settle it, called from elsewhere: the executor runs at
 *  once, so `resolve` and `reject` are set before this returns (the lib is ES2023, without
 *  `Promise.withResolvers`). */
export function createDeferred<T>() {
  let resolve!: (value: T) => void, reject!: (reason: unknown) => void
  const promise = new Promise<T>((yes, no) => {
    resolve = yes
    reject = no
  })
  return { promise, resolve, reject }
}

/** Settles once every promise `flights` holds now has settled, fulfilled or rejected; nothing for
 *  none: what work in flight, held in a set it leaves once settled, is waited by. */
export const settledAll = (flights: ReadonlySet<Promise<unknown>>) =>
  flights.size ? Promise.allSettled(flights) : undefined
