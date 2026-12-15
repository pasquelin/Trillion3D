// The fine grass laid by a step (`layWgsl.ts`): the shipped text run as the shaders run it
// (`shaderRun`) against the cover's own twin (`fineLit`) and the field's (`pushBend`), and the
// blend the pass lays it by (`layPass.ts`) — toward the laid grass at a fresh step, the surface
// left bit for bit once the wake has stood back up.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../../../materials/texture/shaderRun.fixture.ts'
import { createCoverValues, fineLit, writeCoverColour } from '../groundCover.ts'
import { blades } from './bladesFrame.fixture.ts'
import { bladeLeafArea, bladeTrample } from './blade.ts'
import { grassLaySharesWgsl, LAID_HEIGHT, LAID_ROUGHNESS } from './layWgsl.ts'
import { pushBend } from './pushField.fixture.ts'
import { PUSH_LIFE_SECONDS } from './pushWgsl.ts'

type V2 = [number, number]
type V4 = [number, number, number, number]

const shader = shaderRun<{
  grassFineShade(leaf: number, w: number, mu: number): number
  grassLayShares(push: V2, trample: V4, cover: V4, w: number): V2
}>(wgslModule(grassLaySharesWgsl), ['grassFineShade', 'grassLayShares'], {})

/** The variety's wake, as the pass's uniform holds it (`bladeTrample`). */
function trampleOf(variety = blades) {
  const f = new Float32Array(4)
  bladeTrample(f, 0, variety.blades)
  return [...f] as V4
}
/** The variety's cover, as the pass's uniform holds it. */
const coverOf = (variety = blades): V4 => [
  variety.groundCover,
  bladeLeafArea(variety),
  variety.allowedDensityRange[0],
  variety.allowedDensityRange[1],
]
/** A push of a step `age` seconds old (`pushDeposit`'s clock), at full strength along x. */
const pushAged = (age: number): V2 => [1 - age / PUSH_LIFE_SECONDS, 0]

/** `grassLayShares`' twin: the cover's fine grass (`fineLit`) and the field's bend (`pushBend`). */
function sharesTwin(push: V2, trample: V4, cover: V4, w: number): V2 {
  if (!(w > cover[2] && cover[3] >= w)) return [0, 0]
  const b = Math.min(Math.hypot(...pushBend(push, trample)), 1),
    f = Math.min(cover[0] * w, 1 - 1e-6)
  if (!(b > 0) || !(f > 0)) return [0, 0]
  const values = createCoverValues()
  values.reach[3] = cover[1]
  const mu = -Math.log(1 - f)
  return [f * (1 - fineLit(values, w, mu) / mu) * b, f * b]
}

/** The pass's blend (`layPass.ts`), in float32 as the target holds it: the colour `C · (1 + k·b)
 *  + k·a`, the roughness toward the laid one by its share. */
function blend(colour: readonly number[], rough: number, shares: V2, laid: readonly number[]) {
  const f = Math.fround
  const [k, r] = shares
  return {
    colour: colour.map((c, i) => f(f(c * f(1 + f(k * laid[3]!))) + f(k * laid[i]!))),
    roughness: f(f(r * laid[4]!) + f(rough * f(1 - r))),
  }
}

test("the shader's shade of the fine grass is the cover's, `fineLit / μ`", () => {
  const values = createCoverValues()
  for (const leaf of [0.5, 2, 6])
    for (const w of [0.2, 0.6, 1])
      for (const g of [0.3, 0.85, 0.99]) {
        values.reach[3] = leaf
        const mu = -Math.log(1 - g * w)
        const got = shader.grassFineShade(leaf, w, mu),
          want = fineLit(values, w, mu) / mu
        assert.ok(Math.abs(got - want) <= 1e-6, `${got} ≠ ${want} at ${leaf}, ${w}, ${g}`)
      }
})

test('the shader lays the shares its twin does, at every age of a step and weight', () => {
  const trample = trampleOf(),
    cover = coverOf()
  for (let age = 0; age <= PUSH_LIFE_SECONDS; age += 0.25)
    for (const w of [0, 0.3, 1]) {
      const push = pushAged(age)
      const got = shader.grassLayShares(push, trample, cover, w),
        want = sharesTwin(push, trample, cover, w)
      assert.ok(
        Math.abs(got[0] - want[0]) <= 1e-6 && Math.abs(got[1] - want[1]) <= 1e-6,
        `${got} ≠ ${want} at ${age} s, ${w}`,
      )
    }
})

test('a fresh full step lays the fine grass: lighter, toward the laid grass, smoother; stood up after trampleHold + trampleDuration, the surface bit for bit', () => {
  const trample = trampleOf(),
    cover = coverOf()
  const laid = new Float64Array(5)
  writeCoverColour(blades, laid, 0, LAID_HEIGHT)
  laid[4] = LAID_ROUGHNESS * blades.blades.roughness
  // The covered ground of a meadow, as the graph leaves it, in float32.
  const colour = [0.035, 0.06, 0.018].map(Math.fround),
    rough = Math.fround(0.68)
  const fresh = shader.grassLayShares(pushAged(0), trample, cover, 1)
  assert.ok(fresh[0] > 0.05 && fresh[1] > 0.5, `laid by ${fresh}`)
  const now = blend(colour, rough, fresh, laid)
  const toward = (c: readonly number[]) =>
    Math.hypot(...c.map((v, i) => v - (laid[i]! + laid[3]! * colour[i]!)))
  assert.ok(toward(now.colour) < toward(colour), 'nearer the laid grass')
  for (let i = 0; i < 3; i++) assert.ok(now.colour[i]! > colour[i]!, `lighter in ${i}`)
  assert.ok(now.roughness < rough, 'smoother')
  // The wake stands back up by `trampleHold + trampleDuration` (the stiffness shortens it).
  const { trampleHold, trampleDuration } = blades.blades
  for (const age of [trample[1], trampleHold + trampleDuration]) {
    const shares = shader.grassLayShares(pushAged(age), trample, cover, 1)
    assert.deepEqual(shares, [0, 0], `nothing laid at ${age} s`)
    const left = blend(colour, rough, shares, laid)
    assert.deepEqual(left.colour, colour, 'the colour bit for bit')
    assert.equal(left.roughness, rough, 'the roughness bit for bit')
  }
  // No push, no fine grass, a weight it grows none at: nothing laid.
  assert.deepEqual(shader.grassLayShares([0, 0], trample, cover, 1), [0, 0])
  assert.deepEqual(
    shader.grassLayShares(pushAged(0), trample, [0, ...cover.slice(1)] as V4, 1),
    [0, 0],
  )
  assert.deepEqual(shader.grassLayShares(pushAged(0), trample, cover, 0), [0, 0])
})
