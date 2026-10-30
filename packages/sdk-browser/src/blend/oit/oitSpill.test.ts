// The spill of the sorted translucency: the fragments past a pixel's list summed in fixed points by atomic adds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { spillTwin, spilled } from './oit.fixture.ts'

test('the spill is a sum of fixed points: it starts as the identity, commutes, and chains the transmittances as the reference merges them', () => {
  assert.deepEqual(spillTwin.oitSpillTransOf([0, 0, 0], 0), [1, 1, 1])
  assert.deepEqual(spillTwin.oitSpillLightOf([0, 0, 0], 0), [0, 0, 0])
  const fragments = [
    { colour: [0.2, 0.1, 0], trans: [0.5, 0.5, 0.5], key: [1, 0] },
    { colour: [0.1, 0.1, 0.1], trans: [0.5, 0.25, 0.5], key: [2, 0] },
    { colour: [0, 0, 0.4], trans: [0.25, 0.5, 0.5], key: [3, 0] },
  ]
  const forward = spilled(fragments)
  // Whatever the order the fragments arrive in, the words are the same.
  assert.deepEqual(spilled(fragments.slice().reverse()), forward)
  assert.deepEqual(spilled([fragments[1]!, fragments[2]!, fragments[0]!]), forward)
  const trans = spillTwin.oitSpillTransOf(forward.trans, forward.flags)
  const light = spillTwin.oitSpillLightOf(forward.light, forward.flags)
  // The product of the transmittances and the sum of the lights (the fragments' mutual order is the approximation).
  ;[0.5 * 0.5 * 0.25, 0.5 * 0.25 * 0.5, 0.5 * 0.5 * 0.5].forEach((t, c) =>
    assert.ok(Math.abs(trans[c]! - t) < 5e-3, `trans ${c}`),
  )
  ;[0.3, 0.2, 0.5].forEach((l, c) => assert.ok(Math.abs(light[c]! - l) < 3 / 256, `light ${c}`))
  // Opaque layers drive the transmittance to zero without a NaN, and a sum past its range reads as the top, whatever the order.
  const opaque = spilled([{ colour: [1000, 1e9, NaN], trans: [0, -1, NaN], key: [1, 0] }])
  assert.ok(spillTwin.oitSpillTransOf(opaque.trans, opaque.flags).every((t) => t < 1e-6 || t === 1))
  assert.ok(spillTwin.oitSpillLightOf(opaque.light, opaque.flags).every((l) => l <= 65504))
  // The fixed point is made for the half float's range: 256 fragments at the largest light a fragment holds (65504) fit before the sum saturates,
  // the 257th wraps it, and a wrapped sum reads as the top; the precision is 1/256 of a unit.
  const full = (count: number) =>
    spilled(
      Array.from({ length: count }, (_, i) => ({
        colour: [65504, 0, 0],
        trans: [1, 1, 1],
        key: [i, 0],
      })),
    )
  const fits = full(256)
  assert.equal(fits.flags & 1, 0)
  assert.equal(spillTwin.oitSpillLightOf(fits.light, fits.flags)[0], 256 * 65504)
  const top = full(257)
  assert.equal(top.flags & 1, 1)
  assert.equal(spillTwin.oitSpillLightOf(top.light, top.flags)[0], 0xffffffff / 256)
  assert.equal(full(300).flags & 1, 1)
  // A light of a few thousandths keeps its precision: 1/256 of a unit a step, rounded up or down by the key's hash (one step of error at most).
  const small = spilled([{ colour: [0.3, 0.001, 1.5], trans: [1, 1, 1], key: [7, 1] }])
  const smallLight = spillTwin.oitSpillLightOf(small.light, small.flags)
  assert.ok(Math.abs(smallLight[0]! - 0.3) <= 1 / 256)
  assert.ok(Math.abs(smallLight[2]! - 1.5) <= 1 / 256)
  assert.ok(smallLight[1]! <= 1 / 256)
  // A transmittance keeps its logarithm to the same step: 2 to the minus 1/256 at worst, a relative error under 0.3 percent.
  const dim = spilled([{ colour: [0, 0, 0], trans: [0.3, 0.6, 0.9], key: [8, 2] }])
  spillTwin.oitSpillTransOf(dim.trans, dim.flags).forEach((t, c) => {
    const exact = [0.3, 0.6, 0.9][c]!
    assert.ok(Math.abs(t / exact - 1) < 0.003, `trans ${c}: ${t}`)
  })
  // The rounding is the key's alone: the same pair rounds the same way every time, whatever else arrives.
  const again = spilled([{ colour: [0.3, 0.001, 1.5], trans: [1, 1, 1], key: [7, 1] }])
  assert.deepEqual(again, small)
})

test('the spill rounds without bias: thousands of faint fragments sum to the exact float sums within one percent', () => {
  // 5000 fragments of an opacity of 0.0015 and a colour of 0.3: each light is 0.00045 (a tenth of a unit of 1/256 would round to nothing) and each
  // transmittance 0.9985 (a nearest rounding of its logarithm would leave it at one, or darken it by twice its own amount).
  const alpha = 0.0015
  const fragments = Array.from({ length: 5000 }, (_, i) => ({
    colour: [0.3 * alpha, 0.3 * alpha, 0.3 * alpha],
    trans: [1 - alpha, 1 - alpha, 1 - alpha],
    key: [(i >> 2) + 1, i & 3],
  }))
  const sums = spilled(fragments)
  const light = spillTwin.oitSpillLightOf(sums.light, sums.flags)
  const through = spillTwin.oitSpillTransOf(sums.trans, sums.flags)
  const exactLight = 5000 * 0.3 * alpha
  const exactThrough = (1 - alpha) ** 5000
  light.forEach((l, c) => assert.ok(Math.abs(l / exactLight - 1) < 0.01, `light ${c}: ${l}`))
  through.forEach((t, c) => assert.ok(Math.abs(t / exactThrough - 1) < 0.01, `trans ${c}: ${t}`))
  // Whatever order they arrive in, the same sums.
  assert.deepEqual(spilled(fragments.slice().reverse()), sums)
})
