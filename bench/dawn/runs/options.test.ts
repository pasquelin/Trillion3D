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

test('a setting flipped in one play refuses the flags it cannot honour, by name', () => {
  const page = 'an-open-world-of-every-cost'
  for (const flag of ['--rounds', '--least', '--repeat', '--step-ms'])
    for (const given of [[flag, '4'], [`${flag}=4`]])
      assert.throws(
        () => benchOptions([page, '--dirty', '--ab', 'bloom=0,1', ...given]),
        new RegExp(`^Error: BENCH_AB: --ab <setting> .*${flag} would be ignored`),
      )
  assert.throws(
    () => benchOptions([page, '--dirty', '--ab', 'bloom=0,1', '--rounds', '4', '--least', '1']),
    /--rounds, --least would be ignored/,
  )
  assert.doesNotThrow(() =>
    benchOptions([page, '--dirty', '--ab', 'bloom=0,1', '--ab-rounds', '3']),
  )
  assert.doesNotThrow(() =>
    benchOptions([
      page,
      '--dirty',
      '--ab',
      'A',
      'B',
      '--rounds',
      '4',
      '--least',
      '1',
      '--repeat',
      '2',
    ]),
  )
})

test('a truth run is one play at the display’s scale, written under its folder; reading and writing are two runs', () => {
  const page = 'an-open-world-of-every-cost'
  const truth = benchOptions([page, '--truth', '--repeat', '3', '--scale', '0.5', '--dirty'])
  assert.deepEqual([truth.truth, truth.repeat, truth.scale], [true, 1, '1'])
  assert.match(truth.truthDir, /\.mesure\/truth\/an-open-world-of-every-cost-orbit\/[0-9a-f]{10}/)
  assert.ok(truth.timeoutS > 600, 'the play’s timeout covers its cameras’ holds')
  assert.equal(benchOptions([page, '--truth', '--truth-dir', 'out', '--dirty']).truthDir, 'out')
  const judged = benchOptions([page, '--truth-from', 'out', '--dirty'])
  assert.deepEqual(
    [judged.truth, judged.truthFrom, judged.scale, judged.timeoutS],
    [false, 'out', '0.5', 600],
  )
  assert.throws(() => benchOptions([page, '--truth-dir', 'out']), /usage/)
})

test('a truth drawn or judged in silence is refused by name', () => {
  const page = 'an-open-world-of-every-cost'
  for (const beside of [
    ['--truth-from', 'out'],
    ['--ab', 'A', 'B'],
    ['--dissect', 'pass'],
    ['--cpu-profile'],
    ['--no-capture'],
  ])
    assert.throws(() => benchOptions([page, '--truth', ...beside]), /^Error: BENCH_TRUTH: --truth/)
  for (const beside of [
    ['--dissect', 'pass'],
    ['--ab', 'A', 'B', '--ab-images'],
    ['--cpu-profile'],
    ['--no-capture'],
  ])
    assert.throws(
      () => benchOptions([page, '--truth-from', 'out', ...beside]),
      /^Error: BENCH_TRUTH: --truth-from/,
    )
  // An A/B judges each side's captures against the truth.
  assert.doesNotThrow(() => benchOptions([page, '--truth-from', 'out', '--ab', 'A', 'B']))
  process.env.BENCH_VARIANTS = '[]'
  try {
    assert.throws(() => benchOptions([page, '--truth', '--dirty']), /BENCH_VARIANTS/)
  } finally {
    delete process.env.BENCH_VARIANTS
  }
})
