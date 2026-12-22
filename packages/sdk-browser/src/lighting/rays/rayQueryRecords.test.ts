// The records of the rays on the device (`createRayQuery`): written whole for a table built anew, then
// those that move alone; more of them — the cut's slots grown — keep on the device what it holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createRayQuery } from './rayQuery.ts'
import { rig } from './rayQueue.fixture.ts'
import { RAY_RECORD } from './rayRecord.ts'
import type { RayRecords } from './rayRecords.ts'
import { raySourcesOf } from './raySources.ts'
import { createRecordWords, RECORD_WORDS } from './recordWords.ts'

/** Record `n`'s words. */
const wordsOf = (n: number) => Array.from({ length: RECORD_WORDS }, (_, k) => n * 10 + k + 1)

test('records grown keep on the device those it holds, the new ones empty until written', () => {
  const { gpu, rt } = rig(),
    words = createRecordWords(),
    query = createRayQuery(gpu.device)
  let dirty: number[] = [],
    rebuilt = true
  const records = {
    ...{ words, deepestUnits: 0, sync: () => rebuilt, takeDirty: () => Int32Array.from(dirty) },
  } as unknown as RayRecords
  /** A batch of one ray, of ones, after `changed` were written; the words sent for the records. */
  const batch = (changed: number[]) => {
    dirty = changed
    for (const n of changed) words.put(n, wordsOf(n))
    const sent = gpu.writes.length,
      encoder = gpu.device.createCommandEncoder(),
      rays = new Uint32Array(RAY_RECORD.words).fill(1),
      sources = raySourcesOf(rt, records)!
    const { buffer } = query.encode(encoder, sources, { rays: 1, words: rays, filterWord: 0 })
    gpu.device.queue.submit([encoder.finish()])
    rebuilt = false
    const { data } = buffer as unknown as { data: Uint8Array }
    const held = new Uint32Array(data.buffer, data.byteOffset, data.length / 4)
    return {
      buffer,
      /** Record `n` as the device holds it. */
      at: (n: number) => [...held.subarray(n * RECORD_WORDS, (n + 1) * RECORD_WORDS)],
      sent: gpu.writes
        .slice(sent)
        .filter((write) => write.buffer === buffer && write.offset < words.count * RECORD_WORDS * 4)
        .reduce((sum, { data }) => sum + data.byteLength / (4 * RECORD_WORDS), 0),
    }
  }
  const NONE = wordsOf(0).fill(0)
  words.make(20_000)
  assert.equal(batch([0, 16_383, 16_384, 19_999]).sent, 20_000, 'whole, in both its pieces')
  // Into a buffer made anew.
  words.hold(70_000)
  let next = batch([16_383, 16_384, 69_999])
  assert.ok(next.sent <= 60, `${next.sent} records sent`)
  for (const n of [0, 16_383, 16_384, 19_999, 69_999]) assert.deepEqual(next.at(n), wordsOf(n))
  assert.deepEqual([next.at(1), next.at(20_000)], [NONE, NONE])
  // In the room of the one it lies in, where the last batch's rays lay.
  words.hold(70_100)
  const { buffer } = batch([])
  words.hold(70_200)
  next = batch([])
  assert.equal(next.buffer, buffer)
  assert.equal(next.sent, 0)
  assert.deepEqual(next.at(69_999), wordsOf(69_999))
  for (const n of [70_000, 70_100, 70_199]) assert.deepEqual(next.at(n), NONE)
  query.dispose()
})
