import { shaderRun } from '../../../packages/sdk-browser/src/materials/texture/shaderRun.fixture.ts'
import { boundWords, type BoundBuffer } from './fakeBuffers.ts'
import { sortPool } from '../../../packages/sdk-browser/src/gpu/sort/sort.fixture.ts'
import {
  SORT_STEP,
  SORTED_HEAD,
} from '../../../packages/sdk-browser/src/modules/particles/gpu/depthSortWgsl.ts'
import { PARTICLE_FLOATS } from '../../../packages/sdk-core/src/modules/particles/particles.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'
import {
  ARENA_HEAD_BYTES,
  WINDOW_BYTES,
} from '../../../packages/sdk-browser/src/modules/particles/gpu/stateWgsl.ts'

/** Words of an arena's state before its particles (`ARENA_HEAD_BYTES`): its members' windows,
 *  `WINDOW_BYTES` each. */
const HEAD_WORDS = ARENA_HEAD_BYTES / 4,
  WINDOW_WORDS = WINDOW_BYTES / 4

/**
 * A sorted pool's list (`depthSortWgsl.ts`), replayed on the sort's last dispatch (`poolScatter`) by
 * the program `code` its pipeline runs, over the words its kernels read — the pool's window its
 * member's head of its arena's state, its slots from its first —: the live window's key range
 * folded as `sortRange` folds it, each slot ranked by the program's own `poolSlotRank`, the highest
 * first (`sortPool`), the list's head as its own `poolPlaced` leaves it, then each place's slot as
 * its own `poolEmit` writes it — a ribbon's birth order as a sort's.
 */
export function fakeParticleSort(
  code: string,
  entries: readonly BoundBuffer[],
  offsets: readonly number[] = [0],
) {
  const state = boundWords(entries, 0),
    list = boundWords(entries, 2),
    floats = new Float32Array(state.buffer, state.byteOffset, state.length),
    uni = boundWords(entries, 3).subarray(offsets[0] / 4),
    unit = new Float32Array(uni.buffer, uni.byteOffset, SORT_STEP.words)
  const member = uni[SORT_STEP.at.member],
    head = member * WINDOW_WORDS
  const [first, instances] = [state[head + 4], state[head + 1]]
  const particles = Array.from(
    { length: (state.length - HEAD_WORDS) / PARTICLE_FLOATS },
    (_, i) => {
      const at = HEAD_WORDS + i * PARTICLE_FLOATS
      const take = (from: number) => Array.from(floats.subarray(at + from, at + from + 4))
      return { position: take(0), velocity: take(4), shape: take(8), color: take(12) }
    },
  )
  const sortStep = {
    eye: Array.from(unit.subarray(SORT_STEP.at.eye, SORT_STEP.at.eye + 3)),
    forward: Array.from(unit.subarray(SORT_STEP.at.forward, SORT_STEP.at.forward + 3)),
    capacity: uni[SORT_STEP.at.capacity],
    cursor: uni[SORT_STEP.at.cursor],
    member,
    base: uni[SORT_STEP.at.base],
  }
  const sorted = Array.from(list.subarray(0, SORTED_HEAD))
  const program = shaderRun<{
    sortAlive: (j: number) => boolean
    sortKey: (j: number) => number
    poolSlotRank: (j: number) => number
    poolPlaced: (total: number) => void
    poolEmit: (at: number, j: number) => void
  }>(code, ['sortAlive', 'sortKey', 'poolSlotRank', 'poolPlaced', 'poolEmit'], {
    state: { heads: Object.assign([], { [member]: { first, instances } }), particles },
    sortStep,
    sorted,
  })
  const keys: number[] = []
  for (let j = 0; j < instances; j++) if (program.sortAlive(j)) keys.push(program.sortKey(j))
  // The range in the words `sortRange` folds it into: the bits of a key are ordered as it is.
  const bits = new Uint32Array(
    Float32Array.from(keys.length ? [minOf(keys), maxOf(keys)] : [Infinity, 0]).buffer,
  )
  ;[sorted[4], sorted[5]] = [bits[0], bits[1]]
  const { queue, total } = sortPool(instances, program.poolSlotRank, sortStep.capacity)
  // The draw's arguments as the program's places leave them: a sort's instances, a ribbon's vertices.
  program.poolPlaced(total)
  for (let at = 0; at < queue.length; at++) program.poolEmit(at, queue[at])
  list.set(sorted)
}
