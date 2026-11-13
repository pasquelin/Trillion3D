// The shared-exponent word a history keeps its light in (`packSharedLight`, `unpackSharedLight`), run on the shipped text.

import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { packSharedLight, unpackSharedLight } from './smallFloatWgsl.ts'

const { packSharedLight: pack, unpackSharedLight: unpack } = shaderRun<{
  packSharedLight: (c: number[], e: number) => number
  unpackSharedLight: (word: number) => number[]
}>(wgslModule(packSharedLight, unpackSharedLight), ['packSharedLight', 'unpackSharedLight'], {})

/** The colour `c` through the word, rounded to the nearest. */
const near = (c: number[]) => unpack(pack(c, 0.5))

test('the largest channel keeps nine bits, the others the step of its exponent, from none to the format’s largest', () => {
  for (const most of [1e-3, 0.3, 1, 1.9, 7, 1000, 65408]) {
    const c = [most, most / 3, most / 40]
    const back = near(c)
    // The step: the largest channel's power of two over 256 (its mantissa lies in [256, 512)).
    const step = 2 ** Math.floor(Math.log2(most)) / 256
    for (const k of [0, 1, 2]) assert.ok(Math.abs(back[k] - c[k]) <= step / 2 + 1e-12, `${most}: ${back} against ${c}`)
  }
  assert.deepEqual(near([0, 0, 0]), [0, 0, 0], 'none stays none')
  assert.equal(pack([0, 0, 0], 0.9), 0, 'and is the word of zero')
  assert.deepEqual(near([1e6, 2, 0]), [65408, 0, 0], 'past the largest, the largest: a channel 2 is under its step')
})

test('rounded by a number of [0, 1), a channel between two steps goes down or up with the odds that make it right on average', () => {
  // 1 + 0.3 steps of 1/256: a share e under 0.7 rounds it down, the rest up; over e spread evenly, the mean is the colour.
  const c = [1 + 0.3 / 256, 0.5, 0.25]
  let sum = 0
  const n = 1000
  for (let i = 0; i < n; i++) sum += unpack(pack(c, (i + 0.5) / n))[0]
  assert.ok(Math.abs(sum / n - c[0]) < 1e-6, `mean ${sum / n}`)
  assert.equal(unpack(pack(c, 0.69))[0], 1)
  assert.equal(unpack(pack(c, 0.71))[0], 1 + 1 / 256)
  // At the top of a power of two the rounding up carries into the next exponent: 2 − a quarter step, rounded up, is 2.
  assert.equal(unpack(pack([2 - 1 / 1024, 0, 0], 0.9))[0], 2)
})
