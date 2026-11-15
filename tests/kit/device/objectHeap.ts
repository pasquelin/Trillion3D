// The memory a leak grows, apart from the code the JIT compiles: the leak proofs read the bytes the
// heap's spaces use, the spaces of compiled code and of its trusted records (bytecode, code
// metadata) left out — a function compiled or tiered up a cycle later grows the heap with no
// object kept —, and the bytes behind the array buffers, which live outside the heap (a page's
// `Uint8Array` reads some hundred bytes there): what the program keeps is both (`kept`). The whole
// heap is printed beside it; its noise, the bound a run may grow it by, its growth by the cycle, the
// JIT held still while it is read, and its snapshots where a folder takes them.
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { getHeapSpaceStatistics, setFlagsFromString, writeHeapSnapshot } from 'node:v8'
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

/** The JIT held still, set before the proof's page loads: a function's feedback made at its first
 *  call — not once it ran long enough, which a function run once a cycle reaches a cycle or ten
 *  later, each growing the heap by its feedback —, no tier compiling code mid-run — the baseline
 *  one neither, which compiles a function run a few times a session once enough sessions ran it,
 *  17,000 code records more over ten hides of the soak, some in the heap it reads —, no bytecode
 *  flushed and compiled again. The heap a proof reads is then what the program keeps; the code runs
 *  in the interpreter. */
const STILL_JIT = [
  '--no-lazy-feedback-allocation',
  '--no-sparkplug',
  '--no-turbofan',
  '--no-maglev',
  '--no-flush-bytecode',
]
export function holdJitStill() {
  for (const flag of STILL_JIT) setFlagsFromString(flag)
}

/** The bytes the heap uses, compiled code left out (`objects`), and in all (`heap`); the bytes
 *  behind the array buffers (`buffers`); what the program keeps, the objects and the buffers
 *  (`kept`). */
export function heapBytes() {
  let heap = 0,
    objects = 0
  for (const { space_name: name, space_used_size: used } of getHeapSpaceStatistics()) {
    heap += used
    if (!CODE_SPACES.has(name)) objects += used
  }
  const buffers = process.memoryUsage().arrayBuffers
  return { heap, objects, buffers, kept: objects + buffers }
}

/** `heapBytes` once the collector ran, four turns of the event loop apart. */
export async function collectedHeapBytes() {
  await collectUntil(() => false, 4, 30)
  return heapBytes()
}

/** The collected heap's reads back to back, the first included: their spread is its noise. */
const NOISE_READS = 5

/** The noise of what the program keeps: the spread of `NOISE_READS` reads back to back, collected,
 *  the first `first` — what the collector moves with no object kept. */
export async function heapNoise(first: number) {
  const heaps = [first]
  while (heaps.length < NOISE_READS) heaps.push((await collectedHeapBytes()).kept)
  return maxOf(heaps) - minOf(heaps)
}

/** The parts of a run's cycles whose floors the growth by the cycle steps through (`grownByCycle`). */
const PARTS = 5

/** How much `of` of `reads`, one read after each cycle, grew by the cycle — what the program keeps
 *  by default: the least read in each of `PARTS` parts of the cycles, its floor, and the rise from
 *  the first floor to the last less its largest step. A leak raises the floor part after part from
 *  the part it starts in, each step by its growth over a part: one begun before the last part is
 *  read, by its growth over every step it raised but one — a leak run from the first cycle, three
 *  fifths of its growth over the run. What grows once to a steady size, in whichever cycle — a
 *  table's room doubled under resources made and destroyed at a steady count, a cache filled
 *  late —, raises one step alone, the largest; what comes and goes within a part — a ring's turn,
 *  what a compaction gives back — is left out by the least, and a part a compaction's tooth spans
 *  whole raises its floor a step that the next falls back by. Three reads at least, a floor each. */
export function grownByCycle<R extends { kept: number }>(
  reads: readonly R[],
  of: (read: R) => number = (read) => read.kept,
) {
  if (reads.length < 3) throw new Error(`a growth by the cycle read on ${reads.length} reads`)
  const parts = Math.min(PARTS, reads.length)
  const floors = Array.from({ length: parts }, (_, k) =>
    minOf(
      reads
        .slice(Math.floor((k * reads.length) / parts), Math.floor(((k + 1) * reads.length) / parts))
        .map(of),
    ),
  )
  const steps = floors.slice(1).map((floor, k) => floor - floors[k])
  return floors[parts - 1] - floors[0] - maxOf(steps)
}

/** How many times its noise what the program keeps may grow by: a move of that size is the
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
