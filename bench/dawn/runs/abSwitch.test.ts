import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { abSides, namesAbSetting, PLANT_COST, readAbAsk } from './abSwitch.ts'
import { benchOptions } from './options.ts'
import { git } from '../../../scripts/git/git-paths.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'

const nowhere = () => assert.fail('no value read')

test('a setting is named alone or with its two values, each read as JSON or as the word', () => {
  assert.deepEqual(readAbAsk('ambientOcclusion'), { name: 'ambientOcclusion', values: null })
  assert.deepEqual(readAbAsk('exposureBias=0,0.5'), { name: 'exposureBias', values: [0, 0.5] })
  assert.deepEqual(readAbAsk('bloomQuality=off,high'), {
    name: 'bloomQuality',
    values: ['off', 'high'],
  })
  assert.deepEqual(readAbAsk(`${PLANT_COST}=off,DAG selection`), {
    name: PLANT_COST,
    values: ['off', 'DAG selection'],
  })
  for (const bad of ['exposureBias=1', 'exposureBias=1,2,3', '=1,2', 'a.b=1,2'])
    assert.throws(() => readAbAsk(bad), /BENCH_AB/, bad)
})

test('each side writes the setting through its family’s accessor, as a variant read back', () => {
  const [a, b] = abSides(readAbAsk('exposureBias=0,0.5'), nowhere)
  assert.deepEqual(a.variant, { name: 'A', world: { exposureSettings: { exposureBias: 0 } } })
  assert.deepEqual(b.variant, { name: 'B', world: { exposureSettings: { exposureBias: 0.5 } } })
  assert.deepEqual([a.value, b.value], [0, 0.5])
})

test('a switch named alone goes from its value in the world to the opposite', () => {
  const read: string[] = []
  const sides = abSides(readAbAsk('ambientOcclusion'), (accessor, setting) => {
    read.push(`${accessor}.${setting}`)
    return true
  })
  assert.deepEqual(read, ['ambientOcclusion.ambientOcclusion'])
  assert.deepEqual(
    sides.map((side) => side.value),
    [true, false],
  )
  assert.throws(() => abSides(readAbAsk('bloomQuality'), () => 'high'), /no switch/)
})

test('a name no family holds, a setting read only as the session opens, a plant with no values: refused', () => {
  assert.throws(() => abSides(readAbAsk('noSuchSetting=1,2'), nowhere), /no setting/)
  assert.throws(
    () => abSides(readAbAsk('shadowVirtualEnable=true,false'), nowhere),
    /BENCH_VARIANTS/,
  )
  assert.throws(() => abSides(readAbAsk(PLANT_COST), nowhere), /two values/)
  const plant = abSides(readAbAsk(`${PLANT_COST}=off,cut`), nowhere)
  assert.deepEqual(
    plant.map((side) => [side.name, side.value, side.variant]),
    [
      ['A', 'off', null],
      ['B', 'cut', null],
    ],
  )
})

test('`--ab` takes a setting as one word and two checkouts as two', () => {
  assert.equal(namesAbSetting('exposureBias=0,1'), true)
  assert.equal(namesAbSetting('ambientOcclusion'), true)
  assert.equal(namesAbSetting(PLANT_COST), true)
  assert.equal(namesAbSetting('.worktrees/1561-cache-walk'), false)
  const page = 'an-open-world-of-every-cost'
  const options = benchOptions([page, '--dirty', '--ab', 'exposureBias=0,1', '--ab-rounds', '3'])
  assert.deepEqual(
    [options.abSwitch, options.ab, options.abRounds],
    ['exposureBias=0,1', undefined, 3],
  )
  assert.equal(benchOptions([page, '--dirty', '--ab', 'ambientOcclusion']).abRounds, 2)
  assert.deepEqual(benchOptions([page, '--dirty', '--ab', 'A', 'B']).ab, ['A', 'B'])
  for (const beside of [
    ['--dissect', 'x'],
    ['--cpu-profile'],
    ['--ab-rounds', '0'],
    ['--ab-rounds', '1.5'],
  ])
    assert.throws(
      () => benchOptions([page, '--dirty', '--ab', 'ambientOcclusion', ...beside]),
      /BENCH_AB/,
    )
  assert.throws(() => benchOptions([page, '--dirty', '--ab', 'exposureBias=1']), /BENCH_AB/)
})

test('a setting’s name that is also a checkout here, or followed by one, is refused by name', () => {
  const page = 'an-open-world-of-every-cost'
  // A setting, then a checkout: two checkouts meant, or the setting in another --engine.
  assert.throws(
    () => benchOptions([page, '--dirty', '--ab', 'ambientOcclusion', REPOSITORY_ROOT]),
    /BENCH_AB: --ab ambientOcclusion names a setting, and .+ is a checkout/,
  )
  // A checkout in the working directory named like a setting.
  const here = process.cwd()
  const dir = mkdtempSync(join(tmpdir(), 'bench-ab-'))
  try {
    const index = join(dir, 'ambientOcclusion', 'packages', 'sdk-browser', 'src', 'index.ts')
    mkdirSync(dirname(index), { recursive: true })
    writeFileSync(index, '')
    process.chdir(dir)
    assert.throws(
      () => benchOptions([page, '--dirty', '--ab', 'ambientOcclusion']),
      /BENCH_AB: --ab ambientOcclusion names a setting, and ambientOcclusion is a checkout/,
    )
  } finally {
    process.chdir(here)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('an A/B in one play refuses a dirty checkout as a run does: its own play measures it', () => {
  const engine = mkdtempSync(join(tmpdir(), 'bench-ab-engine-'))
  try {
    git(engine, 'init', '--quiet')
    const index = join(engine, 'packages', 'sdk-browser', 'src', 'index.ts')
    mkdirSync(dirname(index), { recursive: true })
    writeFileSync(index, '')
    const page = 'an-open-world-of-every-cost'
    assert.throws(
      () => benchOptions([page, '--engine', engine, '--ab', 'ambientOcclusion']),
      /BENCH_ENGINE_DIRTY/,
    )
  } finally {
    rmSync(engine, { recursive: true, force: true })
  }
})
