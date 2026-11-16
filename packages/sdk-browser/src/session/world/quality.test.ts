import assert from 'node:assert/strict'
import { test } from 'node:test'
import { QUALITY_LEVELS, QUALITY_PRESETS } from '../../../../sdk-core/src/runtime/qualityLevels.ts'
import { QUALITY_GROUPS } from '../../../../sdk-core/src/runtime/renderSettings.ts'
import { renderScaleBounds } from '../../frame/scale/renderScaleOption.ts'
import { checkQualityOptions, renderScaleOf } from './quality.ts'
import { STANDARD_RESOLUTION } from '../../../../sdk-core/src/runtime/qualityNames.ts'
import { createWorldSettings } from './settings.ts'
import { quality, WORLD_SETTINGS } from './quality.fixture.ts'
import type { HardwareBenchmarkResult } from '../../../../sdk-core/src/modules/benchmark/engine.ts'
import type { QualityBenchmark } from '../../modules/benchmark/engine.ts'
import { qualityHardware } from './qualityHardware.ts'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'

/** A resolution as read, its `standard` (not enumerable) written out. */
const asRead = (r: { standard?: true }) => ({ ...r, standard: r.standard })

test('by default the preset is auto and, with no benchmark kept, every setting resolves to its default', () => {
  const { settings, quality: q } = quality()
  assert.equal(q.preset, 'auto')
  assert.equal(q.hardware, null)
  for (const name of Object.keys(WORLD_SETTINGS) as (keyof typeof WORLD_SETTINGS)[])
    assert.equal(settings.get(name), WORLD_SETTINGS[name].default, name)
  assert.deepEqual(
    asRead(q.resolution),
    { mode: 'native', standard: true },
    "the engine's own: the display's default, fixed",
  )
})

test('a group the page set holds through every preset change', () => {
  const { settings, quality: q } = quality()
  q.preset = 'balanced'
  assert.equal(settings.get('pixelError'), 4)
  q.set('viewDistance', 'fine')
  q.preset = 'smooth'
  assert.equal(q.get('viewDistance'), 'fine')
  assert.equal(settings.get('pixelError'), 1, 'the page level, over the preset')
  assert.equal(settings.get('antialiasing'), 'off', 'the other groups follow the preset')
  assert.equal(q.preset, 'custom')
  q.set('viewDistance', 'preset')
  assert.equal(q.get('viewDistance'), 'smooth')
  assert.equal(settings.get('pixelError'), 8, 'given back, the group follows the preset')
  assert.equal(q.preset, 'smooth')
})

test('a page level of max writes the defaults over a coarser preset', () => {
  const { settings, quality: q } = quality({ preset: 'smooth', groups: { viewDistance: 'max' } })
  assert.equal(settings.get('pixelError'), WORLD_SETTINGS.pixelError.default)
  assert.equal(settings.get('antialiasing'), 'off')
  q.preset = 'max'
  assert.equal(q.preset, 'max', 'the page level is the preset level: not custom')
})

test('a value the page set by hand is not overwritten by a preset', () => {
  const { settings, quality: q } = quality()
  settings.set('pixelError', 2, 'page')
  q.preset = 'smooth'
  assert.equal(settings.get('pixelError'), 2)
  assert.equal(settings.source('pixelError'), 'page')
})

test('the resolution goes through the render scale: a mode fixed, or dynamic below it', () => {
  const { quality: q } = quality()
  q.resolution = { mode: 'fast' }
  assert.deepEqual(renderScaleBounds(renderScaleOf({ mode: 'fast' }), 3840 * 2160), {
    auto: false,
    min: 0.5,
    max: 0.5,
  })
  assert.deepEqual(q.resolution, { mode: 'fast', dynamic: false })
  q.resolution = { mode: 'native', dynamic: true }
  assert.deepEqual(renderScaleOf(q.resolution), { min: 0.5, max: 1 }, 'up to the display’s size')
  q.resolution = { mode: 'fast', dynamic: true }
  assert.deepEqual(renderScaleOf(q.resolution), { min: 0.25, max: 0.5 })
  q.resolution = { mode: 'native', scale: 0.8 }
  assert.deepEqual(q.resolution, { mode: 'native', scale: 0.8, dynamic: false })
  assert.throws(() => (q.resolution = { mode: 'ultra' as never }), /QUALITY_RESOLUTION/)
  q.resolution = { mode: 'native' }
  assert.deepEqual(q.resolution, { mode: 'native', dynamic: false }, 'the native mode, the page’s')
  q.resolution = { mode: 'fast', standard: true }
  assert.equal(renderScaleOf(q.resolution), undefined, 'the engine’s own clears the page’s scale')
  assert.deepEqual(asRead(q.resolution), { mode: 'native', standard: true })
  q.resolution = { ...q.resolution, mode: 'fast' }
  assert.deepEqual(
    q.resolution,
    { mode: 'fast', dynamic: false },
    'a copy that changes a field asks it',
  )
  q.resolution = STANDARD_RESOLUTION
  q.resolution = { ...q.resolution, dynamic: true }
  assert.deepEqual(renderScaleOf(q.resolution), { min: 0.5, max: 1 }, 'a copy: the native mode')
  q.resolution = { ...STANDARD_RESOLUTION, dynamic: true }
  assert.equal(
    renderScaleOf(q.resolution),
    'auto',
    'the engine’s own made dynamic: the frame budget’s',
  )
})

test('levels() lists every group and level with the values they resolve to', () => {
  const { quality: q } = quality()
  const table = q.levels()
  assert.deepEqual(table.presets, ['smooth', 'balanced', 'fine', 'max', 'cinematic'])
  assert.equal(table.groups.viewDistance.fine.pixelError, 1)
  assert.equal(table.groups.viewDistance.max.pixelError, WORLD_SETTINGS.pixelError.default)
  assert.equal(table.groups.indirectLight.max.bounce, true)
  assert.equal(table.resolution.fast, 0.5)
})

test('an unknown preset, group or level is refused by name, given at creation or written later', () => {
  const { quality: q } = quality()
  const refusals = [
    [/^Error: QUALITY_PRESET: no preset ultra$/, () => (q.preset = 'ultra' as never)],
    [/^Error: QUALITY_GROUP: no group sound$/, () => q.set('sound' as never, 'max')],
    [/^Error: QUALITY_LEVEL: no level ultra$/, () => q.set('shadows', 'ultra' as never)],
  ] as const
  // The same check as the setters', made at the creation before anything of the world is.
  const given = [
    { preset: 'ultra' as never },
    { groups: { sound: 'max' } as never },
    { groups: { shadows: 'ultra' as never } },
  ]
  for (const [at, [refused, written]] of refusals.entries()) {
    assert.throws(written, refused)
    assert.throws(() => checkQualityOptions(given[at]), refused)
  }
  checkQualityOptions({ preset: 'fine', groups: { shadows: 'preset' as never, effects: 'max' } })
})

test('every level writes settings of its own group that a preset may write, within bounds', () => {
  const settings = createWorldSettings()
  for (const group of QUALITY_GROUPS)
    for (const level of QUALITY_PRESETS)
      for (const [name, value] of Object.entries(QUALITY_LEVELS[group][level])) {
        const entry = WORLD_SETTINGS[name as keyof typeof WORLD_SETTINGS]
        assert.equal(entry?.group, group, `${group}.${level}: ${name}`)
        settings.set(name as keyof typeof WORLD_SETTINGS, value as never, 'quality')
      }
  for (const group of QUALITY_GROUPS)
    assert.deepEqual(QUALITY_LEVELS[group].max, {}, `${group}: max is today's defaults`)
})

test('the sky presets write the reference levels 0, 1 and 2 over the level-3 defaults', () => {
  const { settings, quality: q } = quality()
  q.preset = 'smooth'
  assert.equal(settings.get('atmosphereSamplesMax'), 16)
  assert.equal(settings.get('transmittanceSmallFormat'), true)
  assert.equal(settings.get('lightShafts'), false)
  assert.equal(settings.get('skyLightIntensityScale'), 0.8)
  q.preset = 'fine'
  assert.equal(settings.get('aerialSamplesPerSlice'), 2)
  assert.equal(settings.get('lightShafts'), true)
  q.preset = 'max'
  assert.equal(settings.get('atmosphereSamplesMax'), 128)
  assert.equal(settings.get('cloudViewSamplesMax'), 768, 'the clouds have no level')
})

test('renderSize is the size the last frame says it was drawn at, none before one', () => {
  const { frame, quality: q } = quality()
  assert.equal(q.renderSize, null)
  frame.last = { renderWidth: null, renderHeight: null }
  assert.equal(q.renderSize, null, 'an engine that does not say it')
  frame.last = { renderWidth: 1728, renderHeight: 1112 }
  assert.deepEqual(q.renderSize, { width: 1728, height: 1112 })
})

/** A result of graphics index `gpu`. */
const result = (gpu: number | null): HardwareBenchmarkResult => ({
  cpuIndex: 50,
  gpuIndex: gpu,
  cpuSteps: [50, 50],
  gpuSteps: [],
  workScale: 10,
  gpuWorkScale: 10,
  gpuMultiplier: 1,
})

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
/** The level of every group of `q`, the distinct ones. */
const levelsOf = (q: { get(group: (typeof QUALITY_GROUPS)[number]): string }) =>
  new Set(QUALITY_GROUPS.map((group) => q.get(group)))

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
