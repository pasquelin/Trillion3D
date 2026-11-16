// A debug view's table kept by value (`heldTable`, `tableMoved`): written again only where a number
// it was written from moved — a read back NaN being the same NaN —, its numbers compared in place.
import test from 'node:test'
import assert from 'node:assert/strict'
import { heldTable, tableMoved } from './heldTable.ts'

test('a table moves only where one of its numbers did', () => {
  const table = heldTable()
  const words = new Float32Array([1, 2, Number.NaN])
  assert.equal(tableMoved(table, words), true, 'the first numbers')
  assert.equal(tableMoved(table, words), false, 'the same, NaN included')
  words[1] = 3
  assert.equal(tableMoved(table, words), true, 'one moved')
  assert.equal(tableMoved(table, words, 2), true, 'fewer numbers')
  const { next } = table
  next.length = 0
  next.push(1, 3)
  assert.equal(tableMoved(table), false, 'its own numbers, the same')
})
