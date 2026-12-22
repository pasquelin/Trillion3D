// The penumbra of a straight edge on surfaces that lean from the eye and the sun (`penumbraWgsl.ts`), held to the exact one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { unit, type Vec3 } from '../../../../../../math/src/vector/vectorTuple.ts'
import { mean, penumbraError } from './penumbra.fixture.ts'

// A ground seen from a person's height, under a low sun: the disk is a thin ellipse in the screen. Read over a circle, most
// of what is read is off it and weighs nothing.
test('on a surface leaning from the eye and the sun, the shadow spreads over the disk’s own ellipse', () => {
  const errors: number[] = []
  // Leaning up, then along a diagonal of the screen, whose ellipse a mirrored axis would lay across.
  const leans: [Vec3, number[]][] = [
    [unit([0, 1, 1]), [0, 1, -1.8]],
    [unit([0, 1, 0.4]), [0, 1, -1.8]],
    [unit([0.7, 0.7, 0.5]), [0, 1]],
  ]
  for (const [normal, sides] of leans)
    for (const side of sides)
      errors.push(penumbraError(4, 1.5, normal, unit([normal[0] + side, normal[1], normal[2]])))
  assert.ok(mean(errors) < 11, `${errors}`)
})
