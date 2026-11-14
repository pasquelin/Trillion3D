import assert from 'node:assert/strict'
import { test } from 'node:test'
import { judgeLower, TOLERANCES, verdictText } from './verdict.ts'

test('lower is better; equal within the larger of the share and the amount', () => {
  const frame = TOLERANCES.frameMs
  assert.equal(judgeLower(10, 10.4, frame).verdict, 'equal', '0.4 ms: within 5 % of 10.4')
  assert.equal(judgeLower(9.8, 10.4, frame).verdict, 'better')
  assert.equal(judgeLower(11, 10.4, frame).verdict, 'worse')
  assert.equal(judgeLower(1.2, 1, frame).verdict, 'equal', '0.2 ms: within 0.3 ms although 20 %')
  assert.deepEqual(judgeLower(20, 10, frame), {
    ours: 20,
    reference: 10,
    ratio: 2,
    verdict: 'worse',
  })
  assert.equal(judgeLower(3, 0, TOLERANCES.frames).ratio, null, 'no ratio to a zero')
  assert.equal(judgeLower(3, 0, TOLERANCES.frames).verdict, 'worse')
})

test('a measure one side lacks has no verdict', () => {
  assert.deepEqual(judgeLower(null, 1, TOLERANCES.share), {
    ours: null,
    reference: 1,
    ratio: null,
    verdict: null,
  })
  assert.equal(judgeLower(1, undefined, TOLERANCES.share).verdict, null)
  assert.equal(judgeLower(Number.NaN, 1, TOLERANCES.share).verdict, null)
})

test('a verdict in words names the ratio unless equal', () => {
  assert.equal(
    verdictText(judgeLower(0.042, 0.02, TOLERANCES.share)),
    'worse (2.10×: 0.042 against 0.020)',
  )
  assert.equal(verdictText(judgeLower(5, 5, TOLERANCES.frames), 0), 'equal (5 against 5)')
  assert.equal(verdictText(judgeLower(null, 5, TOLERANCES.frames)), 'n/a')
})
