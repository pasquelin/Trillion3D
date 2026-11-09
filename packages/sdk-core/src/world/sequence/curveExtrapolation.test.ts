import test from 'node:test'
import assert from 'node:assert/strict'
// What a curve gives before its first key and after its last, as Unreal's `CacheExtrapolation` and
// `CycleTime`: the line through its end, its end held, nothing, or its keys again a lap away —
// shifted by their rise each lap, or mirrored every other lap.
import { createCurve } from './curve.ts'
import type { CurveKey, CurveSpec } from './keys.ts'

const line = (time: number, value: number): CurveKey => ({ time, value, interpolation: 'linear' })
const curve = (keys: CurveKey[], extrapolation: Partial<CurveSpec> = {}) =>
  createCurve({ keys, ...extrapolation })
const close = (actual: number | null, expected: number, at: string) =>
  assert.ok(
    actual !== null && Math.abs(actual - expected) < 1e-12,
    `${at}: ${actual} ≠ ${expected}`,
  )

test('a linear extrapolation follows a cubic end by its tangent and a linear end by its slope', () => {
  const cubic = curve(
    [
      { time: 0, value: 1, tangentMode: 'break', arriveTangent: 2, leaveTangent: 5 },
      { time: 2, value: 3, tangentMode: 'break', arriveTangent: 7, leaveTangent: -1 },
    ],
    { preInfinity: 'linear', postInfinity: 'linear' },
  )
  close(cubic.evaluate(-1), -1, 'before, arriving tangent')
  close(cubic.evaluate(4), 1, 'after, leaving tangent')
  const lines = curve([line(0, 0), line(2, 4)], { preInfinity: 'linear', postInfinity: 'linear' })
  close(lines.evaluate(-1), -2, 'before, first slope')
  close(lines.evaluate(3), 6, 'after, last slope')
  const held = curve(
    [
      { time: 0, value: 5, interpolation: 'constant' },
      { time: 1, value: 6, interpolation: 'constant' },
    ],
    { preInfinity: 'linear', postInfinity: 'linear' },
  )
  close(held.evaluate(-3), 5, 'a constant end is held')
  close(held.evaluate(3), 6, 'a constant end is held after')
})

test('a constant extrapolation holds the end; none gives nothing', () => {
  const ends = curve([line(1, 2), line(3, 8)])
  close(ends.evaluate(-5), 2, 'held before by default')
  close(ends.evaluate(9), 8, 'held after by default')
  const none = curve([line(1, 2), line(3, 8)], { preInfinity: 'none', postInfinity: 'none' })
  assert.equal(none.evaluate(0.5), null)
  assert.equal(none.evaluate(3.5), null)
  close(none.evaluate(3), 8, 'the last key itself')
})

test('a cycle plays the keys again a lap away, either side', () => {
  const cycle = curve([line(0, 0), line(2, 4), line(4, 0)], {
    preInfinity: 'cycle',
    postInfinity: 'cycle',
  })
  close(cycle.evaluate(5), 2, 'one lap after')
  close(cycle.evaluate(9), 2, 'two laps after')
  close(cycle.evaluate(-1), 2, 'one lap before')
  close(cycle.evaluate(4), 0, 'the last key is no lap')
})

test('a cycle with offset shifts each lap by the keys rise', () => {
  const offset = curve([line(0, 0), line(2, 1)], {
    preInfinity: 'cycleWithOffset',
    postInfinity: 'cycleWithOffset',
  })
  close(offset.evaluate(3), 1.5, 'one lap after')
  close(offset.evaluate(5), 2.5, 'two laps after')
  close(offset.evaluate(-1), -0.5, 'one lap before')
})

test('an oscillation runs every other lap backwards, a constant key held at its later end', () => {
  const swing = curve([line(0, 0), line(1, 1), line(3, 5)], {
    preInfinity: 'oscillate',
    postInfinity: 'oscillate',
  })
  close(swing.evaluate(4), 3, 'first lap after runs back')
  close(swing.evaluate(6), 0, 'second lap after runs forward')
  close(swing.evaluate(-1), 1, 'first lap before runs back, mirrored about the first key')
  // Unreal mirrors a constant segment by swapping its keys: the later key's value holds.
  const steps = curve(
    [0, 1, 2].map((value) => ({ time: value, value, interpolation: 'constant' as const })),
    { postInfinity: 'oscillate' },
  )
  close(steps.evaluate(2.5), 2, 'mirrored constant segment')
  close(steps.evaluate(3.5), 1, 'next mirrored constant segment')
  close(steps.evaluate(4.5), 0, 'forward lap holds the earlier key')
})

test('a channel refuses a name or a number it cannot read', () => {
  const refused = { code: 'INVALID_SEQUENCE' }
  assert.throws(() => curve([{ time: 0, value: 1, interpolation: 'smooth' as never }]), refused)
  assert.throws(() => curve([{ time: 0, value: 1 }], { postInfinity: 'bounce' as never }), refused)
  assert.throws(() => curve([{ time: Number.NaN, value: 1 }]), refused)
  assert.throws(() => curve([{ time: 0, value: 1, leaveTangent: Infinity }]), refused)
})
