import test from 'node:test'
import assert from 'node:assert/strict'
// A sequence's curve evaluated as Unreal's `FMovieSceneDoubleChannel`: each reference below was
// computed from Unreal 5.8's own formulas — `FCubicBezierInterpolation`,
// `FWeightedCubicInterpolation` with `SolveCubic`, `AutoSetTangents` with `Sequencer.AutoTangentNew`
// 2 —, ported line by line and run apart from this engine. Unreal keeps tangents as 32-bit floats:
// the values agree to 1e-9 here, where its float rounding would move them by 1e-7 at most.
import { createCurve } from './curve.ts'
import type { CurveKey } from './keys.ts'

const close = (actual: number | null, expected: number, at = '') =>
  assert.ok(
    actual !== null && Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
    `${at}: ${actual} ≠ ${expected}`,
  )
const user = (time: number, value: number, keys: Partial<CurveKey> = {}): CurveKey => ({
  time,
  value,
  tangentMode: 'user',
  ...keys,
})

test('a cubic segment is the Bezier of its tangents a third of the way across', () => {
  const curve = createCurve({
    keys: [user(0, 0, { leaveTangent: 2 }), user(2, 10, { arriveTangent: -1 })],
  })
  close(curve.evaluate(0.5), 2.21875, '0.5')
  close(curve.evaluate(1), 5.75, '1')
  close(curve.evaluate(1.5), 8.90625, '1.5')
  close(curve.evaluate(0), 0, 'first key')
  close(curve.evaluate(2), 10, 'last key')
})

test('weighted tangents follow the root of the handles in time, as Unreal solves it', () => {
  const both = createCurve({
    keys: [
      user(0, 0, { leaveTangent: 3, leaveWeight: 1.2, weightMode: 'both' }),
      user(2, 5, { arriveTangent: -2, arriveWeight: 0.8, weightMode: 'both' }),
    ],
  })
  close(both.evaluate(0.25), 0.7987788238888227, 'both 0.25')
  close(both.evaluate(1), 3.17131748938972, 'both 1')
  close(both.evaluate(1.75), 4.951836353773396, 'both 1.75')
  // Handles that cross in time are drawn back along their lines in proportion.
  const crossed = createCurve({
    keys: [
      user(1, 2, { leaveTangent: 0.5, leaveWeight: 3, weightMode: 'leave' }),
      user(2, -1, { arriveTangent: 0.25, arriveWeight: 2.5, weightMode: 'arrive' }),
    ],
  })
  close(crossed.evaluate(1.1), 2.0053500032587626, 'crossed 1.1')
  close(crossed.evaluate(1.5), 0.6741345022677363, 'crossed 1.5')
  close(crossed.evaluate(1.9), -0.9699638584922515, 'crossed 1.9')
  // One weighted handle makes the segment weighted; the other is a third of its line.
  const one = createCurve({
    keys: [
      user(0, 1, { leaveTangent: -4, leaveWeight: 0.5, weightMode: 'leave' }),
      user(3, 2, { arriveTangent: 1 }),
    ],
  })
  close(one.evaluate(0.5), 0.8123845237766245, 'one 0.5')
  close(one.evaluate(1.5), 1.0577088513749955, 'one 1.5')
  close(one.evaluate(2.5), 1.586583475433033, 'one 2.5')
  // A weight on the side the mode does not name is not read.
  const unread = createCurve({
    keys: [
      user(0, 0, { leaveTangent: 2, leaveWeight: 9, weightMode: 'arrive' }),
      user(2, 10, { arriveTangent: -1 }),
    ],
  })
  close(unread.evaluate(1), 5.75, 'unread')
})

test('auto keys lie flat at peaks and take their neighbours slope, held under the sides', () => {
  const peaks = createCurve({
    keys: [0, 1, 4, 2, 2.5].map((value, at) => ({ time: [0, 1, 3, 4, 6][at], value })),
  })
  assert.deepEqual(
    peaks.keys.map((key) => key.arriveTangent),
    [0, 1.3333333333333333, 0, 0, 0],
  )
  close(peaks.evaluate(0.5), 0.33333333333333337, 'peaks 0.5')
  close(peaks.evaluate(2), 2.8333333333333335, 'peaks 2')
  close(peaks.evaluate(3.5), 3, 'peaks 3.5')
  close(peaks.evaluate(5), 2.25, 'peaks 5')
  const clamped = createCurve({
    keys: [0, 3, 3.5, 4].map((value, at) => ({ time: [0, 1, 2, 4][at], value })),
  })
  assert.deepEqual(
    clamped.keys.map((key) => key.leaveTangent),
    [0, 0.75, 0.3333333333333333, 0],
  )
  close(clamped.evaluate(0.5), 1.40625, 'clamped 0.5')
  close(clamped.evaluate(1.5), 3.3020833333333335, 'clamped 1.5')
  close(clamped.evaluate(3), 3.833333333333333, 'clamped 3')
})

test('smart auto keys read their neighbours handles, and send the walk back when they move', () => {
  const curve = createCurve({
    keys: [
      user(0, 0, { leaveTangent: 6 }),
      { time: 1, value: 3, tangentMode: 'smartAuto' },
      { time: 2, value: 3.5, tangentMode: 'smartAuto', arriveTangent: 1, leaveTangent: 1 },
      user(4, 4, { arriveTangent: 2 }),
    ],
  })
  assert.deepEqual(
    curve.keys.map((key) => key.arriveTangent),
    [0, 0.75, 0, 2],
  )
  close(curve.evaluate(0.5), 2.15625, '0.5')
  close(curve.evaluate(1.5), 3.34375, '1.5')
  close(curve.evaluate(3), 3.25, '3')
})

test('a linear key draws a line, or the cubic of its slope before a cubic key; a constant key holds', () => {
  const lines = createCurve({
    keys: [
      { time: 0, value: 0, interpolation: 'linear' },
      { time: 2, value: 4, interpolation: 'linear' },
      { time: 3, value: 1, interpolation: 'constant' },
      { time: 5, value: 7, interpolation: 'linear' },
    ],
  })
  close(lines.evaluate(0.5), 1, 'line')
  close(lines.evaluate(2.5), 2.5, 'line to a constant key')
  close(lines.evaluate(4.999), 1, 'held')
  close(lines.evaluate(5), 7, 'next key')
  const mixed = createCurve({
    keys: [
      { time: 0, value: 0 },
      { time: 1, value: 2, interpolation: 'linear' },
      { time: 3, value: 3 },
    ],
  })
  assert.deepEqual(
    mixed.keys.map((key) => [key.arriveTangent, key.leaveTangent]),
    [
      [0, 0],
      [2, 0.5],
      [0, 0],
    ],
  )
  close(mixed.evaluate(2), 2.625, 'linear key before a cubic one')
})

test('a curve with no key gives its default, or nothing; one key gives its value everywhere', () => {
  assert.equal(createCurve({ keys: [] }).evaluate(3), null)
  assert.equal(createCurve({ keys: [], defaultValue: 4 }).evaluate(3), 4)
  const one = createCurve({
    keys: [{ time: 2, value: 5 }],
    preInfinity: 'none',
    postInfinity: 'none',
  })
  assert.equal(one.evaluate(-10), 5)
  assert.equal(one.evaluate(10), 5)
})

test('a curve read forward, then back, then forward again gives each time its own value', () => {
  const keys = Array.from({ length: 50 }, (_, at) => ({ time: at * 0.5, value: Math.sin(at) }))
  const played = createCurve({ keys }),
    fresh = (t: number) => createCurve({ keys }).evaluate(t)
  for (const t of [0.1, 0.7, 1.2, 1.3, 20.4, 3.3, 3.31, 24.5, 0, 12.25])
    assert.equal(played.evaluate(t), fresh(t), `at ${t}`)
})
