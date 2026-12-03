import assert from 'node:assert/strict'
import test from 'node:test'
import { selfShadowLowWindow } from './selfShadowWindow.ts'

test('the low window is the rect at half the resolution with a margin, held to the grid', () => {
  const into: [number, number, number, number] = [0, 0, 0, 0]
  assert.equal(selfShadowLowWindow([100, 40, 201, 80], 320, 180, into), into)
  assert.deepEqual(into, [48, 18, 103, 42])
})

test('a rect at the rim of the image keeps the window inside the grid', () => {
  const into: [number, number, number, number] = [0, 0, 0, 0]
  assert.deepEqual(selfShadowLowWindow([0, 0, 640, 360], 320, 180, into), [0, 0, 320, 180])
})
