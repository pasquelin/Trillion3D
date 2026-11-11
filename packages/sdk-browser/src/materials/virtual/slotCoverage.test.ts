// A feedback's coverage sums as the map it replaces and makes nothing: measured as the optimiser
// compiles it, escape analysis off, on a process of its own (imported first).
import { grown, SAMPLES } from '../../frame/scale/scaleControlAlloc.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { mulberry32 } from '../../../../math/src/sequence/random.ts'
import { createSlotCoverage } from './slotCoverage.ts'

/** The former coverage, the reference: a map emptied each feedback, a slot's pixels summed. */
function coverageBefore(covered: Map<number, number>, slots: Int32Array, weights: Uint32Array) {
  covered.clear()
  for (let i = 0; i < slots.length; i++)
    covered.set(slots[i], (covered.get(slots[i]) ?? 0) + weights[i])
}

/** A feedback of `hits` hits over `range` slots, a hit's weight up to 4000 pixels, 0 at times. */
function feedbackOf(random: () => number, hits: number, range: number) {
  return {
    slots: Int32Array.from({ length: hits }, () => Math.floor(random() * random() * range)),
    weights: Uint32Array.from({ length: hits }, () =>
      random() < 0.1 ? 0 : Math.floor(random() * 4000),
    ),
  }
}

test('a feedback after another names the slots the map named, in its order, each with its sum', () => {
  const random = mulberry32(1570),
    coverage = createSlotCoverage(),
    before = new Map<number, number>()
  // Feedbacks of no hit, of slots past the arrays' room, of fewer slots than the last.
  for (const [hits, range] of [
    [0, 1],
    [40, 8],
    [500, 300],
    [3, 2],
    [2000, 5000],
    [0, 1],
    [60, 40],
  ]) {
    const { slots, weights } = feedbackOf(random, hits, range)
    coverageBefore(before, slots, weights)
    coverage.begin()
    for (let i = 0; i < hits; i++) coverage.add(slots[i], weights[i])
    const { list, count } = coverage.named
    const now = [...list.subarray(0, count)].map((s) => [s, coverage.pixels[s]])
    assert.deepEqual(now, [...before], `${hits} hits over ${range} slots`)
  }
})

test('ten thousand feedbacks of a view create no object', () => {
  const { slots, weights } = feedbackOf(mulberry32(5), 300, 200),
    coverage = createSlotCoverage()
  const read = () => {
    coverage.begin()
    for (let i = 0; i < slots.length; i++) coverage.add(slots[i], weights[i])
  }
  read()
  const bytes = grown(read, [coverage.begin, coverage.add])
  assert.ok(coverage.named.count > 0)
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} feedbacks`)
})
