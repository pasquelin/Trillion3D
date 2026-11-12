// A settled runtime whose last frame was drawn and presented whole into a canvas that counts the
// textures taken from it: the harness of the hold's present (`holdPresent.test.ts`) and of a paced
// image held before its slot (`../render/heldBeforeSlot.test.ts`).
import { keepWebgpuFrame } from './hold.ts'
import { drawFinalImage, settledRt } from './hold.fixture.ts'
import { createGpuPresenter } from '../../gpu/core/presentation.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'

/** A display image's usage, as the engine's targets have it: drawn, sampled, copied out. */
export const display = () =>
  GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC

/** A settled runtime on `device` whose last frame was drawn and presented whole, into a canvas
 *  that counts in `counts.taken` the textures taken from it; the presenter's program compiled, as
 *  prepare leaves it (`pipelinesSettled`). */
export async function presentedWhole(device: GPUDevice, counts: { taken: number }) {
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
  // Submitted: the canvas holds what it drew (`canvasRecord`).
  presenter.submitted()
  rt.run.imageRevision = 1
  return { rt, canvas, presenter, image }
}
