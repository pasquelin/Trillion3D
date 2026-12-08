import assert from 'node:assert/strict'
import test from 'node:test'
import { copyVector3 } from './vector.ts'

test('copyVector3: the values land at their offsets, read from theirs, and the buffer given comes back', () => {
  const out = new Float32Array(6)
  assert.equal(copyVector3(out, [9, 1, 2, 3], 2, 1), out)
  assert.deepEqual([...out], [0, 0, 1, 2, 3, 0])
  assert.deepEqual(copyVector3([0, 0, 0], [1, 2, 3]), [1, 2, 3])
})

test('copyVector3 within one buffer at overlapping offsets yields the ascending copy', () => {
  const words = [1, 2, 3, 4]
  copyVector3(words, words, 0, 1)
  assert.deepEqual(words, [2, 3, 4, 4])
})
