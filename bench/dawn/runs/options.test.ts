import assert from 'node:assert/strict'
import { test } from 'node:test'
import { benchOptions } from './options.ts'

test('an A/B asks for its two checkouts and a whole number of rounds', () => {
  assert.throws(() => benchOptions(['an-open-world-of-every-cost', '--ab', 'A']), /usage/)
  assert.throws(
    () => benchOptions(['an-open-world-of-every-cost', '--ab', 'A', '--rounds', '4']),
    /usage/,
  )
  assert.throws(
    () => benchOptions(['an-open-world-of-every-cost', '--ab', 'A', 'B', '--rounds', 'abc']),
    /BENCH_AB/,
  )
  assert.throws(
    () => benchOptions(['an-open-world-of-every-cost', '--ab', 'A', 'B', '--rounds', '1']),
    /BENCH_AB/,
  )
  assert.throws(
    () => benchOptions(['an-open-world-of-every-cost', '--ab', 'A', 'B', '--least', 'abc']),
    /BENCH_AB/,
  )
  assert.throws(
    () => benchOptions(['an-open-world-of-every-cost', '--ab', 'A', 'B', '--dissect', 'x']),
    /usage/,
  )
  const options = benchOptions([
    'an-open-world-of-every-cost',
    '--dirty',
    '--ab',
    'A',
    'B',
    '--rounds',
    '4',
  ])
  assert.deepEqual(options.ab, ['A', 'B'])
  assert.equal(options.rounds, 4)
})

test('an A/B or a dissect is no business of the invoking checkout’s dirt, and an `--ab=A` is refused', () => {
  assert.throws(() => benchOptions(['an-open-world-of-every-cost', '--ab=A']), /usage/)
  assert.doesNotThrow(() => benchOptions(['an-open-world-of-every-cost', '--ab', 'A', 'B']))
})

test('a truth run is one play at the display’s scale, written under its folder; reading and writing are two runs', () => {
  const page = 'an-open-world-of-every-cost'
  const truth = benchOptions([page, '--truth', '--repeat', '3', '--scale', '0.5', '--dirty'])
  assert.deepEqual([truth.truth, truth.repeat, truth.scale], [true, 1, '1'])
  assert.match(truth.truthDir, /truth.*an-open-world-of-every-cost/)
  assert.equal(benchOptions([page, '--truth', '--truth-dir', 'out', '--dirty']).truthDir, 'out')
  const judged = benchOptions([page, '--truth-from', 'out', '--dirty'])
  assert.deepEqual([judged.truth, judged.truthFrom, judged.scale], [false, 'out', '0.5'])
  assert.throws(() => benchOptions([page, '--truth', '--truth-from', 'out']), /usage/)
  assert.throws(() => benchOptions([page, '--truth-dir', 'out']), /usage/)
})
