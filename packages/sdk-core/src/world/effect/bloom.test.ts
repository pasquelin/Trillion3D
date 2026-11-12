// A bloom's settings: the reference's defaults, and each refused by the rule its member reads,
// the refusal naming its path — the glow's own (`bloom.intensity`), the convolution's
// (`bloom.convolution.intensity`), the dirt mask's (`bloom.dirtMask.intensity`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { effect } from './index.ts'

test('bloom takes its defaults and refuses a value outside its range', () => {
  const bloom = effect.bloom()
  assert.deepEqual([bloom.intensity, bloom.threshold, bloom.sizeScale], [0.675, -1, 4], 'defaults')
  assert.deepEqual(
    bloom.levels.map(({ size }) => size),
    [0.3, 1, 2, 10, 30, 64],
  )
  assert.deepEqual(
    bloom.levels.map(({ tint }) => tint[0]),
    [0.3465, 0.138, 0.1176, 0.066, 0.066, 0.061],
  )
  assert.equal(bloom.stage, 'before-tone-mapping')
  assert.equal(effect.bloom({ intensity: 1, sizeScale: 3 }).sizeScale, 3)
  const atLeast = (field: string, least: number) =>
    new RegExp(`^TypeError: bloom\\.${field}: must be a finite number of at least ${least}, got`)
  assert.throws(() => effect.bloom({ intensity: -1 }), atLeast('intensity', 0))
  assert.throws(() => (bloom.intensity = -1), atLeast('intensity', 0))
  // A member's write is checked as a write by name checks it: a number's kind before its rule.
  assert.throws(
    () => (bloom.intensity = Number.NaN),
    /^TypeError: bloom\.intensity: must be a finite number, got NaN$/,
  )
  assert.throws(() => (bloom.threshold = -2), atLeast('threshold', -1))
  assert.throws(() => (bloom.sizeScale = -0.5), atLeast('sizeScale', 0))
  // Its options are checked as a write by name checks them: a number's kind before its rule.
  assert.throws(
    () => effect.bloom({ sizeScale: Infinity }),
    /^TypeError: bloom\.sizeScale: must be a finite number, got Infinity$/,
  )
  assert.deepEqual([bloom.intensity, bloom.threshold, bloom.sizeScale], [0.675, -1, 4], 'kept')
  assert.throws(() => effect.bloom({ levels: [{ size: -1 }] }), /BLOOM_SIZE:0/)
  assert.throws(() => effect.bloom({ levels: [{}, {}, { tint: [1, -1, 1] }] }), /BLOOM_TINT:2/)
  assert.throws(() => effect.bloom({ levels: new Array(7).fill({}) }), /at most 6 levels/)
})

test('the bloom has two methods, a convolution and a dirt mask, off by the reference’s defaults', () => {
  const bloom = effect.bloom()
  assert.deepEqual([bloom.method, bloom.gaussianIntensity], ['gaussian', 1])
  const { convolution, dirtMask } = bloom
  assert.deepEqual(
    [convolution.intensity, convolution.scatterDispersion, convolution.size, convolution.kernel],
    [1, 1, 1, undefined],
  )
  assert.deepEqual(
    [convolution.preFilterMin, convolution.preFilterMax, convolution.preFilterMult],
    [7, 15000, 15],
  )
  assert.equal(convolution.bufferScale, 0.133)
  assert.deepEqual(
    [dirtMask.image, dirtMask.intensity, [...dirtMask.tint]],
    [undefined, 0, [0.5, 0.5, 0.5]],
  )
  assert.throws(
    () => effect.bloom({ method: 'fft' as never }),
    /^TypeError: bloom\.method: must be one of 'gaussian', 'convolution', got fft$/,
  )
  assert.throws(
    () => effect.bloom({ gaussianIntensity: -1 }),
    /^TypeError: bloom\.gaussianIntensity: /,
  )
  assert.throws(
    () => effect.bloom({ convolution: { intensity: -1 } }),
    /^TypeError: bloom\.convolution\.intensity: must be/,
  )
  assert.throws(
    () => effect.bloom({ dirtMask: { intensity: -1 } }),
    /^TypeError: bloom\.dirtMask\.intensity: must be/,
  )
  assert.throws(() => effect.bloom({ dirtMask: { tint: [1, 2] as never } }), /BLOOM_DIRT_TINT/)
  assert.throws(
    () => effect.bloom({ dirtMask: { image: { width: 0, height: 4 } } }),
    /dirtMask.image/,
  )
  const wrong = { width: 2, height: 2, pixels: new Float32Array(3) }
  assert.throws(() => effect.bloom({ convolution: { kernel: wrong } }), /pixels a Float32Array/)
})

test('an option of none is the default, the parts of a bloom no write by name takes too', () => {
  const none = null as never
  const bloom = effect.bloom({ intensity: none, levels: none, convolution: none, dirtMask: none })
  const bare = effect.bloom()
  assert.equal(bloom.intensity, bare.intensity)
  assert.deepEqual(bloom.levels, bare.levels)
  assert.deepEqual([bloom.convolution, bloom.dirtMask], [bare.convolution, bare.dirtMask])
  const outline = effect.outline({ objects: none, thickness: none, color: none })
  assert.deepEqual([outline.objects, outline.thickness], [[], effect.outline().thickness])
})

test('a write holds its one field, the others kept as they are; the rule across fields read again', () => {
  const bloom = effect.bloom()
  const { levels, convolution, dirtMask } = bloom
  bloom.intensity = 2
  bloom.threshold = 0.5
  assert.deepEqual([bloom.intensity, bloom.threshold], [2, 0.5])
  assert.ok(
    bloom.levels === levels && bloom.convolution === convolution && bloom.dirtMask === dirtMask,
    'the levels, the convolution and the dirt mask never resolved again',
  )
  assert.throws(() => (bloom.method = 'convolution'), /convolution\.kernel/)
  assert.equal(bloom.method, 'gaussian', 'a refused method changes nothing')
})
