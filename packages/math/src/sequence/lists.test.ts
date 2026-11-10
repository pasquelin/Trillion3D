// The walks that stand for a spread into a call: what the spread gives on a short list, and a list
// of a million items, which the spread itself cannot pass.
import test from 'node:test'
import assert from 'node:assert/strict'
import { appendAll, maxOf, minOf, spliceAll } from './lists.ts'

const MILLION = 1_000_000
const million = () => Array.from({ length: MILLION }, (_, k) => (k * 7919) % MILLION)

/** `f` handed `list` as its arguments, one each, as a spread hands them: the reference. */
const asArguments = <T, R>(f: (...items: T[]) => R, self: unknown, list: readonly T[]) =>
  f.apply(self, list as T[])

test('a list of a million handed as arguments overflows the stack: what the walks are for', () => {
  assert.throws(() => asArguments(Array.prototype.push, [], million()), RangeError)
  assert.throws(() => asArguments(Math.max, null, million()), RangeError)
})

test('appendAll appends a million items in order, from an array, a typed array or an iterator', () => {
  const items = million()
  const target = [-1]
  assert.equal(appendAll(target, items), MILLION + 1, 'the new length, as push answers')
  assert.equal(target[0], -1)
  for (let k = 0; k < MILLION; k++) if (target[k + 1] !== items[k]) assert.fail(`item ${k}`)
  assert.equal(appendAll([0], Float64Array.of(1, 2)), 3)
  const fromSet: number[] = []
  appendAll(fromSet, new Set([3, 1, 2]))
  assert.deepEqual(fromSet, [3, 1, 2])
})

test('spliceAll gives what splice gives: the removed, start and count clamped as it clamps them', () => {
  const cases: [number, number, number[]][] = [
    [0, 0, [9]],
    [1, 2, [7, 8]],
    [-2, 1, []],
    [-9, 1, [5]],
    [3, 9, [6, 6]],
    [9, 1, [4]],
    [2, -1, [3]],
  ]
  for (const [start, removed, items] of cases) {
    const spliced = [1, 2, 3, 4, 5]
    const walked = spliced.slice()
    const gone = asArguments(spliced.splice, spliced, [start, removed, ...items])
    assert.deepEqual(spliceAll(walked, start, removed, items), gone, `removed at ${start}`)
    assert.deepEqual(walked, spliced, `list at ${start}, ${removed}`)
  }
  const items = million()
  const list = [1, 2, 3]
  assert.deepEqual(spliceAll(list, 1, 1, items), [2])
  assert.equal(list.length, MILLION + 2)
  assert.deepEqual(
    [list[0], list[1], list[MILLION], list[MILLION + 1]],
    [1, items[0], items[MILLION - 1], 3],
  )
})

test('maxOf and minOf are Math.max and Math.min of the list, a million items included', () => {
  const lists = [[], [3], [-0, 0], [0, -0], [1, NaN, 2], [-Infinity], [2, 9, -4, 9.5]]
  for (const list of lists) {
    assert.ok(Object.is(maxOf(list), asArguments(Math.max, null, list)), `max of ${list}`)
    assert.ok(Object.is(minOf(list), asArguments(Math.min, null, list)), `min of ${list}`)
  }
  assert.equal(maxOf(new Set([1, 5, 2])), 5)
  assert.equal(minOf(new Set([4, 5, 2]).values()), 2)
  const items = million()
  assert.equal(maxOf(items), MILLION - 1)
  assert.equal(minOf(items), 0)
  assert.equal(maxOf(Float32Array.from(items)), MILLION - 1)
})
