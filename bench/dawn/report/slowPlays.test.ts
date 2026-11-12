import assert from 'node:assert/strict'
import { test } from 'node:test'
import { slowSegments, worstPlay, type SlowCandidate } from './slowPlays.ts'

const play = (...medians: number[]): SlowCandidate => ({
  segments: medians.map((median, k) => ({
    name: `s${k}`,
    measured: true,
    gauge: { median: 3, max: 5, n: 20 },
    numbers: { gpuMs: { median } },
  })),
})

test('a segment more than 1.5 times the others’ median is slow, with its gauge', () => {
  const slow = slowSegments([play(14.2, 10), play(14.4, 10.1), play(37.6, 10)])
  assert.equal(slow.length, 1)
  assert.equal(slow[0].play, 2)
  assert.equal(slow[0].segment, 's0')
  // The others' median is the lower of their two, the one convention of a median (`quantileOf`).
  assert.equal(slow[0].othersMs, 14.2)
  assert.ok(Math.abs(slow[0].ratio - 37.6 / 14.2) < 1e-9)
  assert.equal(slow[0].gauge?.max, 5)
  assert.equal(worstPlay(slow), 2)
})

test('plays that agree, a segment unmeasured or a single play flag nothing', () => {
  assert.deepEqual(slowSegments([play(14.2), play(14.9), play(14.4)]), [])
  assert.deepEqual(slowSegments([play(40)]), [])
  const unmeasured = play(40)
  unmeasured.segments[0].measured = false
  assert.deepEqual(slowSegments([unmeasured, play(10)]), [])
  assert.equal(worstPlay([]), null)
})

test('of two plays the slower one is flagged, not the faster', () => {
  assert.deepEqual(
    slowSegments([play(14), play(30)]).map((one) => one.play),
    [1],
  )
})

test('the play to play again is the one with the most slow segments', () => {
  const plays = [play(10, 10, 10), play(10, 30, 10), play(30, 10, 30), play(10, 10, 10)]
  const slow = slowSegments(plays)
  assert.deepEqual(
    slow.map((one) => [one.play, one.segment]),
    [
      [1, 's1'],
      [2, 's0'],
      [2, 's2'],
    ],
  )
  assert.equal(worstPlay(slow), 2)
})
