import test from 'node:test'
import assert from 'node:assert/strict'
import { pairsInOrder } from './listInOrder.ts'

test('two lists of the same pairs in other orders are one list, the words around them left', () => {
  const pairs = [
    [7, 1],
    [3, 0xffffffff],
    [3, 2],
    [0x80000000, 2],
    [7, 1],
  ]
  const listed = (order: number[][], from: number) => {
    const words = new Uint32Array(from + 2 * pairs.length + 2).fill(9)
    words.set(order.flat(), from)
    pairsInOrder(words, from, pairs.length)
    return words
  }
  for (const from of [1, 2]) {
    const words = listed(pairs, from)
    assert.deepEqual(listed([...pairs].reverse(), from), words)
    assert.deepEqual([...words.slice(0, from), ...words.slice(-2)], Array(from + 2).fill(9))
    const kept = pairs.map((_, k) => [words[from + 2 * k], words[from + 2 * k + 1]].join())
    assert.deepEqual(kept.sort(), pairs.map((pair) => pair.join()).sort(), 'every pair kept')
  }
})
