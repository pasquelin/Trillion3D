// The reflections' probe cache: the settings it resolves to, the program of its two kernels, and the probe its stochastic read draws.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { createReflectionSettingsReader } from '../settings.ts'
import { WORD_LIGHT_FORMAT } from '../../../gpu/core/lightAtlasFormat.ts'
import { probeCacheProgram } from './wgsl.ts'
import { translucentReflectionWgsl } from '../translucentWgsl.ts'
import { wgslSource } from '../../../../../math/src/wgsl/source.fixture.ts'

const PROGRAM = probeCacheProgram(WORD_LIGHT_FORMAT)

test('the cache is on by default, a declared deviation, and on only where the view probes keep a cache', () => {
  const read = createReflectionSettingsReader()
  const off = read({})
  assert.equal(off.probeCache, true)
  assert.equal(read({ reflectionProbeCache: false }).probeCache, false, 'off')
  assert.deepEqual(
    [
      off.probeCacheMinRoughness,
      off.probeCacheMaxRoughness,
      off.probeCacheFade,
      off.probeCacheRadiusScale,
    ],
    [0.2, 0.35, 0.05, 10],
  )
  assert.deepEqual([off.probeCacheMaxDistance, off.probeCacheMinDistance], [50, 10])
  assert.equal(off.probeCacheStochastic, true)
  assert.equal(read({ reflectionProbeCache: true }).probeCache, true)
  assert.equal(
    read({ viewProbeCache: false }).probeCache,
    false,
    'by default, none where the view probes keep no cache',
  )
  assert.equal(read({ reflectionProbeCache: true, viewProbeCache: false }).probeCache, false)
})

test('the cache, on by default, leaves the far trace on: the rays that read it cast none, which the trace tells ray by ray', () => {
  const read = createReflectionSettingsReader()
  assert.equal(read({}).distantTraces, true, 'on by default: a mirror’s ray never reads the cache')
  assert.equal(read({ reflectionProbeCache: false }).distantTraces, true)
  const on = read({
    reflectionProbeCache: true,
    reflectionProbeCacheMinRoughness: 0.5,
    reflectionProbeCacheMaxRoughness: 0.3,
    reflectionProbeCacheMaxTraceDistance: 1e9,
    reflectionProbeCacheMinTraceDistance: 1e9,
  })
  assert.equal(on.distantTraces, true)
  assert.equal(on.probeCacheMaxRoughness, 0.5, 'not under the roughness it begins at')
  assert.equal(on.probeCacheMaxDistance, 200, 'not past the view’s longest ray')
  assert.equal(on.probeCacheMinDistance, 200, 'not past the longest')
})

test("the cache's program holds its two kernels, no backtick, and copies the view probes' parameters before it reads", () => {
  // the program has the two kernels and no backtick
  {
    for (const entry of ['fn cacheLimits(', 'fn cacheReads('])
      assert.ok(PROGRAM.includes(entry), entry)
    const code = PROGRAM.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
    assert.ok(!code.includes('`'))
  }
  // the reads kernel copies the view probes’ parameters to the thread before it reads the cache
  {
    assert.match(PROGRAM, /var<uniform> spBase:ViewProbeParams/)
    assert.match(PROGRAM, /var<private> sp:ViewProbeParams/)
    assert.match(PROGRAM, /fn cacheReadsTexel\(g:vec2u\)\{\n sp=spBase;/)
  }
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

test('a reflection’s ray reads each probe through the sphere of the reflections’ own scale, the setting’s, not the view probes’ (#1598)', () => {
  // The scale is written to the view (`ReflectionView.cache.w`) and was read nowhere: the reads went through the view probes' sphere.
  const body = PROGRAM.slice(PROGRAM.indexOf('fn cacheReadsTexel(')).split('\n}')[0]!
  const scaled = body.indexOf('sp.cache.x=reflectionView.cache.w;')
  assert.ok(scaled > body.indexOf('sp=spBase;'), 'after the copy of the view probes’ parameters')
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
