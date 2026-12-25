// A pixel no sample of the image falls on keeps its history whole while the view moves: the image's weight there is zero, not a
// residue (#1774). The 16-bit programs hold 0.9 and 1.9 rounded or cut, as the device likes; a sum of them left 2^-11 of a weight that
// is none, which the update took for a new sample: the history of every such pixel that slid was thrown away, and its image dotted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { halfRound } from '../../../../math/src/float/half.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { HALF_PRECISION } from './colorSpaceWgsl.ts'
import { taaWindowWgsl } from './filterWeights.ts'

/** The 11 bits of a half float's fraction. */
const cut = (v: number) => {
  const step = 2 ** (Math.floor(Math.log2(v)) - 10)
  return Math.floor(v / step) * step
}

for (const [how, held] of Object.entries({ rounded: halfRound, cut }))
  test(`the image weighs nothing one footprint from its sample and past it, the constants ${how} to 16 bits`, () => {
    const text = String(taaWindowWgsl(HALF_PRECISION).text).replace(/\d+\.\d+/g, (literal) =>
      Number(literal) ? held(Number(literal)).toFixed(20) : literal,
    )
    const { taaAlignmentH, taaWindowH } = shaderRun<Record<string, (d2: number) => number>>(
      text,
      ['taaAlignmentH', 'taaWindowH'],
      {},
    )
    for (const d2 of [1, 1.5, 8]) {
      assert.equal(taaAlignmentH(d2), 0, `${d2} footprints, squared`)
      assert.ok(taaWindowH(d2) > 0, 'a sample of the kernel still weighs')
    }
    assert.equal(taaAlignmentH(0), 1)
  })
