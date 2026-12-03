// The passes' uniform buffers of an encoder, the layouts, the pools asked of the device and the refusal's hold.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { dropSubmitted } from '../../gpu/core/frameRetire.ts'
import {
  OIT_POOL_FLOOR,
  OIT_RETRY_FRAMES,
  oitPoolDraws,
  oitRefusalHolds,
} from '../../blend/oit/oitLayout.ts'
import { clearOitDemand, copyOitDemand, oitBuffersOf, oitPassGroups } from './oitResources.ts'
import { oitLayouts } from '../../blend/oit/oitDevice.ts'
import { PIXELS, SAMPLES, session, started } from './oitResources.fixture.ts'

test('each pass of an encoder reads a uniform buffer of its own, given back when the encoder is dropped, and a dropped image does not hold the next one', async () => {
  const s = session(Infinity)
  try {
    const buffers = await started(s)
    const { device } = s.gpu
    const first = s.encode()
    assert.ok(oitBuffersOf(device, s.owner, first, PIXELS, SAMPLES, s.host))
    const a = oitPassGroups(device, buffers, first, undefined, 100, 0.05, 0)
    copyOitDemand(first, buffers)
    // The second pass of the same image: the same image (the passes are kept), another buffer.
    assert.ok(oitBuffersOf(device, s.owner, first, PIXELS, SAMPLES, s.host))
    assert.equal(buffers.own.passes, 1)
    const b = oitPassGroups(device, buffers, first, undefined, 100, 0.05, 0)
    assert.notEqual(a.collect, b.collect)
    // The image is dropped without a submit: the next encoder is a new image, whatever the last one did.
    dropSubmitted(first)
    const second = s.encode()
    assert.ok(oitBuffersOf(device, s.owner, second, PIXELS, SAMPLES, s.host))
    assert.equal(buffers.own.passes, 0)
    const cleared = s.gpu.clears.length
    clearOitDemand(second, buffers)
    assert.equal(s.gpu.clears.length, cleared + 1)
    // Its first pass takes a freed buffer again: the groups made for it are found.
    const c = oitPassGroups(device, buffers, second, undefined, 100, 0.05, 0)
    assert.equal(c.collect, a.collect)
    dropSubmitted(second)
  } finally {
    s.finish()
  }
})

test('the folded collect layout is the combination layout', () => {
  const { device } = fakeDevice()
  assert.equal(oitLayouts(device).foldedCollect, oitLayouts(device).combine)
})

test('the pools asked of the device halve down to the floor, and a growth takes none that is not larger', () => {
  const drawn = [...oitPoolDraws(PIXELS, SAMPLES, SAMPLES, 400_000, OIT_POOL_FLOOR)].map(
    (d) => d.nodes,
  )
  assert.equal(drawn[0], 400_000)
  assert.equal(drawn.at(-1), OIT_POOL_FLOOR)
  drawn.slice(1).forEach((nodes, at) => assert.ok(nodes < drawn[at]!))
  assert.ok(drawn.every((nodes) => nodes >= OIT_POOL_FLOOR))
  // A growth from a pool of 100000: the floor is the pool held.
  const growth = [...oitPoolDraws(PIXELS, SAMPLES, SAMPLES, 400_000, 100_000)].map((d) => d.nodes)
  assert.equal(growth.at(-1), 100_000)
  assert.ok(growth.length >= 2)
})

test('a refusal holds for the same extent until 60 images pass with the pool spent, and never past an extent change', () => {
  const refusal = { pixels: 100, frame: 10 }
  assert.equal(oitRefusalHolds(undefined, 100, 11, 99, true), false)
  assert.equal(oitRefusalHolds(refusal, 100, 11, 99, true), true)
  assert.equal(oitRefusalHolds(refusal, 200, 11, 0, true), false)
  // The count stops at the pool: only the pool spent for 60 frames in a row says the sorting wants more.
  assert.equal(oitRefusalHolds(refusal, 100, 10 + OIT_RETRY_FRAMES, 59, true), true)
  assert.equal(oitRefusalHolds(refusal, 100, 10 + OIT_RETRY_FRAMES, 60, true), false)
  // With no buffers held nothing sorts and the pool cannot be spent: the clock alone lifts it.
  assert.equal(oitRefusalHolds(refusal, 100, 10 + OIT_RETRY_FRAMES, 0, false), false)
})
