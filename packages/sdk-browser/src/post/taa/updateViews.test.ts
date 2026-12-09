// What the history update's diagnostic views show (`resolveWgsl.ts`), run in JavaScript from the
// shipped text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { near } from '../../../../math/src/float/near.fixture.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { taaResolveShader } from './resolveWgsl.ts'

const UPDATE = wgslSource(taaResolveShader())
const { rejectionShown } = shaderRun<{
  rejectionShown: (kept: number, magnified: number, offScreen: boolean) => number[]
}>(UPDATE, ['rejectionShown'], {})

/** Asserts `actual` is `expected` to 6 decimals (`near`). */
const close = (actual: number[], expected: number[], what: string) =>
  near(actual, expected, what, 1e-6)

test('the rejection view shows the shading rejection in red and the magnification in green, the share the blend applies in blue', () => {
  close(rejectionShown(1, 1, false), [1, 1, 1], 'kept whole: white')
  // A still pixel the field magnifies (its history stretched to 1.5 times its pixels), its shading
  // unchanged: red whole.
  close(rejectionShown(1, 2 / 3, false), [1, 2 / 3, 2 / 3], 'magnified alone')
  close(rejectionShown(0.3, 1, false), [0.3, 1, 0.3], 'its shading rejected alone')
  close(rejectionShown(0.3, 0.5, false), [0.3, 0.5, 0.3], 'both')
  close(rejectionShown(1, 1, true), [0, 0, 0], 'off screen: black')
})

test('its blue is the share the blend applies, as the view showed it in grey; it changes no other image', () => {
  // The share the blend applies: the history's, `1 − minRejection`.
  assert.match(
    UPDATE,
    /let minRejection=select\(1\.0-min\(lowFrequency,upscale\),1\.0,offScreen\);/,
  )
  for (const [kept, magnified, offScreen] of [
    [0.25, 0.75, false],
    [0.9, 0.2, false],
    [0.6, 0.6, true],
  ] as const) {
    const minRejection = offScreen ? 1 : 1 - Math.min(kept, magnified)
    const applied = rejectionShown(kept, magnified, offScreen)[2]
    assert.equal(+applied.toFixed(6), +(1 - minRejection).toFixed(6))
  }
  // Called in the view's branch alone: the beauty and every other view are the text they were.
  assert.match(
    UPDATE,
    /else if\(shown==2u\)\{color=vec4f\(rejectionShown\(lowFrequency,upscale,offScreen\),1\.0\);\}/,
  )
  assert.equal(UPDATE.match(/rejectionShown\(/g)?.length, 2, 'its definition and the one call')
})
