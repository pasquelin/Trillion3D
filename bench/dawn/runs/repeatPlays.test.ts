// A repeated run's plays: the machine measured by the first play alone, a replay of it included; the
// CPU profiled in the last; a slow play played again in its place, twice at most.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { SlowCandidate } from '../report/slowPlays.ts'
import { repeatPlays } from './repeatPlays.ts'

/** Plays of one segment, the p50 of each in turn from `medians`, the last one again past them;
 *  every play's index and command line, in order. */
function plays(...medians: number[]) {
  const calls: [number, string[]][] = []
  const play = async (k: number, args: string[]): Promise<SlowCandidate> => {
    const median = medians[Math.min(calls.length, medians.length - 1)]
    calls.push([k, args])
    return {
      segments: [{ name: 's', measured: true, gauge: null, numbers: { gpuMs: { median } } }],
    }
  }
  return { calls, play }
}
const mediansOf = (all: readonly SlowCandidate[]) =>
  all.map((one) => one.segments[0].numbers.gpuMs?.median)

test('a slow first play is played again in its place, the machine not measured again', async () => {
  const { calls, play } = plays(40, 10, 10, 10)
  const run = await repeatPlays(['page', '--recalibrate'], { repeat: 3, profiled: false }, play)
  assert.deepEqual(calls, [
    [0, ['page', '--recalibrate']],
    [1, ['page']],
    [2, ['page']],
    [0, ['page']],
  ])
  assert.deepEqual(mediansOf(run.plays), [10, 10, 10])
  assert.deepEqual(
    run.replayed.map(({ play: k, segment, ms }) => [k, segment, ms]),
    [[0, 's', 40]],
  )
})

test('a play still slow is played again twice at most, the last in its place; the profiled play stays profiled', async () => {
  const { calls, play } = plays(10, 10, 40)
  const run = await repeatPlays(['page'], { repeat: 3, profiled: true }, play)
  assert.deepEqual(calls, [
    [0, ['page']],
    [1, ['page']],
    [2, ['page', '--cpu-profile']],
    [2, ['page', '--cpu-profile']],
    [2, ['page', '--cpu-profile']],
  ])
  assert.deepEqual(mediansOf(run.plays), [10, 10, 40])
  assert.equal(run.replayed.length, 2)
})
