// The share of a pixel's light that moves, as the histories kept beside its light read it (`commonWgsl.ts`, `spFastAmount`): what
// cuts the short-range occlusion's count where no clamp holds it, and the short-range illumination's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { integrateShader } from '../../modules/bounce/kit.fixture.ts'

const code = integrateShader(1, 1, 0, [4, 2], false, false, 1, true)
/** The motion parameters: a speed past half a hundredth of the depth moves, an inverse fraction of ten, the fast update at most nine tenths. */
const MOTION = [0.005, 10, 0.9, 0]

test('the fast update’s amount: a fifth of the share for nothing, up to its most', () => {
  const { spFastAmount } = shaderRun<{ spFastAmount: (moving: number) => number }>(
    code,
    ['spFastAmount'],
    {
      sp: { motion: MOTION },
    },
  )
  assert.deepEqual([0, 0.015, 0.02].map(spFastAmount), [0, 0, 0], 'none up to a fiftieth')
  assert.ok(Math.abs(spFastAmount(0.05) - 0.375) < 1e-9)
  assert.equal(spFastAmount(0.5), 0.9, 'held to its most')
  const off = shaderRun<{ spFastAmount: (moving: number) => number }>(code, ['spFastAmount'], {
    sp: { motion: [0.005, 10, 0, 0] },
  })
  assert.equal(off.spFastAmount(0.5), 0, 'none where the fast update is off')
})
