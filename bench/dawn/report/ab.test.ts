// An A/B's rounds as its verdict reads them: a segment a play held a frame of empty, read none of
// its frames whole, or drew none of, gives that round no time, as its report strikes or doubts its
// times, so the round is left out of the verdict — and its row names the rounds read and the plays
// left out, by the words the report's legend explains.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { BenchOptions } from '../runs/options.ts'
import type { BenchPlay } from '../runs/play.ts'
import { abText, compareRounds, roundsCell } from './ab.ts'

/** A play of one measured segment, `still`, its GPU median `ms` (none: no frame read whole), its
 *  frames held empty by answer, and the frames it drew. */
const play = (ms: number | null, heldEmpty: Record<string, number> = {}, drawn = 1) =>
  ({
    errors: [],
    segments: [
      {
        name: 'still',
        measured: true,
        numbers: { gpuMs: ms === null ? null : { median: ms }, heldEmpty, drawn },
      },
    ],
  }) as unknown as BenchPlay

test('a round where a side held a frame empty is left out of the verdict and named; none left, no verdict', () => {
  const a = [play(10), play(10), play(10)]
  const [kept] = compareRounds(a, [play(8), play(2, { pipelines: 3 }), play(8)], 0.05)
  assert.ok(kept && !('failed' in kept), 'a verdict')
  assert.deepEqual(
    [kept.rounds, kept.meanMs, kept.verdict],
    [2, -2, 'gain'],
    'the held round of B, 2 ms, never read',
  )
  assert.equal(roundsCell(kept, 3), '2 of 3 (B held 1)', 'its row says it read two rounds of three')
  const held = (ms: number) => play(ms, { 'targets in flight': 1 })
  const [none] = compareRounds(a, [held(8), held(8), held(8)], 0.05)
  assert.ok(none && 'failed' in none, 'no verdict')
  assert.match(none.failed, /two rounds that gave a time on both sides/)
  assert.equal(roundsCell(none, 3), '0 of 3 (B held 3)', 'its row says every round of B held')
  const [whole] = compareRounds(a, [play(9), play(9), play(9)], 0.05)
  assert.equal(roundsCell(whole!, 3), '3 of 3', 'no hold, nothing named')
})

test('a round where a side read no frame of a segment whole is left out and named; a segment none read whole keeps its row', () => {
  const a = [play(10), play(10), play(10)]
  const [kept] = compareRounds(a, [play(8), play(null), play(8)], 0.05)
  assert.equal(roundsCell(kept!, 3), '2 of 3 (B no whole frame 1)', 'the round B read nothing of')
  const unread = [play(null), play(null), play(null)]
  const [none] = compareRounds(unread, unread, 0.05)
  assert.ok(none && 'failed' in none, 'a row, its verdict none')
  assert.equal(roundsCell(none, 3), '0 of 3 (A no whole frame 3, B no whole frame 3)')
  const still = [play(null, {}, 0), play(null, {}, 0)]
  assert.deepEqual(compareRounds(still, still, 0.05), [], 'a segment no play drew: no row')
})

test('a round where a side drew no frame of a segment, its still image held, is left out and named', () => {
  const a = [play(10), play(10), play(10)]
  const drewNone = () => play(null, {}, 0)
  const [kept] = compareRounds(a, [play(8), drewNone(), play(8)], 0.05)
  assert.equal(roundsCell(kept!, 3), '2 of 3 (B drew none 1)', 'the round B drew nothing of')
  const [none] = compareRounds(a, [drewNone(), drewNone(), drewNone()], 0.05)
  assert.ok(none && 'failed' in none, 'a row, its verdict none')
  assert.equal(roundsCell(none, 3), '0 of 3 (B drew none 3)', 'B redrew the still view in no round')
})

test('the report’s legend names every cause a row’s rounds cell gives, by the word the cell writes', () => {
  const options = { name: 'page', scenario: { name: 'still' } } as unknown as BenchOptions
  const legend = abText(options, ['a', 'b'], [], 3, 0.05, '')
  const cell = roundsCell(
    { name: 'still', failed: '', read: 0, held: [1, 0], unread: [1, 0], still: [1, 0] },
    3,
  )
  // `0 of 3 (A held 1, A no whole frame 1, A drew none 1)`: each cause without its side and count.
  const causes = cell.slice(cell.indexOf('(') + 1, -1).split(', ')
  assert.equal(causes.length, 3, cell)
  for (const why of causes.map((one) => one.slice(2, -2)))
    assert.ok(legend.includes(`(\`${why}\``), `the legend names \`${why}\``)
})

test('a side whose play had an error gives no verdict, whatever its times: a scene without its physics is no gain', () => {
  const error = 'physics failed (it stopped): PHYSICS_FAILED Cannot find module'
  const a = [play(10), play(10), play(10)],
    b = [play(8), { ...play(8), errors: [error] }, play(8)]
  const results = compareRounds(a, b, 0.05)
  assert.ok('failed' in results[0]!, 'no verdict')
  const options = { name: 'page', scenario: { name: 'still' } } as unknown as BenchOptions
  const text = abText(options, ['a', 'b'], results, 3, 0.05, '')
  assert.ok(text.includes(`NO VERDICT: a play had an error, B: ${error}`), text)
  assert.doesNotMatch(text, /REAL GAIN/)
})
