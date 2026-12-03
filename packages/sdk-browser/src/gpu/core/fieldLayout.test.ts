// The one writer of a frame's four-word row (`putVec4`): its words from its offset, the words around
// it left, the unset ones zero.
import test from 'node:test'
import assert from 'node:assert/strict'
import { putVec4 } from './fieldLayout.ts'

test('a four-word row is written from its offset, the words around it left', () => {
  const floats = new Float32Array(6).fill(9)
  putVec4(floats, 1, 1, 2, 3, 4)
  assert.deepEqual([...floats], [9, 1, 2, 3, 4, 9])
  const words = new Uint32Array(4).fill(7)
  putVec4(words, 0, 5)
  assert.deepEqual([...words], [5, 0, 0, 0], 'the words left out written zero')
})
