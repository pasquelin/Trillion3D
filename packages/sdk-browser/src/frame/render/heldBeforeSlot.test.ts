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
import { holdWebgpuFrame, keepWebgpuFrame } from '../loop/hold.ts'
import { presentAtSlot } from '../loop/slot.ts'
import { HZ120 } from '../scale/scaleFit.fixture.ts'
import { drawFinalImage, settledRt } from '../loop/hold.fixture.ts'
import { createGpuPresenter } from '../../gpu/core/presentation.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { submitColorCopy, waitsForSlot } from './encoder.ts'

/** A display image's usage, as the engine's targets have it: drawn, sampled, copied out. */
const display = () =>
  GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC

/** A settled runtime whose last frame was drawn and presented whole, into a canvas that counts the
 *  textures taken from it, paced on a 120 Hz display `after` refreshes on; `draw(k)` draws the
 *  loop's image at refresh `k`, its target chosen as the composition chooses it; `taken()` the
 *  canvas textures taken since the last call. */
async function paced(after: number) {
  const { device } = fakeDevice()
  const counts = { taken: 0 }
  const texture = () => (counts.taken++, { createView: () => ({}) })
  const context = { configure() {}, unconfigure() {}, getCurrentTexture: texture }
  const canvas = { width: 4, height: 4, getContext: () => context } as unknown as HTMLCanvasElement
  const image = device.createTexture({ size: [4, 4], format: 'rgba8unorm', usage: display() })
  const rt = settledRt()
  const presenter = createGpuPresenter(device, canvas)
  await pipelinesSettled(device)
  Object.assign(rt.gpu, { device, presenter, displayTexture: image })
  // Two identical frames arm the hold, and the establishment ends on its final image.
  for (let i = 0; i < 2; i++) {
    rt.run.frame++
    keepWebgpuFrame(rt)
  }
  drawFinalImage(rt, device)
  rt.gpu.composedDisplay = image
  presenter.present(device.createCommandEncoder(), image, 4, 4)
  rt.run.imageRevision = 1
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
    presenter.forget()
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
