// The fresh reads of a world's geometry table — each mesh's triangles read, packed and copied for
// their digest on the main thread (`cuts.ts`, `resourceFor`) — take turns of the main thread's
// slice for work served from memory (`served.turn`, `createServedTurns`, `MAIN_THREAD_FRAME_MS`): a
// burst of hundreds of contents spreads over the tasks the budget allows, where it was read in one
// resolve pass, one main-thread task for all of them (#1606). On a clock the reads move themselves:
// the CPU's, mocked. A file of its own: the served clock is the thread's, and this one stands still
// between the reads.
import test from 'node:test'
import assert from 'node:assert/strict'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { MAIN_THREAD_FRAME_MS } from '../engine/common.ts'
import { served } from '../../geometry/streaming/served.ts'
import { createWorldCuts } from './cuts.ts'
import '../../wasm/sdkWasm.fixture.ts'

/** Ms each content read takes on the mocked clock: past a slice, so a slice admits one. */
const READ_MS = MAIN_THREAD_FRAME_MS + 1

/** Microtasks only, none of the event loop's tasks: what a burst read in one task reaches. */
const microtasks = async (count = 200) => {
  for (let turn = 0; turn < count; turn++) await Promise.resolve()
}

// Mutants: the reads out of the served turns — all three in the task that asked them —, or each
// awaiting its own turn at once, none chained behind the read before — all three admitted by the
// slice open as they ask, before any of them spent it.
test('a burst of fresh contents is read a slice of the main thread at a time', async (t) => {
  let now = performance.now()
  t.mock.method(performance, 'now', () => now)
  const digest = crypto.subtle.digest.bind(crypto.subtle)
  let reads = 0
  // A content's digest is of its packed buffer; a page's, of a view on its cut's (`runtimeCut.ts`).
  t.mock.method(crypto.subtle, 'digest', (algorithm: AlgorithmIdentifier, bytes: BufferSource) => {
    if (!ArrayBuffer.isView(bytes)) {
      reads++
      now += READ_MS
    }
    return digest(algorithm, bytes)
  })
  // Inside a slice of the served clock opened on this clock, or one it has not spent yet: a slice's
  // first piece always passes, so the second read waits for one that started on it.
  const urls: string[] = []
  const held = served.page(new Uint8Array(4), '', urls).url
  for (let read = 0; read < 2; read++) await served.read(held)
  served.release(urls)
  const cuts = createWorldCuts()
  const paint = material.meshStandard()
  const meshes = [1, 2, 3].map((size) => object.mesh(geometry.box(size, size, size), paint))
  const burst = Promise.all(meshes.map((mesh) => cuts.of(mesh)))
  await microtasks()
  assert.equal(reads, 1, 'the first read in the slice that asked it, the next not begun')
  const worn = await burst
  assert.equal(reads, 3, 'each read at its turn')
  assert.ok(worn.every((cut) => cut !== null))
  cuts.dispose()
})
