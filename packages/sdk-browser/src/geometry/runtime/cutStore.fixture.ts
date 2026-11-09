import { mock } from 'node:test'
import { cutStores, type CutStore, type KeptCut } from './cutStore.ts'

/** A store in this thread's memory — Node has no IndexedDB —, every entry it takes or gives a copy;
 *  `gets` counts the reads that found one. */
export function memoryCutStore(): CutStore & { readonly size: number; readonly gets: number } {
  const kept = new Map<string, KeptCut>()
  let gets = 0
  return {
    async get(key) {
      const entry = kept.get(key)
      if (entry) gets++
      return entry && structuredClone(entry)
    },
    put: async (key, entry) => void kept.set(key, structuredClone(entry)),
    get size() {
      return kept.size
    },
    get gets() {
      return gets
    },
  }
}

/** Runs `body` with `store` as this thread's (`cutStores.thread`), and the thread's own after. */
export async function withCutStore<T>(store: CutStore | null, body: () => Promise<T>) {
  const thread = mock.method(cutStores, 'thread', () => store)
  try {
    return await body()
  } finally {
    thread.mock.restore()
  }
}
