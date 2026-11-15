// The heap a leak grows, apart from the code the JIT compiles: the leak proofs read the bytes the
// heap's spaces use, the spaces of compiled code and of its trusted records (bytecode, code
// metadata) left out — a function compiled or tiered up a cycle later grows the heap with no
// object kept —, and print the whole heap beside it; its noise, the bound a run may grow it by, and
// its snapshots where a folder takes them.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { getHeapSpaceStatistics, writeHeapSnapshot } from 'node:v8'
import { collectUntil } from '../../../packages/sdk-core/src/runtime/collect.fixture.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'

/** The spaces of compiled code and of its trusted records, left out of the object heap. */
const CODE_SPACES = new Set([
  'code_space',
  'code_large_object_space',
  'trusted_space',
  'trusted_large_object_space',
  'shared_trusted_space',
  'shared_trusted_large_object_space',
])

/** The bytes the heap uses, compiled code left out (`objects`), and in all (`heap`). */
export function heapBytes() {
  let heap = 0,
    objects = 0
  for (const { space_name: name, space_used_size: used } of getHeapSpaceStatistics()) {
    heap += used
    if (!CODE_SPACES.has(name)) objects += used
  }
  return { heap, objects }
}

/** `heapBytes` once the collector ran, four turns of the event loop apart. */
export async function collectedHeapBytes() {
  await collectUntil(() => false, 4, 30)
  return heapBytes()
}

/** The collected heap's reads back to back, the first included: their spread is its noise. */
const NOISE_READS = 5

/** The noise of the heap's objects: the spread of `NOISE_READS` reads back to back, collected, the
 *  first `first` — what the collector moves with no object kept. */
export async function heapNoise(first: number) {
  const heaps = [first]
  while (heaps.length < NOISE_READS) heaps.push((await collectedHeapBytes()).objects)
  return maxOf(heaps) - minOf(heaps)
}

/** How many times its noise the heap's objects may grow by: a move of that size is the
 *  collector's, not the code's. */
const NOISE_TIMES = 4

/** The heap's objects a run may grow by, its `noise` read (`heapNoise`): `NOISE_TIMES` it, and no
 *  less than `floor`, for reads that did not move. */
export const heapBound = (noise: number, floor: number) => Math.max(NOISE_TIMES * noise, floor)

/** A heap snapshot, `<name>.heapsnapshot`, written into `folder` where it names one, its file said
 *  by `proof`. */
export function writeSnapshot(folder: string | null, name: string, proof: string) {
  if (!folder) return
  mkdirSync(folder, { recursive: true })
  const file = writeHeapSnapshot(join(folder, `${name}.heapsnapshot`))
  console.log(`${proof}: heap snapshot ${file}`)
}
