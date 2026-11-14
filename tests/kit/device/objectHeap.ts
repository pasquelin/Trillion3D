// The heap a leak grows, apart from the code the JIT compiles: the leak proofs read the bytes the
// heap's spaces use, the spaces of compiled code and of its trusted records (bytecode, code
// metadata) left out — a function compiled or tiered up a cycle later grows the heap with no
// object kept —, and print the whole heap beside it.
import { getHeapSpaceStatistics } from 'node:v8'
import { collectUntil } from '../../../packages/sdk-core/src/runtime/collect.fixture.ts'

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
