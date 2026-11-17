// The normal bias length has one rule (`pagedShadowNormalOffsetLength`, `constants.ts`), read by the
// projection (opaque shadows) and by the lighting that reads a shadow map (translucent casters,
// blended surfaces, water). The projection's call is the expression it held before, operation for
// operation, so its bits are as they were; the lighting's call, which held the tangent where the
// projection holds its inverse, now divides by the inverse of the tangent: the same length to within
// two units of the last place of an f32 (the run here is in doubles, the tangent's inverse rounded
// to an f32 as the shader holds it), never more. The two former expressions are the class-1 proofs
// of the rewrite into one rule (no image moves), and stay as its guard.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from './constants.ts'
import { wgslConstants } from '../../../materials/texture/shaderRule.fixture.ts'
import { halton } from '../../../../../math/src/sequence/halton.ts'
import { singleUlp } from '../../../../../math/src/float/ulp.fixture.ts'

const source = wgslModule(PAGED_SHADOW_CONSTANTS_WGSL)
const { pagedShadowNormalOffsetLength } = shaderRun<{
  pagedShadowNormalOffsetLength: (bias: number, distance: number, inverseTangent: number) => number
}>(source, ['pagedShadowNormalOffsetLength'], {})
const floor = wgslConstants(PAGED_SHADOW_CONSTANTS_WGSL).PAGED_SHADOW_NORMAL_OFFSET_FLOOR

/** The option's default, `shadowNormalBias`, in thousandths of the distance. */
const PAGED_SHADOW_NORMAL_BIAS = 0.5 / 1000

test('class 1 of the one rule: the projection’s length is its former expression, operation for operation', () => {
  for (let i = 1; i <= 2000; i++) {
    const distance = Math.fround(2 ** (halton(i, 2) * 20 - 6)),
      inverseTangent = Math.fround(0.2 + halton(i, 3) * 6)
    const former = Math.max(floor, (PAGED_SHADOW_NORMAL_BIAS * distance) / inverseTangent)
    assert.equal(
      pagedShadowNormalOffsetLength(PAGED_SHADOW_NORMAL_BIAS, distance, inverseTangent),
      former,
    )
  }
})

test('an orthographic view’s length is the bias times its distance along the view axis, the floor under it', () => {
  for (let i = 1; i <= 500; i++) {
    const distance = Math.fround(2 ** (halton(i, 2) * 20 - 6))
    const expected = Math.max(floor, PAGED_SHADOW_NORMAL_BIAS * distance)
    assert.equal(pagedShadowNormalOffsetLength(PAGED_SHADOW_NORMAL_BIAS, distance, 1), expected)
  }
  assert.equal(pagedShadowNormalOffsetLength(PAGED_SHADOW_NORMAL_BIAS, 0, 1), floor)
})

test('class 1 of the one rule: the lighting’s length is its former product to within two units of the last place', () => {
  for (let i = 1; i <= 2000; i++) {
    const distance = Math.fround(2 ** (halton(i, 2) * 20 - 6)),
      tangent = Math.fround(0.05 + halton(i, 3) * 4)
    const former = Math.max(floor, PAGED_SHADOW_NORMAL_BIAS * distance * tangent)
    const now = pagedShadowNormalOffsetLength(
      PAGED_SHADOW_NORMAL_BIAS,
      distance,
      Math.fround(1 / tangent),
    )
    if (former > floor)
      assert.ok(Math.abs(now - former) <= 2 * singleUlp(former), `${now} for ${former}`)
  }
})
