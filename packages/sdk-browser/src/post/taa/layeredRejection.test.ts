// What the shading rejection does where the layers over a texel drew a motion apart from the one its
// history follows (`layeredInput`, `layeredLift`, `rejectionWgsl.ts`), run in JavaScript from the
// shipped text: the layers' light read sharp by the share of the colour they add, the clamp lifted no
// further than that share's complement; nothing changed where the share is none.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'

type Run = {
  layeredInput: (held: number[], composed: number[], share: number, most: number) => number[]
  layeredLift: (lift: number, share: number) => number
}
const run = shaderRun<Run>(rejectShadingShader('rgba8unorm'), ['layeredInput', 'layeredLift'], {})
const close = (actual: number[], expected: number[], what: string) =>
  assert.deepEqual(
    actual.map((v) => +v.toFixed(7)),
    expected.map((v) => +v.toFixed(7)),
    what,
  )

test('with no share of the layers astray, the input and the lift are as they were, bit for bit', () => {
  const held = [0.1234567, 0.7654321, 0.5]
  assert.deepEqual(run.layeredInput(held, [0.9, 0.1, 0.3], 0, 64), held)
  for (const lift of [0, 0.3, 1]) assert.equal(run.layeredLift(lift, 0), lift)
})

test("the layers' light is read sharp by the share of the colour they add", () => {
  const held = [0.2, 0.2, 0.2],
    composed = [0.6, 0.2, 1]
  close(run.layeredInput(held, composed, 1, 64), composed, 'the whole colour theirs')
  close(run.layeredInput(held, composed, 0.25, 64), [0.3, 0.2, 0.4], 'a quarter')
  close(run.layeredInput(held, [80, 0.2, 0.2], 1, 64), [64, 0.2, 0.2], 'held below the bound')
})

test('the clamp is lifted no further than the complement of that share', () => {
  assert.equal(run.layeredLift(0.9, 0.25), 0.75)
  assert.equal(run.layeredLift(0.5, 0.25), 0.5, 'a lift under it stays')
  assert.equal(run.layeredLift(1, 1), 0, 'a layer holding the whole colour lifts none')
})

test('the rejection reads them where the layers drew a motion apart, its histories along the vector followed', () => {
  for (const half of [false, true]) {
    const text = wgslSource(rejectShadingShader('rgba8unorm', half))
    assert.match(text, /let followed=followedVector\(closest\[r\]\);/)
    assert.match(text, /back\[r\]=historyPlace\(c,followed\.vector\);apart\[r\]=followed\.astray;/)
    assert.match(text, /if\(apart\[r\]&&!isAnimated\(word\[r\]\)\)\{astray\[r\]=/)
    assert.match(text, /input\[r\]=select\(held,layeredInput\(held,composed\[r\],astray\[r\],most\),astray\[r\]>0\.0\);/)
    assert.match(text, /let lift=layeredLift\(select\(/)
  }
})
