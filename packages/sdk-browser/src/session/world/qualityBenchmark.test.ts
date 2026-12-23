// The world quality under `auto` and the hardware benchmark it reads: a named preset runs nothing;
// auto opens at once — at the levels a result kept for the adapter gives, else at balanced while its
// run goes on beside, never waited for —, draws the run's answer as a quality change once it lands,
// and stays at max where no run is asked or the result says no graphics index; `benchmark()` runs
// once, keeps and draws.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QUALITY_GROUPS } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import { asRead, quality } from './quality.fixture.ts'
import type { HardwareBenchmarkResult } from '../../../../sdk-core/src/modules/benchmark/engine.ts'
import { benchmarkResult, levelsOf } from '../../modules/benchmark/kit.fixture.ts'
import type { QualityBenchmark } from '../../modules/benchmark/engine.ts'
import { qualityHardware } from './qualityHardware.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { fakePage } from './fakePage.fixture.ts'

/** A result of graphics index `gpu`. */
const result = (gpu: number | null) => benchmarkResult(50, gpu, [50, 50])

/** A benchmark that keeps `kept` and answers `ran` when a run is asked — once `answer` is called
 *  where it `holds`, never otherwise —, counting its runs. */
const benchmark = (kept: HardwareBenchmarkResult | null, ran = result(30), holds = false) => {
  const answered = createDeferred<void>()
  const source: QualityBenchmark & { runs: number; answer(): void } = {
    runs: 0,
    saved: async () => kept,
    run: async () => {
      source.runs++
      if (holds) await answered.promise
      return (kept = ran)
    },
    answer: answered.resolve,
  }
  return source
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

test('a named preset runs nothing; auto, the default, with nothing kept opens at once at balanced, its run beside, never waited for', async () => {
  for (const options of [{ preset: 'fine' as const }, undefined, { preset: 'auto' as const }]) {
    // A run that never answers: the first image's levels never wait for it.
    const source = benchmark(null, result(60), true)
    const { quality: q, decided } = quality(options, undefined, source)
    assert.equal(source.runs, 0, 'never in the creating call')
    const named = options?.preset === 'fine'
    // The world opens its first session once its levels are written: the run is under way, not
    // answered.
    await decided()
    assert.equal(source.runs, named ? 0 : 1, JSON.stringify(options))
    assert.deepEqual(levelsOf(q), new Set([named ? 'fine' : 'balanced']), 'a level safe anywhere')
    assert.equal(q.preset, named ? 'fine' : 'auto')
    assert.equal(q.hardware, null, 'nothing found yet')
  }
})

test('auto: the run’s answer, once it lands, is drawn as a quality change, nothing waiting for it', async () => {
  const source = benchmark(null, result(60), true)
  const { settings, quality: q, decided } = quality(undefined, undefined, source)
  await decided()
  assert.equal(settings.get('pixelError'), 4, 'the view distance’s balanced level while it runs')
  source.answer()
  await settle()
  assert.equal(q.get('textures'), 'fine', 'the measured levels')
  assert.equal(q.get('viewDistance'), 'fine')
  assert.equal(settings.get('pixelError'), 1, 'written into the settings the frames read')
  assert.equal(q.preset, 'auto')
  assert.equal(q.hardware?.gpuIndex, 60)
  assert.equal(source.runs, 1)
})

test('auto: a bounded group draws the measuring level, then the run’s answer, within its bounds', async () => {
  const groups = {
    viewDistance: { max: 'balanced' },
    textures: { min: 'balanced' },
    effects: { min: 'max' },
  } as const
  const source = benchmark(null, result(60), true)
  const { settings, quality: q, decided } = quality({ groups }, undefined, source)
  const bounded = () => [q.get('viewDistance'), q.get('textures'), q.get('effects')]
  await decided()
  assert.deepEqual(bounded(), ['balanced', 'balanced', 'max'], 'the measuring level, within them')
  source.answer()
  await settle()
  assert.deepEqual(bounded(), ['balanced', 'fine', 'max'], 'the answer, within them')
  assert.equal(settings.get('textureMaxAnisotropy'), 4, 'into the settings the frames read')
  assert.equal(settings.get('pixelError'), 4, 'the view distance’s balanced, its most')
  assert.equal(q.get('foliage'), 'fine', 'a group left free: the answer')
})

test('auto with a result kept for the adapter opens at its levels: nothing measured', async () => {
  const kept = benchmark(result(60))
  const { quality: q, decided } = quality(undefined, undefined, kept)
  await decided()
  assert.equal(kept.runs, 0, 'a result kept for the adapter is read, not measured again')
  assert.equal(q.get('textures'), 'fine', 'and drawn from the first image')
  await settle()
  assert.equal(kept.runs, 0)
})

test('a run refused as it is asked leaves auto at max; one that failed, at balanced', async () => {
  const refused: QualityBenchmark = {
    saved: async () => null,
    run: () => {
      throw new Error('MODULE_OFF')
    },
  }
  const off = quality(undefined, undefined, refused)
  await off.decided()
  assert.deepEqual(levelsOf(off.quality), new Set(['max']), 'no run: the level it always drew')
  const failing: QualityBenchmark = {
    saved: async () => null,
    run: async () => Promise.reject(new Error('lost')),
  }
  const failed = quality(undefined, undefined, failing)
  await failed.decided()
  await settle()
  assert.deepEqual(levelsOf(failed.quality), new Set(['balanced']), 'never max on a guess')
  assert.equal(failed.quality.hardware, null)
})

test('the levels a known result gives are read by group; a run the page asks finds others', async () => {
  const hardware = qualityHardware(benchmark(result(30), result(60)), () => {})
  assert.equal(hardware.level('edgeSmoothing'), 'max', 'none known, no run: max')
  hardware.look()
  await hardware.settled()
  assert.equal(hardware.level('edgeSmoothing'), 'balanced')
  // A run the page asks finds another: its own levels, worked out again.
  await hardware.accessors(() => {}).benchmark()
  assert.equal(hardware.level('textures'), 'fine')
})

test('auto, named, draws the levels kept for this adapter, the resolution left to the display', async () => {
  const { settings, quality: q } = quality({ preset: 'auto' }, undefined, benchmark(result(30)))
  assert.equal(q.get('viewDistance'), 'max', 'nothing waits for the kept result')
  await settle()
  assert.equal(q.preset, 'auto')
  assert.equal(q.get('edgeSmoothing'), 'balanced')
  assert.equal(settings.get('pixelError'), 4, 'the view distance’s balanced level')
  assert.deepEqual(
    asRead(q.resolution),
    { mode: 'native', standard: true },
    'the display-based default stays',
  )
  assert.equal(q.hardware && 'resolution' in q.hardware, false)
  q.set('viewDistance', 'balanced')
  assert.equal(q.preset, 'auto', 'a group at the benchmark’s level is no departure')
  q.set('viewDistance', 'max')
  assert.equal(q.preset, 'custom')
})

test('benchmark() runs once, keeps and draws: the preset becomes auto; a later preset wins', async () => {
  const source = benchmark(null, result(60))
  const { quality: q } = quality({ preset: 'smooth' }, undefined, source)
  const found = await q.benchmark()
  assert.equal(source.runs, 1)
  assert.equal(found.groups?.textures, 'fine')
  assert.equal(q.preset, 'auto')
  assert.deepEqual(
    asRead(q.resolution),
    { mode: 'native', standard: true },
    'no resolution written',
  )
  q.preset = 'max'
  assert.equal(q.get('textures'), 'max')
})

test('a result with no graphics index keeps every group at max under auto', async () => {
  const { quality: q } = quality({ preset: 'auto' }, undefined, benchmark(result(null)))
  await settle()
  for (const group of QUALITY_GROUPS) assert.equal(q.get(group), 'max', group)
  assert.equal(q.hardware?.groups, null)
})

test('auto on a hidden page decides its levels at once: the opening’s CPU work never waits for the page shown (#1624)', async (t) => {
  // A background tab: the run it asks measures once the page is shown, its own wait (`pageBenchmark`).
  fakePage(t).show('hidden')
  const source = benchmark(null, result(60), true)
  const { quality: q, decided } = quality(undefined, undefined, source)
  let settled = false
  void decided().then(() => (settled = true))
  await settle()
  assert.equal(settled, true, 'decided while hidden: the meshes pass starts')
  assert.equal(source.runs, 1, 'its run asked, to measure once shown')
  assert.deepEqual(levelsOf(q), new Set(['balanced']))
})

// Under load the late run found a processor index below the shadows' first threshold: `shadowQuality`
// fell to 0 at the first image, and the sun cast nothing for the whole session, without a word.
test('auto’s run landing after the one the page asked leaves the page’s levels: the shadows stay (#1720)', async () => {
  const late = createDeferred<HardwareBenchmarkResult>()
  const source: QualityBenchmark = {
    saved: async () => null,
    run: (_options, found) => (found ? late.promise : Promise.resolve(benchmarkResult(60, 200))),
  }
  const { settings, quality: q, decided } = quality(undefined, undefined, source)
  await decided()
  await q.benchmark()
  assert.equal(settings.get('shadowQuality'), 5)
  late.resolve(benchmarkResult(5, 200))
  await settle()
  assert.equal(q.get('shadows'), 'fine')
  assert.equal(settings.get('shadowQuality'), 5, 'the sun still casts')
  assert.equal(q.hardware?.cpuIndex, 60)
})

test('levels found that switch the shadows off are said once; those the page holds on, never (#1720)', async (t) => {
  const warned = t.mock.method(console, 'warn', () => {})
  const slow = benchmarkResult(5, 200)
  const { settings, quality: q, decided } = quality(undefined, undefined, benchmark(null, slow))
  await decided()
  await settle()
  assert.equal(settings.get('shadowQuality'), 0)
  assert.equal(warned.mock.callCount(), 1)
  assert.match(String(warned.mock.calls[0].arguments[0]), /no light casts a shadow/)
  await q.benchmark()
  assert.equal(warned.mock.callCount(), 1, 'off already: nothing more to say')
  const held = quality({ groups: { shadows: 'fine' } }, undefined, benchmark(null, slow))
  await held.decided()
  await settle()
  assert.equal(held.settings.get('shadowQuality'), 5)
  assert.equal(warned.mock.callCount(), 1)
})
