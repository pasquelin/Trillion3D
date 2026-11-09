import { mock } from 'node:test'
import type { PageCutPayload } from '../../../../sdk-core/src/page/taskContracts.ts'
import { cutStores, type CutStore } from './cutStore.ts'

/** A store in this thread's memory — Node has no IndexedDB —, every cut it takes or gives a copy;
 *  `gets` counts the reads that found one. */
export function memoryCutStore(): CutStore & { readonly size: number; readonly gets: number } {
  const kept = new Map<string, PageCutPayload>()
  let gets = 0
  return {
    async get(key) {
      const cut = kept.get(key)
      if (cut) gets++
      return cut && structuredClone(cut)
    },
    put: async (key, cut) => void kept.set(key, structuredClone(cut)),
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
