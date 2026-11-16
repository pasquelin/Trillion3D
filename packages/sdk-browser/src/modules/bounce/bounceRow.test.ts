// The bounce's row of the pass slots (`BOUNCE_SLOT`, `./engine.ts`): it wants every image the
// bounce's code would run in — the bounce asked, or the reservoirs gathering the pixels, whose
// kernels compile whatever the bounce does — and no other; the preparation fetches the code as it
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

/** A runtime as the row reads it: the host's word on the bounce (`asked`) and the session's
 *  settings, no world's word on the module (on). */
const runtimeOf = (asked: boolean, context: object = {}) =>
  ({ context, bounce: { asked } }) as unknown as WebgpuPagesRuntime

test('the row wants every image the bounce is asked in, whatever gathers its pixels', () => {
  assert.equal(BOUNCE_SLOT.wanted(runtimeOf(true)), true)
  assert.equal(BOUNCE_SLOT.wanted(runtimeOf(true, { finalGatherMethod: 'irradianceField' })), true)
  assert.equal(BOUNCE_SLOT.wanted(runtimeOf(true, { ...RESERVOIRS })), true)
})

test('without the bounce the row wants an image only where the reservoirs gather its pixels', () => {
  assert.equal(BOUNCE_SLOT.wanted(runtimeOf(false)), false)
  assert.equal(BOUNCE_SLOT.wanted(runtimeOf(false, { finalGatherMethod: 'irradianceField' })), false)
  assert.equal(BOUNCE_SLOT.wanted(runtimeOf(false, { ...RESERVOIRS })), true)
  // Through no triangle the reservoirs give way to the probes: nothing of the code runs.
  const untraced = { ...RESERVOIRS, screenProbeHardwareRayTracing: false }
  assert.equal(BOUNCE_SLOT.wanted(runtimeOf(false, untraced)), false)
})

test('the preparation fetches the code as it starts where the image would run it, and nowhere else', () => {
  const served = servedFamily('bounce', async () => ({ passSlot: {} }))
  try {
    bounceAhead(runtimeOf(false))
    assert.equal(served.asked(), 0)
    bounceAhead(runtimeOf(true))
    assert.equal(served.asked(), 1)
  } finally {
    served.restore()
  }
})
