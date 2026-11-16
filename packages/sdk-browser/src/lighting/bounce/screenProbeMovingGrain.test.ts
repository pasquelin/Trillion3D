// Nothing drawn per pixel where the fast update cuts the history (`integrateWgsl.ts`, `spJitterOffset`, `spReadsFour`; `commonWgsl.ts`,
// `spFastAmount`; #1598): the jitter of the point a pixel reads its probes from, and the one probe the stochastic interpolation draws, are
// noise a history averages. Round a moving car the fast update cuts the road's history to a few images, and they showed as a grain that
// followed the car. There the jitter gives way as far as the fast update may run (none at its most), and the four probes are read; a pixel
// no moving probe stands round reads as before, bit for bit.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { integrateShader } from '../../modules/bounce/screen/integratePassWgsl.ts'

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

/** The offset the pixel (10, 8) on a plane facing the eye at a depth of 4 reads its probes from, its blue noise at the right edge of its
 *  range, the four uniform probes round it holding the shares `moving` of moving rays (corners (0, 0), (1, 0), (0, 1), (1, 1) of the tile). */
function offsetOf(moving: number[], motion = MOTION) {
  const probeMoving = new Array(16).fill(0)
  ;[0, 1, 4, 5].forEach((index, corner) => (probeMoving[index] = moving[corner]))
  const { spJitterOffset } = shaderRun<{ spJitterOffset: (...args: unknown[]) => number[] }>(
    code,
    ['spJitterOffset'],
    {
      sp: {
        size: [64, 64, 16, 0],
        grid: [4, 4, 4, 0],
        mode: [0, 0, 0, 0],
        motion,
        spatial: [0, 0, 1, 0],
        frames: [0, 0, 0, 0],
      },
      probeMoving,
      spTileJitter: () => [0, 0],
      blueNoiseVec2: () => [1, 0.5],
      hizOpaqueDepth: () => 0.25,
      worldAt: (at: number[], z: number) => [at[0]! * 0.01, at[1]! * 0.01, -1 / z],
    },
  )
  const s = {
    lit: true,
    P: [0.105, 0.085, -4],
    N: [0, 0, 1],
    z: 0.25,
    hair: false,
    foliage: false,
    backface: false,
  }
  return spJitterOffset([10, 8], s, 4)
}

test('the jitter gives way where the fast update may cut the history: as far as it may run, none at its most', () => {
  assert.deepEqual(offsetOf([0, 0, 0, 0]), [16, 0], 'no moving probe round it: a tile, as before')
  const half = offsetOf([0, 0.05, 0, 0])
  assert.ok(Math.abs(half[0]! - 16 * (1 - 0.375 / 0.9)) < 1e-9 && half[1] === 0, `${half}`)
  assert.deepEqual(offsetOf([0, 0, 0, 0.5]), [0, 0], 'at its most: none')
  assert.deepEqual(
    offsetOf([0.015, 0.015, 0.015, 0.015]),
    [16, 0],
    'under its threshold: as before',
  )
  assert.deepEqual(
    offsetOf([0, 0, 0, 0.5], [0.005, 10, 0, 0]),
    [16, 0],
    'the fast update off: as before',
  )
})
