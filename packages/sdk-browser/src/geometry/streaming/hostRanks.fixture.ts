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

/** A pass of `delta` that keeps `cut` and the bundles it is installed after, as a moved frame's. */
export function closedPass(delta: ReturnType<typeof createHostRankDelta>, cut: readonly Ranked[]) {
  delta.begin()
  delta.markClosed(cut)
  return delta.finish()
}
