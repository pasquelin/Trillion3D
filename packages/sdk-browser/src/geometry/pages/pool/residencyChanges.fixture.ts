import type { GpuPageCache } from './pages.ts'

/** The residency changes `cache` logged since it was last drained, each `[key, slot]`. */
export const drained = (cache: GpuPageCache) => {
  const keys: string[] = [],
    slots: number[] = []
  cache.drainResidencyChanges(keys, slots)
  return keys.map((key, i) => [key, slots[i]])
}
