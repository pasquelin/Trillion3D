// A call that allocates reads what it allocates, however many scavenges its run met: the heap's
// growth alone reads only what the last scavenge left, a run of garbage reading near nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bytesPerCall } from './bytesPerCall.ts'

/** Words each call allocates, its array dropped at once: garbage a scavenge frees. */
const WORDS = 250

test('a call whose garbage the scavenges free reads the bytes it allocated', () => {
  let held: number[] = []
  // 100 000 calls of at least a kilobyte each fill the young space many times over.
  const bytes = bytesPerCall(() => (held = new Array<number>(WORDS).fill(held.length)), 100_000, 10)
  assert.ok(bytes >= WORDS * 4, `${bytes} bytes a call`)
})
