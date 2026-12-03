import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageRec } from '../../selection/types.ts'
import { createCutDelta } from './delta.ts'
import { createHeadUnion } from './headUnion.ts'

const IDS = 300

/** A tiny deterministic generator. */
function randomOf(seed: number) {
  let s = seed >>> 0
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32
}

/** A layout of `IDS` ranks of which every seventh has no record. A new layout hands out new
 *  records and a new `bases` table, as `postPackedBases` does. `named` false is a catalogue that
 *  cannot say when it changed: it is always hashed, and serves as the oracle. */
function layoutOf(named: boolean) {
  let generation = 0,
    bases = new Int32Array(1)
  const calls = { recordOf: 0 }
  const pages = {
    length: IDS,
    recordOf(id: number) {
      calls.recordOf++
      return id >= 0 && id < IDS && id % 7 !== 3
        ? ({ id, generation } as unknown as PageRec)
        : undefined
    },
    get bases() {
      return named ? bases : undefined
    },
  }
  return {
    pages,
    calls,
    regrow() {
      generation++
      bases = new Int32Array(1)
    },
  }
}

/** The deltas under test: the merging one and the hashed oracle, over layouts that stay equal. */
function pair() {
  const merged = layoutOf(true),
    oracle = layoutOf(false)
  const mergedRecords: PageRec[] = [],
    oracleRecords: PageRec[] = []
  return {
    merged,
    oracle,
    mergedRecords,
    oracleRecords,
    mergedDelta: createCutDelta(merged.pages, mergedRecords),
    oracleDelta: createCutDelta(oracle.pages, oracleRecords),
    regrow() {
      merged.regrow()
      oracle.regrow()
    },
  }
}

type Pair = ReturnType<typeof pair>

/** Both deltas take `ids`; everything a reader sees of them must be equal, in order. */
function applyBoth(p: Pair, ids: number[]) {
  p.mergedDelta.apply(ids)
  p.oracleDelta.apply(ids)
  const a = p.mergedDelta,
    b = p.oracleDelta
  assert.equal(a.changed, b.changed)
  assert.deepEqual(a.entered.subarray(0, a.enteredCount), b.entered.subarray(0, b.enteredCount))
  assert.deepEqual(a.exited.subarray(0, a.exitedCount), b.exited.subarray(0, b.exitedCount))
  assert.deepEqual(a.ids.subarray(0, a.count), b.ids.subarray(0, b.count))
  assert.equal(p.mergedRecords.length, p.oracleRecords.length)
  p.mergedRecords.forEach((rec, i) => assert.deepEqual(rec, p.oracleRecords[i]))
  for (let id = -1; id <= IDS; id++) assert.equal(a.has(id), b.has(id), `has(${id})`)
}

/** A sorted list of the ranks `share` of which are drawn, with repeats and ranks out of range. */
function sortedList(random: () => number, share: number) {
  const out: number[] = [-1]
  for (let id = 0; id < IDS; id++) {
    if (random() < share) out.push(id)
    if (random() < 0.05) out.push(id)
  }
  out.push(IDS + 5, IDS + 5)
  return out
}

test('a merged difference equals the hashed one on random sorted lists: repeats, ids without a record', () => {
  const random = randomOf(7),
    p = pair()
  let list = sortedList(random, 0.5)
  for (let frame = 0; frame < 300; frame++) {
    applyBoth(p, list)
    // A drift of a few ids, now and then a whole new list or an empty one.
    const roll = random()
    if (roll < 0.05) list = sortedList(random, random())
    else if (roll < 0.08) list = []
    else {
      list = list.filter(() => random() > 0.03)
      for (let k = 0; k < 4; k++) list.push(Math.floor(random() * IDS))
      list.sort((x, y) => x - y)
    }
  }
})

test('a list that is not sorted as a whole is hashed: a head then what the cut held (a truncated readout)', () => {
  const random = randomOf(11),
    p = pair(),
    union = createHeadUnion()
  applyBoth(p, sortedList(random, 0.6))
  for (let frame = 0; frame < 100; frame++) {
    const head = sortedList(random, 0.15),
      held = p.mergedDelta.ids.subarray(0, p.mergedDelta.count)
    applyBoth(p, [...union(head, head.length, held, held.length)])
    // The next readout is whole again, and sorted: the merge takes back from a held list that
    // itself was not sorted.
    if (frame % 3 === 2) applyBoth(p, sortedList(random, 0.5))
  }
})

test('a layout change rereads the records of the ids that stay', () => {
  const random = randomOf(5),
    p = pair(),
    list = sortedList(random, 0.7)
  applyBoth(p, list)
  p.regrow()
  applyBoth(
    p,
    list
      .slice()
      .concat([IDS - 1])
      .sort((x, y) => x - y),
  )
  const records = p.mergedRecords as unknown as { generation: number }[]
  assert.ok(records.length > 0)
  assert.ok(records.every((rec) => rec.generation === 1))
  applyBoth(p, sortedList(random, 0.7))
})

test('a merge asks the catalogue for the ids that entered, not for the whole cut', () => {
  const random = randomOf(3),
    p = pair(),
    list = sortedList(random, 0.9)
  applyBoth(p, list)
  const has = new Set(list)
  // The first rank with a record that the list does not name, and two it names, left.
  let incoming = 0
  while (has.has(incoming) || incoming % 7 === 3) incoming++
  const moved = list.filter((id) => id !== 20 && id !== 40)
  moved.push(incoming)
  moved.sort((x, y) => x - y)
  const heldIds = new Set(p.mergedDelta.ids.subarray(0, p.mergedDelta.count))
  p.merged.calls.recordOf = 0
  p.mergedDelta.apply(moved)
  assert.deepEqual([...p.mergedDelta.entered.subarray(0, p.mergedDelta.enteredCount)], [incoming])
  // Only an id the held list lacks is asked: the entered one, and the ids with no record, which
  // never enter.
  const unheld = moved.filter((id) => !heldIds.has(id)).length
  assert.ok(p.merged.calls.recordOf <= unheld, `asked ${p.merged.calls.recordOf} of ${unheld}`)
  assert.ok(unheld < moved.length / 4)
})
