import type { createHostRankDelta } from './hostRanks.ts'
import type { Ranked } from './rankClosures.ts'

/** `records`' bundles read from now on through a getter that counts each read: a moved frame closes
 *  a tabled rank over integers, and reads none (#1569). */
export function countBundleReads(records: readonly Ranked[]) {
  const reads = { count: 0 }
  for (const rec of records) {
    const dependencies = rec.dependencies
    Object.defineProperty(rec, 'dependencies', {
      get: () => (reads.count++, dependencies),
      configurable: true,
    })
  }
  return reads
}

const TYPED = ['Int32Array', 'Uint32Array', 'Uint8Array'] as const

/** The typed arrays `run` makes by name — `new Int32Array(…)` and its kin —, counted through the
 *  global constructors, wrapped for the time it runs. A list grown from one already held is made
 *  from that one's own kind (`resized`), and is not counted. */
export function typedArraysMade(run: () => void) {
  const global = globalThis as unknown as Record<(typeof TYPED)[number], Int32ArrayConstructor>
  const kept = TYPED.map((name) => global[name])
  let made = 0
  TYPED.forEach((name, at) => {
    global[name] = new Proxy(kept[at], {
      construct: (target, args) => (made++, Reflect.construct(target, args)),
    })
  })
  try {
    run()
  } finally {
    TYPED.forEach((name, at) => (global[name] = kept[at]))
  }
  return made
}

/** What `make` returns, each `Int32Array` it makes — the rank table among them, and the lists grown
 *  from one (`resized` makes them from its `constructor`) — counting from then on each entry read
 *  in `reads.count`: the table is the delta's own, so its reads are counted where it is made. */
export function countInt32Reads<T>(make: () => T) {
  const reads = { count: 0 }
  const kept = globalThis.Int32Array
  const counted: Int32ArrayConstructor = new Proxy(kept, {
    construct: (target, args) =>
      new Proxy(Reflect.construct(target, args) as Int32Array, {
        get(array, key) {
          if (key === 'constructor') return counted
          if (typeof key === 'string' && /^\d+$/.test(key)) reads.count++
          const value: unknown = Reflect.get(array, key)
          return typeof value === 'function' ? value.bind(array) : value
        },
        set: (array, key, value) => Reflect.set(array, key, value),
      }),
  })
  globalThis.Int32Array = counted
  try {
    return { made: make(), reads }
  } finally {
    globalThis.Int32Array = kept
  }
}

/** A pass of `delta` that keeps `cut` and the bundles it is installed after, as a moved frame's. */
export function closedPass(delta: ReturnType<typeof createHostRankDelta>, cut: readonly Ranked[]) {
  delta.begin()
  delta.markClosed(cut)
  return delta.finish()
}
