import test from 'node:test'
import assert from 'node:assert/strict'
import { fieldStart, recordExtent, type RecordLayout } from './recordLayout.ts'

const layout = (fields: Record<string, number>, rowShift = 2): RecordLayout => ({
  label: 'test',
  format: 'rgba32uint',
  fields,
  rowShift,
  layerShift: 4,
})

test('a field starts after those before it, each its texels of a row’s records', () => {
  const fields = layout({ world: 4, box: 2, flags: 1 })
  assert.equal(fieldStart(fields, 'world'), 0)
  assert.equal(fieldStart(fields, 'box'), 16)
  assert.equal(fieldStart(fields, 'flags'), 24)
  assert.equal(fieldStart(fields), 28, 'past the last field: the row’s texels')
  assert.equal(fieldStart(fields, 'none'), 28)
})

test('the fields lie in the order the object holds them: a name that reads as a number first', () => {
  const fields = layout({ b: 1, 2: 3, a: 2, 1: 5 }, 0)
  assert.equal(fieldStart(fields, '1'), 0)
  assert.equal(fieldStart(fields, '2'), 5)
  assert.equal(fieldStart(fields, 'b'), 8)
  assert.equal(fieldStart(fields, 'a'), 9)
  assert.deepEqual(recordExtent(fields, 3), [11, 3, 1])
})
