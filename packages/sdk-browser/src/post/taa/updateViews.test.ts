// What the history update's diagnostic views show (`resolveWgsl.ts`), run in JavaScript from the
// shipped text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { taaResolveShader } from './resolveWgsl.ts'

const UPDATE = wgslSource(taaResolveShader())
const { rejectionShown, validityShown } = shaderRun<{
  rejectionShown: (kept: number, magnified: number, offScreen: boolean) => number[]
  validityShown: (validity: number, dropBound: number, imageBound: number) => number[]
}>(UPDATE, ['rejectionShown', 'validityShown'], {})

const close = (actual: number[], expected: number[], what: string) =>
  assert.deepEqual(
    actual.map((v) => +v.toFixed(6)),
    expected.map((v) => +v.toFixed(6)),
    what,
  )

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

// The validity view tells what holds a validity down: the drop the shading rejection's clamp
// measure takes (green), or what the history may weigh against the image — the rejection's and
// the magnification's share times the image's weight, the speed's clamp — (blue); both whole while
// the validity stays low, the history read itself.
test('the validity view shows the validity in red, the drop’s bound in green, the image’s bound in blue', () => {
  close(validityShown(1, 1, 1), [1, 1, 1], 'whole: white')
  close(validityShown(0.2, 0.125, 1), [0.2, 0.125, 1], 'the drop')
  close(validityShown(0.3, 1, 0.25), [0.3, 1, 0.25], 'the image’s bound')
  close(validityShown(0.4, 1.7, 9), [0.4, 1, 1], 'bounds past one history held at one')
  // The bounds are the update's own terms, read in the view's branch alone.
  assert.match(
    UPDATE,
    /else if\(shown==3u\)\{color=vec4f\(validityShown\(validity,1\.0-f32\(rejectedValidityDrop\(\)\)\*validityDrop,min\(max\(1\.0-f32\(movingValidityDrop\(\)\)\*saturate\(speed\*f32\(movingSpeedInverse\(\)\)\),stable\),select\(coarseCurrent,currentWeight,currentWeight>0\.0\)\*prevMultiplier\(minRejection\)\)\),1\.0\);\}/,
  )
  assert.match(
    UPDATE,
    /let held=min\(past\.tag\.r,1\.0-f32\(rejectedValidityDrop\(\)\)\*validityDrop\);/,
  )
  assert.match(
    UPDATE,
    /var prevWeight=min\(select\(coarseCurrent,currentWeight,currentWeight>0\.0\)\*prevMultiplier\(minRejection\),held\*reach\);/,
  )
})
