// The tessellation's domain WGSL (displacement fade, displaced point, map level) run on the shader kit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../materials/texture/shaderRunMatrix.fixture.ts'
import { wgslBlock } from '../../../math/src/wgsl/decl.ts'
import { domainWgsl as D } from '../modules/displacement/kit.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../math/src/matrix/matrix4.ts'

type Domain = {
  pointDisplacement(
    point: object,
    height: number,
    scale: number[],
    fade: number[],
    shadow: boolean,
  ): number
  fadeLine(...args: unknown[]): number[]
  displacedClip(
    point: object,
    height: number,
    scale: number[],
    fade: number[],
    viewProj: object,
  ): number[]
  uvDerivative(...args: unknown[]): number
  setDensity(low: number[], high: number[], scale: number, set: number): number
}
const domainRun = () =>
  shaderRun<Domain>(
    wgslBlock(
      'domainTest',
      [D.fadeLine, D.pointDisplacement, D.displacedClip, D.setDensity, D.uvDerivative],
      '',
    ),
    ['fadeLine', 'pointDisplacement', 'displacedClip', 'setDensity', 'uvDerivative'],
    {},
  )

test('a displacement fades along the depth between the sizes in pixels it is whole at and gone at', () => {
  const run = domainRun()
  // Magnitude 1, centre 0.5, whole at 4 pixels, gone at 2; the displacement spans 0.5 each way, the
  // object's scale 1, a pixel an edge (`edgesPerPixel` 1), the view 1000 pixels per unit at depth one.
  const record = [1, 0.5, 4, 2],
    bounds = [-0.5, 0.5, 2]
  const [slope, offset] = run.fadeLine(record, bounds, 1, 1000, 1, true)
  // Whole at 500 / 4 = 125, gone at 500 / 2 = 250: a line in the depth, saturated by the point.
  assert.ok(Math.abs(slope! * 125 + offset! - 1) < 1e-9 && Math.abs(slope! * 250 + offset!) < 1e-9)
  // Orthographic, where the depth is one: the amount there, the same everywhere (whole at 3 / 4,
  // gone at 3 / 2: at depth one, two thirds).
  const [still, amount] = run.fadeLine(record, bounds, 1, 6, 1, false)
  assert.ok(still === 0 && Math.abs(amount! - 2 / 3) < 1e-9)
  // A displacement that never fades is whole in both.
  assert.deepEqual(run.fadeLine([1, 0.5, 0, 0], bounds, 1, 1000, 1, true), [0, 1])
  assert.deepEqual(run.fadeLine([1, 0.5, 0, 0], bounds, 1, 1000, 1, false), [0, 1])
})

test('a point is pushed along its normal by the height over the centre times the magnitude, as much as the fade lets', () => {
  const run = domainRun()
  // A normal of length 2: the world is scaled twice.
  const point = { world: [0, 0, 0], normal: [0, 0, 2], uv: [0, 0], clip: [0, 0, 0, 10] }
  const identity = new Mat(Array.from(IDENTITY_MATRIX4))
  const clip = (height: number, fade: number[]) =>
    run.displacedClip(point, height, [2, 0.25, 0, 0], fade, identity)
  // (1 - 0.25) * 2 = 1.5 along it.
  assert.deepEqual(clip(1, [0, 1]), [0, 0, 3, 1])
  // Below the centre it goes in; the map's height is held to its range.
  assert.deepEqual(clip(0, [0, 1]), [0, 0, -1, 1])
  assert.deepEqual(clip(7, [0, 1]), [0, 0, 3, 1])
  // Faded by a half at its depth (w = 10): half of it.
  assert.deepEqual(clip(1, [-0.05, 1]), [0, 0, 1.5, 1])
})

test('in a shadow map a point the fade has not left whole takes the least displacement, not the faded one', () => {
  const run = domainRun()
  const point = { world: [0, 0, 0], normal: [0, 0, 1], uv: [0, 0], clip: [0, 0, 0, 10] }
  const record = [2, 0.25, 0, 0]
  // Whole (a fade of one at its depth): the height's own, in the image and in the shadow map.
  assert.equal(run.pointDisplacement(point, 1, record, [0, 1], false), 1.5)
  assert.equal(run.pointDisplacement(point, 1, record, [0, 1], true), 1.5)
  // Faded by a half at its depth (w = 10): the image halves it; the shadow map takes the least
  // displacement, -center * magnitude, whatever the height says — it does not shadow itself where
  // it fades out.
  assert.equal(run.pointDisplacement(point, 1, record, [-0.05, 1], false), 0.75)
  assert.equal(run.pointDisplacement(point, 1, record, [-0.05, 1], true), -0.5)
  assert.equal(run.pointDisplacement(point, 0, record, [-0.05, 1], true), -0.5)
})

test('the map is read at the level a micro-triangle’s edge asks, from the material’s density of the coordinate', () => {
  const run = domainRun()
  // The coordinate moves depth / (object units a unit covers * pixels per unit * rate): farther,
  // more per edge. The units a unit covers are the material's density at the object's scale, so two
  // triangles of one material, however they are stretched, ask the same level of the map.
  assert.equal(run.uvDerivative(8, 2, 100, 0.5, true), 8 / (2 * 100 * 0.5))
  assert.equal(run.uvDerivative(8, 2, 100, 0.5, false), 1 / (2 * 100 * 0.5))
  assert.equal(run.uvDerivative(8, 4, 100, 0.5, true), run.uvDerivative(8, 2, 100, 0.5, true) / 2)
  // The density of each set at the object's scale; a set the compiler measured none of reads 1.
  assert.deepEqual(
    [0, 1, 2, 3, 4, 5, 6, 7].map((set) => run.setDensity([2, 0, 0.5, 8], [0, 4, 0, 1], 3, set)),
    [6, 3, 1.5, 24, 3, 12, 3, 3],
  )
})
