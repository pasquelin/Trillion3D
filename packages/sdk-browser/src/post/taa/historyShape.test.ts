// The history's size: the level's percent of the display — twice it, or its own size, the one
// enlargement the resolve reads —, its own size where twice it would hold more than the 200 %
// history of a 2560 × 1440 display: a Retina screen draws its history at its own size.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { historyFactor } from './historyShape.ts'

const SIDE = 16384

test('a common display keeps the supersampled history its level asks', () => {
  assert.equal(historyFactor(200, 1920, 1080, SIDE), 2)
  assert.equal(historyFactor(200, 2560, 1440, SIDE), 2)
  assert.equal(historyFactor(100, 1920, 1080, SIDE), 1)
})

test('a display past 2560 × 1440 pixels draws its history at its own size, never between', () => {
  assert.equal(historyFactor(200, 3531, 2338, SIDE), 1, 'a Retina canvas: no 33 MP history frames')
  assert.equal(historyFactor(200, 2940, 1912, SIDE), 1)
  assert.equal(historyFactor(200, 3840, 2160, SIDE), 1)
})

test("a history past the device's widest side is the display's size", () => {
  assert.equal(historyFactor(200, 1920, 1080, 2048), 1)
})
