import assert from 'node:assert/strict'
import test from 'node:test'
import { copyVector3, copyVector4 } from './vector.ts'

test('copyVector3 and copyVector4: the values land at their offsets, read from theirs, and the buffer given comes back', () => {
  const out = new Float32Array(8)
  assert.equal(copyVector3(out, [9, 1, 2, 3], 2, 1), out)
  assert.deepEqual([...out], [0, 0, 1, 2, 3, 0, 0, 0])
  assert.equal(copyVector4(out, [4, 5, 6, 7], 4), out)
  assert.deepEqual([...out], [0, 0, 1, 2, 4, 5, 6, 7])
  assert.deepEqual(copyVector3([0, 0, 0], [1, 2, 3]), [1, 2, 3])
})

test('copyVector4 within one buffer at overlapping offsets yields the ascending copy', () => {
  const words = [1, 2, 3, 4, 5]
  copyVector4(words, words, 0, 1)
  assert.deepEqual(words, [2, 3, 4, 5, 5])
})
