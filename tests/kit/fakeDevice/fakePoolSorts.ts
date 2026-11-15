import type { BoundBuffer } from './fakeBuffers.ts'
import { fakeTileSort } from './fakeTileEvict.ts'
import { TILE_SORT_WGSL } from '../../../packages/sdk-browser/src/materials/virtual/evictSortWgsl.ts'
import { depthSortWgsl } from '../../../packages/sdk-browser/src/modules/particles/gpu/depthSortWgsl.ts'
import { fakeParticleSort } from './fakeParticleSort.ts'

type PoolSortReplay = (entries: readonly BoundBuffer[], offsets?: readonly number[]) => void

/** The pool sorts the double replays, by the program their pipeline runs: the tile pools'
 *  (`materials/virtual/evictSort.ts`) and the sorted particle pools' of each key
 *  (`modules/particles/gpu/poolSort.ts`). */
const POOL_SORT_REPLAYS = new Map<string, PoolSortReplay>([
  [TILE_SORT_WGSL, fakeTileSort],
  ...(['viewDepth', 'viewDistance', 'birth'] as const).map((key): [string, PoolSortReplay] => {
    const code = depthSortWgsl(key)
    return [code, (entries, offsets) => fakeParticleSort(code, entries, offsets)]
  }),
])

/** The replay of the pool sort a module of `code` runs: the tile pools' (their program whole). */
export const poolSortReplayOf = (code: string) => POOL_SORT_REPLAYS.get(code)
