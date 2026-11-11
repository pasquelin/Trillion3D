// #1576: the translucency targets' extent changes with a scale step. The buffers in place serve an image of fewer pixels while
// its own are made aside, and those of more pixels are asked ahead of the swap that brings them: no image waits for them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { dropSubmitted } from '../../gpu/core/frameRetire.ts'
import { oitBuffersAhead, oitBuffersAwaited, oitBuffersOf } from './oitResources.ts'
import { PIXELS, SAMPLES, session, settle, started } from './oitResources.fixture.ts'

/** One image of `pixels` pixels: a new encoder, the buffers asked for it, the device's answers awaited. */
async function imageAt(s: ReturnType<typeof session>, pixels: number) {
  const encoder = s.encode()
  const buffers = oitBuffersOf(s.gpu.device, s.owner, encoder, pixels, SAMPLES, s.diagnose)
  const awaited = oitBuffersAwaited(s.owner)
  await settle()
  dropSubmitted(encoder)
  return { buffers, awaited }
}

test('an image of fewer pixels is drawn on the buffers in place while its own are made aside, none waiting', async () => {
  const s = session(Infinity)
  try {
    const held = await started(s)
    const smaller = await imageAt(s, PIXELS / 2)
    assert.equal(smaller.buffers, held, 'the buffers in place serve it')
    assert.equal(smaller.awaited, undefined, 'no image waits')
    const next = await imageAt(s, PIXELS / 2)
    assert.equal(next.buffers?.pixels, PIXELS / 2, 'its own, adopted at the start of an image')
    assert.notEqual(next.buffers, held, 'in place of those, retired then')
  } finally {
    s.finish()
  }
})

test('the buffers of a larger extent are asked ahead of its swap, the buffers in place serving meanwhile, and adopted with it', async () => {
  const s = session(Infinity)
  try {
    const held = await started(s)
    const ahead = () => oitBuffersAhead(s.gpu.device, s.owner, PIXELS * 2, SAMPLES, s.diagnose)
    assert.equal(ahead(), false, 'asked: the swap waits')
    assert.equal(oitBuffersAwaited(s.owner), undefined, 'no image waits')
    const before = await imageAt(s, PIXELS)
    assert.equal(before.buffers, held, 'the targets in place draw with the buffers in place')
    assert.equal(ahead(), true, 'granted, kept for the swap')
    const swapped = await imageAt(s, PIXELS * 2)
    assert.equal(swapped.buffers?.pixels, PIXELS * 2, 'the image swapped in sorts at once')
    assert.equal(swapped.awaited, undefined)
  } finally {
    s.finish()
  }
})

test('buffers asked ahead for a swap that never came go, and those in place grow again', async () => {
  const s = session(Infinity)
  try {
    await started(s)
    assert.equal(oitBuffersAhead(s.gpu.device, s.owner, PIXELS * 2, SAMPLES, s.diagnose), false)
    for (let k = 0; k < 3; k++) await imageAt(s, PIXELS)
    const pools = s.gpu.destroyed.length
    await imageAt(s, PIXELS)
    assert.equal(s.gpu.destroyed.length, pools, 'nothing more is let go')
    assert.equal(
      oitBuffersAhead(s.gpu.device, s.owner, PIXELS * 2, SAMPLES, s.diagnose),
      false,
      'asked again: the grant kept for it went',
    )
  } finally {
    s.finish()
  }
})
