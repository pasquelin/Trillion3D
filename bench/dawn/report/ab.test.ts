// An A/B's rounds as its verdict reads them: a segment a play held a frame of empty gives that
// round no time, as its report strikes its times, so the round is left out of the verdict.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { BenchPlay } from '../runs/play.ts'
import { compareRounds } from './ab.ts'

/** A play of one measured segment, `still`, its GPU median `ms`, its frames held empty by answer. */
const play = (ms: number, heldEmpty: Record<string, number> = {}) =>
  ({
    segments: [{ name: 'still', measured: true, numbers: { gpuMs: { median: ms }, heldEmpty } }],
  }) as unknown as BenchPlay

test('a round where a side held a frame empty is left out of the verdict; none left, no verdict', () => {
  const a = [play(10), play(10), play(10)]
  const [kept] = compareRounds(a, [play(8), play(2, { pipelines: 3 }), play(8)], 0.05)
  assert.ok(kept && !('failed' in kept), 'a verdict')
  assert.deepEqual(
    [kept.rounds, kept.meanMs, kept.verdict],
    [2, -2, 'gain'],
    'the held round of B, 2 ms, never read',
  )
  const held = (ms: number) => play(ms, { 'targets in flight': 1 })
  const [none] = compareRounds(a, [held(8), held(8), held(8)], 0.05)
  assert.ok(none && 'failed' in none, 'no verdict')
  assert.match(none.failed, /two rounds that gave a time on both sides/)
})
