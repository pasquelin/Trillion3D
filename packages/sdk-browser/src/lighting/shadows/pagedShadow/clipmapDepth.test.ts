// A clipmap sample's depth (`pagedShadowReadClipmapPage`, `pagedShadowClipmapTexelDepth`) multiplies by the inverse of its level's depth
// scale instead of dividing by it. The scale is 2^-k (`pagedShadowLevelToLevelOf`), k the
// level offset, so its inverse 2^k is exact, and x / 2^-k and x · 2^k are the same correctly
// rounded number — the exact one, short of overflow, where both are infinite. On the sample's own
// level the depth was (raw − 0) / 1: it is (raw − 0) · 1, raw itself. Run in f32 over raw depths and
// biases of every exponent the reversed-Z depth reaches, signed zeros among them.
import { pagedShadowProjectionSampleWgsl } from './projection/projectionSampleWgsl.ts'
import { fromF32Bits } from '../../../../../math/src/float/bits.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { functionsOf } from '../../../materials/texture/shaderRule.fixture.ts'
import { wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { lcgRandom } from '../../../../../math/src/sequence/random.ts'

test('the shipped reads multiply by the exact inverse of the level scale', () => {
  // The page sampling as a consumer reads it, its pool load the opaque resolve's (none read here).
  const code = pagedShadowProjectionSampleWgsl(
    wgslFn('pagedShadowPoolLoad', [], 'fn pagedShadowPoolLoad(t:vec2u,slice:u32)->u32{return 0u;}'),
  )
  const transform = functionsOf(code, ['pagedShadowLevelToLevelOf'])
  assert.match(
    transform,
    /r\.scale=select\(pow2FromExponent\(-levelOffset\),1\.0\/pow2FromExponent\(levelOffset\),levelOffset>=0\);/,
  )
  // Its inverse, carried to every read that takes a depth to a level (the filtered taps and the
  // transmission too): 1 / f32(2^m) for a scale 2^m, 2^k for a scale 1 / f32(2^k).
  assert.match(
    transform,
    /r\.depthInverse=select\(1\.0\/pow2FromExponent\(-levelOffset\),pow2FromExponent\(levelOffset\),levelOffset>=0\);/,
  )
  // `pow2FromExponent(n)` is 2^n for n in [-126, 127] (`libraryInteger.test.ts`), as `f32(1u << n)`
  // was for n in [0, 31]: a level gap is at most the sun's 16 (levels 6 to 22).
  for (let n = 0; n <= 31; n++) assert.equal(Math.fround((1 << n) >>> 0), 2 ** n, `1u << ${n}`)
  for (let k = -24; k <= 24; k++) {
    const scale = k < 0 ? Math.fround(2 ** -k) : Math.fround(1 / Math.fround(2 ** k)),
      inverse = k < 0 ? Math.fround(1 / Math.fround(2 ** -k)) : Math.fround(2 ** k)
    assert.equal(Math.fround(scale * inverse), 1, `offset ${k}`)
    assert.equal(Math.fround(1 / scale), inverse, `offset ${k}`)
  }
  // The texel's level (`pagedShadowClipmapTexel`) carries the inverse, its read multiplies by it.
  const texel = functionsOf(code, ['pagedShadowClipmapTexel'])
  assert.match(texel, /if\(levelGap>0u\)\{[^}]*r\.depthLevelInverse=t\.depthInverse;/)
  assert.match(
    functionsOf(code, ['pagedShadowClipmapTexelDepth']),
    /return \(raw-t\.depthLevelBias\)\*t\.depthLevelInverse;/,
  )
  assert.match(
    functionsOf(code, ['pagedShadowReadClipmapPage']),
    /r\.depth=pagedShadowClipmapTexelDepth\(t,pagedShadowPoolDepth\(t\.poolTexel\)\);/,
  )
  // `pagedShadowLevelToLevelOf` is called with the same positive offset, once for the texels of a page.
  assert.match(
    functionsOf(code, ['pagedShadowClipmapPage']),
    /pagedShadowLevelToLevelOf\(h,i32\(levelGap\)\)/,
  )
})

test('in f32, (raw − bias) / 2^-k is (raw − bias) · 2^k, and (raw − 0) / 1 is raw', () => {
  const next = lcgRandom(1563)
  const values = [0, -0, 1, 2 ** -24, 2 ** -126, 0.5]
  for (let i = 0; i < 200_000; i++) {
    const x = fromF32Bits(Math.floor(next() * 2 ** 32))
    if (Number.isFinite(x)) values.push(x)
  }
  let checked = 0
  for (const raw of values) {
    const own = Math.fround(Math.fround(raw - 0) / 1)
    assert.ok(
      Object.is(Math.fround(Math.fround(raw - 0) * 1), own) && Object.is(own, raw),
      `raw ${raw}`,
    )
    for (let k = 1; k <= 24; k++) {
      const bias = values[(checked * 7 + k) % values.length]
      const x = Math.fround(raw - bias)
      const scale = Math.fround(1 / Math.fround(2 ** k))
      assert.ok(
        Object.is(Math.fround(x * Math.fround(2 ** k)), Math.fround(x / scale)),
        `raw ${raw} bias ${bias} k ${k}`,
      )
      checked++
    }
  }
  assert.ok(checked > 4e6, `${checked} cases`)
})
