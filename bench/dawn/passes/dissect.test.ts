// The module a dissect cuts (#1598): the one its pass sets most, or the one whose cuts hold the cut
// a run names (`--dissect-cut`) — a pass of several kernels, each with its own cuts —, refused by
// name where none holds it; the option is a dissect's alone. Its plays play the run's scenario up
// to the segment dissected, the way in unmeasured, those after the listing play at the levels it
// ran at, and the listing play alone measures the machine again where the run asks (#1527).
import test from 'node:test'
import assert from 'node:assert/strict'
import { cutModule } from './cutModule.ts'
import { dissectScenario, listedQuality, listedScale, variantArgs } from './dissect.ts'
import { benchOptions } from '../runs/options.ts'
import { CHASE_SCENARIO } from '../runs/chaseScenario.ts'
import type { BenchPlay } from '../runs/play.ts'

/** Three kernels of the view probes, the one set most first, as the listing play sees them. */
const MODULES = [
  { hash: 'trace', cuts: ['slice', 'march'], count: 30 },
  { hash: 'shade', cuts: ['surface'], count: 20 },
  { hash: 'pick', cuts: ['picked', 'slice'], count: 10 },
]

test('a dissect cuts the module set most, or the one set most whose cuts hold the cut named', () => {
  assert.equal(cutModule(MODULES, 'view probes').hash, 'trace')
  assert.equal(cutModule(MODULES, 'view probes', 'surface').hash, 'shade')
  assert.equal(cutModule(MODULES, 'view probes', 'picked').hash, 'pick')
  assert.equal(cutModule(MODULES, 'view probes', 'slice').hash, 'trace', 'the one set most')
  assert.throws(() => cutModule(MODULES, 'view probes', 'sky'), {
    message:
      'BENCH_DISSECT_CUT: no shader of "view probes" holds a cut "sky" (its modules\' cuts: trace slice march; shade surface; pick picked slice)',
  })
})

test('a cut is named for a dissect alone', () => {
  assert.throws(() => benchOptions(['an-open-world-of-every-cost', '--dissect-cut', 'slice']), {
    message: 'usage: --dissect-cut names the cut of a --dissect run',
  })
})

test("a dissect plays the run's scenario up to its segment: the way in unmeasured, nothing captured", () => {
  const played = dissectScenario(CHASE_SCENARIO, '/site/a-coastal-city.html', 'weave')
  assert.deepEqual(
    played.segments.map(({ name, measure, capture }) => [name, measure ?? true, capture]),
    [
      ['play', false, false],
      ['skip film', false, false],
      ['accelerate', false, false],
      ['weave', true, false],
    ],
    "the game's Play, its film skipped and its car up to speed before the weave; the brake after it not played",
  )
  const [play, skip, , weave] = played.segments
  assert.deepEqual(
    [play.lock, skip.events, weave.events, weave.hold],
    [true, CHASE_SCENARIO.segments[1].events, CHASE_SCENARIO.segments[3].events, ['KeyW']],
    'each segment as the run plays it: the canvas takes the mouse, the keys are pressed',
  )
  assert.deepEqual([played.name, played.page], ['dissect', '/site/a-coastal-city.html'])
  assert.equal(
    dissectScenario(CHASE_SCENARIO, 'page').segments.at(-1)!.name,
    'accelerate',
    'unnamed, the first measured segment',
  )
  assert.throws(() => dissectScenario(CHASE_SCENARIO, 'page', 'skip film'), {
    message: 'BENCH_DISSECT: no measured segment skip film',
  })
})

test('the plays after the listing play draw at the levels its measured segment ran at', () => {
  const segment = (
    measured: boolean,
    levels: Record<string, string | null> | null,
    listsLevels = true,
  ) => ({
    measured,
    resolved: { levels, listsLevels },
  })
  const listing = {
    segments: [
      segment(false, { shadows: 'smooth', indirectLight: 'smooth' }),
      segment(true, { shadows: 'max', indirectLight: 'fine', fog: null }),
    ],
  } as unknown as BenchPlay
  assert.deepEqual(
    listedQuality(listing),
    { BENCH_QUALITY_GROUPS: '{"shadows":"max","indirectLight":"fine"}' },
    'every level it said, the benchmark not run again',
  )
  const silent = { segments: [segment(true, null)] } as unknown as BenchPlay
  assert.deepEqual(listedQuality(silent), {}, 'an engine that says no level: nothing pinned')
  const older = { segments: [segment(true, { shadows: 'max' }, false)] } as unknown as BenchPlay
  assert.deepEqual(
    listedQuality(older),
    {},
    "an engine whose quality lists no level's settings: nothing pinned, its plays made",
  )
})

test("a dissect's plays read its scenario file, the run's options carried on; the listing alone measures the machine again", () => {
  const argv = [
    'a-coastal-city',
    '--scenario',
    'chase',
    '--scale',
    'page',
    '--repeat',
    '1',
    '--engine',
    '044afb3914',
    '--dissect',
    'reflection scene',
    '--dissect-segment',
    'weave',
    '--recalibrate',
  ]
  const options = {
    file: '/site/a-coastal-city.html',
    engine: { root: '/export' },
    recalibrate: true,
  }
  const args = (listing: boolean) =>
    variantArgs(options as never, '/out/dissect-scenario.json', argv, listing)
  const played = ['/site/a-coastal-city.html', '--scenario', '/out/dissect-scenario.json']
  assert.deepEqual(args(true), [
    ...played,
    '--engine',
    '/export',
    '--scale',
    'page',
    '--recalibrate',
  ])
  assert.deepEqual(args(false), [...played, '--engine', '/export', '--scale', 'page'])
})

test("under the page's own render scale, the plays after the listing play are held at the scale it drew at most", () => {
  const listing = {
    segments: [
      { measured: false, resolved: { canvas: '1920x1080', drawn: { '1920x1080': 40 } } },
      {
        measured: true,
        resolved: { canvas: '1920x1080', drawn: { '1280x720': 90, '960x540': 30 } },
      },
    ],
  } as unknown as BenchPlay
  assert.equal(listedScale(listing, 'page'), '0.6667', 'its measured segment, the size drawn most')
  assert.equal(listedScale(listing, '0.5'), null, 'a scale the run fixed: its own')
  const silent = { segments: [{ measured: true, resolved: { canvas: null, drawn: {} } }] }
  assert.equal(listedScale(silent as unknown as BenchPlay, 'page'), null, 'no size said: none')
  const options = { file: '/site/a.html', engine: { root: '/export' }, recalibrate: false }
  for (const argv of [
    ['a', '--scale', 'page', '--repeat', '1'],
    ['a', '--scale=page', '--repeat', '1'],
  ])
    assert.deepEqual(
      variantArgs(options as never, '/out/s.json', argv, false, '0.6667'),
      ['/site/a.html', '--scenario', '/out/s.json', '--engine', '/export', '--scale', '0.6667'],
      `${argv.join(' ')}: the listed scale in place of the run's`,
    )
})
