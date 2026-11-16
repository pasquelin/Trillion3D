// The bounce's row of the pass slots (`BOUNCE_SLOT`, `./engine.ts`): it wants every image the
// bounce's code would run in — the bounce asked in a view of the lit image, whatever gathers the
// pixels — and no other: the reservoirs gather none without the bounce, a raw view draws none; the preparation fetches the code as it
// starts where it is wanted (`bounceAhead`), and nowhere else.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'
import { BOUNCE_SLOT, bounceAhead } from './engine.ts'

/** The settings under which the reservoirs gather the pixels: their rays cast through the scene's
 *  triangles. */
const RESERVOIRS = {
  finalGatherMethod: 'reservoirs',
  screenProbeSceneTraces: true,
  screenProbeHardwareRayTracing: true,
}

/** A runtime as the row reads it: the host's word on the bounce (`asked`), the session's settings
 *  and its view (`diagnostic`, the lit image's by default), no world's word on the module (on). */
const runtimeOf = (asked: boolean, context: object = {}, diagnostic = 'beauty') =>
  ({ context, bounce: { asked }, run: { diagnostic } }) as unknown as WebgpuPagesRuntime

test('the row wants every image the bounce is asked in, whatever gathers its pixels', () => {
  assert.equal(BOUNCE_SLOT.wanted(runtimeOf(true)), true)
  assert.equal(BOUNCE_SLOT.wanted(runtimeOf(true, { finalGatherMethod: 'irradianceField' })), true)
  assert.equal(BOUNCE_SLOT.wanted(runtimeOf(true, { ...RESERVOIRS })), true)
})

test('without the bounce the row wants no image, whatever gathers its pixels: the reservoirs gather none', () => {
  assert.equal(BOUNCE_SLOT.wanted(runtimeOf(false)), false)
  assert.equal(
    BOUNCE_SLOT.wanted(runtimeOf(false, { finalGatherMethod: 'irradianceField' })),
    false,
  )
  assert.equal(BOUNCE_SLOT.wanted(runtimeOf(false, { ...RESERVOIRS })), false)
})

test('a raw view wants no image of the bounce, asked or not: its code draws none there', () => {
  assert.equal(BOUNCE_SLOT.wanted(runtimeOf(true, {}, 'clusters')), false)
  assert.equal(BOUNCE_SLOT.wanted(runtimeOf(true, { ...RESERVOIRS }, 'clusters')), false)
})

test('the preparation fetches the code as it starts where the image would run it, and nowhere else', () => {
  const served = servedFamily('bounce', async () => ({ passSlot: {} }))
  try {
    bounceAhead(runtimeOf(false))
    assert.equal(served.asked(), 0)
    bounceAhead(runtimeOf(true, {}, 'clusters'))
    assert.equal(served.asked(), 0, 'a raw view fetches nothing')
    bounceAhead(runtimeOf(true))
    assert.equal(served.asked(), 1)
  } finally {
    served.restore()
  }
})
