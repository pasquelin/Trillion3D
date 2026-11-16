// The reflections' radiance cache: the settings it resolves to, the program of its two kernels, and the probe its stochastic read draws.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { createReflectionSettingsReader } from '../settings.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { radianceCacheProgram } from './wgsl.ts'
import { translucentReflectionWgsl } from '../translucentWgsl.ts'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'

const PROGRAM = radianceCacheProgram(WORD_LIGHT_FORMAT)

test('the cache is on by default, a declared deviation from the reference’s off, with the reference’s numbers, and on only where the screen probes keep a cache', () => {
  const read = createReflectionSettingsReader()
  const off = read({})
  assert.equal(off.radianceCache, true)
  assert.equal(
    read({ reflectionRadianceCache: false }).radianceCache,
    false,
    'the reference’s: off',
  )
  assert.deepEqual(
    [
      off.radianceCacheMinRoughness,
      off.radianceCacheMaxRoughness,
      off.radianceCacheFade,
      off.radianceCacheRadiusScale,
    ],
    [0.2, 0.35, 0.05, 10],
  )
  assert.deepEqual([off.radianceCacheMaxDistance, off.radianceCacheMinDistance], [50, 10])
  assert.equal(off.radianceCacheStochastic, true)
  assert.equal(read({ reflectionRadianceCache: true }).radianceCache, true)
  assert.equal(
    read({ screenProbeRadianceCache: false }).radianceCache,
    false,
    'by default, none where the screen probes keep no cache',
  )
  assert.equal(
    read({ reflectionRadianceCache: true, screenProbeRadianceCache: false }).radianceCache,
    false,
  )
})

test('the cache, on by default, leaves the far trace on: the rays that read it cast none, which the trace tells ray by ray; the numbers are held as the reference holds them', () => {
  const read = createReflectionSettingsReader()
  assert.equal(read({}).distantTraces, true, 'on by default: a mirror’s ray never reads the cache')
  assert.equal(read({ reflectionRadianceCache: false }).distantTraces, true)
  const on = read({
    reflectionRadianceCache: true,
    reflectionRadianceCacheMinRoughness: 0.5,
    reflectionRadianceCacheMaxRoughness: 0.3,
    reflectionRadianceCacheMaxTraceDistance: 1e9,
    reflectionRadianceCacheMinTraceDistance: 1e9,
  })
  assert.equal(on.distantTraces, true)
  assert.equal(on.radianceCacheMaxRoughness, 0.5, 'not under the roughness it begins at')
  assert.equal(on.radianceCacheMaxDistance, 200, 'not past the view’s longest ray')
  assert.equal(on.radianceCacheMinDistance, 200, 'not past the longest')
})

test('the program has the two kernels and no backtick', () => {
  for (const entry of ['fn cacheLimits(', 'fn cacheReads('])
    assert.ok(PROGRAM.includes(entry), entry)
  const code = PROGRAM.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
  assert.ok(!code.includes('`'))
})

test('the stochastic read keeps the one probe the weights name at a half, and gives it the whole weight', () => {
  const cacheNow = (alpha: number[]) => ({ corner: [1, 2, 3, 4, 5, 6, 7, 8], alpha })
  const pick = (alpha: number[], random: number) => {
    const now = cacheNow(alpha)
    shaderRun<{ reflectionStochasticProbe: (r: number) => void }>(
      PROGRAM,
      ['reflectionStochasticProbe'],
      {
        cacheNow: now,
      },
    ).reflectionStochasticProbe(random)
    return now
  }
  const middle = pick([0.5, 0.5, 0.5], 0.5)
  assert.deepEqual(
    middle.corner,
    [0, 0, 0, 4, 0, 0, 0, 0],
    'eight equal shares reach a half at the fourth corner',
  )
  assert.deepEqual(middle.alpha, [1, 1, 0])
  assert.deepEqual(
    pick([0, 0, 0], 0.5).corner,
    [1, 0, 0, 0, 0, 0, 0, 0],
    'a point on a probe takes it',
  )
})

test('the reads kernel copies the screen probes’ parameters to the thread before it reads the cache', () => {
  assert.match(PROGRAM, /var<uniform> spBase:ScreenProbeParams/)
  assert.match(PROGRAM, /var<private> sp:ScreenProbeParams/)
  assert.match(PROGRAM, /fn cacheReadsTexel\(g:vec2u\)\{\n sp=spBase;/)
})

test('a reflection’s ray reads each probe through the sphere of the reflections’ own scale, the setting’s, not the screen probes’ (#1598)', () => {
  // The scale is written to the view (`ReflectionView.cache.w`) and was read nowhere: the reads went through the screen probes' sphere.
  const body = PROGRAM.slice(PROGRAM.indexOf('fn cacheReadsTexel(')).split('\n}')[0]!
  const scaled = body.indexOf('sp.cache.x=reflectionView.cache.w;')
  assert.ok(scaled > body.indexOf('sp=spBase;'), 'after the copy of the screen probes’ parameters')
  assert.ok(scaled < body.indexOf('spFarOf('), 'before the read')
  // A translucent surface's reflection reads the cache so too.
  const forward = wgslSource(translucentReflectionWgsl(1, WORD_LIGHT_FORMAT))
  const read = forward.slice(forward.indexOf('sp=spBase;'))
  const at = read.indexOf('sp.cache.x=reflectionView.cache.w;')
  assert.ok(
    at > 0 && at < read.indexOf('spCacheGatherFacing('),
    'the translucent read, before it gathers',
  )
})
