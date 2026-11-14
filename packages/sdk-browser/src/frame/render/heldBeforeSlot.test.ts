// A paced image goes on the canvas the same number of refreshes after its frame began, never earlier
// (`../loop/slot.ts`, `../loop/hold.ts` "an image owed at its slot goes on the canvas there, never
// earlier"). A frame held still before the loop's next tick — an explicit render between two ticks: a
// page's `world.render()`, the images of a wait for pages or of a read — must not put the image
// waiting for its slot on the canvas: the hold reads the owed record alone (`owesPresent`), which
// that next tick makes, not the image's own due (`presentDue`). The harness is the hold's own
// (`../loop/holdPresent.test.ts` `paced`): a settled runtime, its frames drawn as the composition
// chooses their target, into a canvas that counts the textures taken from it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdWebgpuFrame } from '../loop/hold.ts'
import { presentAtSlot } from '../loop/slot.ts'
import { HZ120 } from '../scale/scaleFit.fixture.ts'
import { presentedWhole } from '../loop/presentedWhole.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { submitColorCopy, waitsForSlot } from './encoder.ts'

/** A settled runtime whose last frame was drawn and presented whole, into a canvas that counts the
 *  textures taken from it (`presentedWhole`), paced on a 120 Hz display `after` refreshes on;
 *  `draw(k)` draws the loop's image at refresh `k`, its target chosen as the composition chooses
 *  it; `taken()` the canvas textures taken since the last call. */
async function paced(after: number) {
  const { device } = fakeDevice()
  const counts = { taken: 0 }
  const { rt } = await presentedWhole(device, counts)
  const { scale } = rt.views.main
  Object.defineProperty(scale, 'refreshMs', { value: HZ120 })
  Object.defineProperty(scale, 'presentsAfter', { value: after })
  const taken = () => {
    const now = counts.taken
    counts.taken = 0
    return now
  }
  const draw = (k: number) => {
    presentAtSlot(rt, k * HZ120, false, true, true)
    // Composed for the display, as the frame's own compose writes it: its submit makes it the
    // display's state, the canvas no longer known to hold the image before (`displaySubmitted`).
    rt.gpu.composingDisplay = rt.gpu.displayTexture
    taken()
    const slot = waitsForSlot(rt)
    submitColorCopy(rt, device, device.createCommandEncoder(), 4, 4, slot)
    return taken()
  }
  return { rt, device, taken, draw }
}

test('a frame held still between a paced image and the loop’s next tick puts nothing on the canvas before that image’s slot', async () => {
  const { rt, device, taken, draw } = await paced(2)
  assert.equal(draw(0), 0, 'drawn at refresh 0, owed at refresh 2')
  // An explicit render before the tick of refresh 1, the view still: the frame is held.
  assert.equal(holdWebgpuFrame(rt, device), true)
  assert.equal(taken(), 0, 'held, it puts nothing on the canvas before the slot')
  presentAtSlot(rt, 2 * HZ120, true, true, true)
  assert.equal(taken(), 1, 'put on the canvas at refresh 2')
})

// The frame difference and the surface cache's atlas are drawn onto the canvas with their frame,
// whatever the pace (`surfaceLighting.ts` `targetOf`): the image waiting for its slot, put on there,
// would cover their picture.
test('a frame drawn onto the canvas with its frame whatever the pace drops the image waiting for its slot: nothing goes on the canvas after it', async () => {
  const { rt, taken, draw } = await paced(2)
  assert.equal(draw(0), 0, 'drawn at refresh 0, waiting for refresh 2')
  rt.run.presentFrom = HZ120
  assert.equal(
    waitsForSlot(rt, true),
    false,
    'drawn at refresh 1 onto the canvas, waiting for none',
  )
  assert.ok(Number.isNaN(rt.run.presentDue) && rt.run.presentImage === -1, 'none waits')
  presentAtSlot(rt, 3 * HZ120, true, true, true)
  assert.equal(taken(), 0, 'nothing put on after it')
})
