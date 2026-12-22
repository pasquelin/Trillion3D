// The proof that a facing straight edge's penumbra is the exact one (`penumbraWgsl.ts`), run by a file for each width of the filtered edge.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean, penumbraError } from './penumbra.fixture.ts'

// The disk was read a quarter of its radius short, its rim softened inward alone.
export const facingProof = (ramp: number) =>
  test(`facing the eye and the sun, a straight edge ${ramp} wide has the exact penumbra within 7.5 255ths on average`, () => {
    const errors = [4, 5, 6, 7, 8].map((radius) => penumbraError(radius, ramp))
    assert.ok(mean(errors) < 7.5, `${errors}`)
  })
