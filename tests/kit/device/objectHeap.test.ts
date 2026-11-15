// What grows by the cycle (`grownByCycle`) told from what grows once: a leak raises the floor of
// every third of the cycles, read as its growth from the first third to the last, a growth once
// beside it or not; a table's room doubled once, in whichever cycle, and a compaction's teeth, none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { grownByCycle } from './objectHeap.ts'

const CYCLES = 18
/** A table of 1024 entries' room doubled: what the device ledger's live map grows by once, its
 *  resources made and destroyed at a steady count. */
const DOUBLED = 28_672

const reads = (kept: (at: number) => number) =>
  Array.from({ length: CYCLES }, (_, at) => ({ kept: kept(at) }))

test('a leak is read as its growth from the first third to the last', () => {
  assert.equal(grownByCycle(reads((at) => 100 * at)), 1200)
})

test('a table grown once to a steady room, in whichever cycle, grew by no cycle', () => {
  for (let step = 1; step < CYCLES; step++)
    assert.ok(grownByCycle(reads((at) => (at < step ? 0 : 2 * DOUBLED))) <= 0, `at cycle ${step}`)
})

test("a compaction's teeth, one in every third, grew by no cycle", () => {
  assert.equal(grownByCycle(reads((at) => 7_500 * (at % 4))), 0)
})

test('a leak under the teeth and a growth once is read still', () => {
  const kept = (at: number) => 7_500 * (at % 4) + 1_000 * at + (at < 9 ? 0 : DOUBLED)
  assert.ok(grownByCycle(reads(kept)) >= 12_000)
})

test('what grows by the cycle is read on three reads at least', () => {
  assert.throws(() => grownByCycle([{ kept: 0 }, { kept: 1 }]))
})
