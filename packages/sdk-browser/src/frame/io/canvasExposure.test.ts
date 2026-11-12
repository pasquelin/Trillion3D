// An image composed onto the canvas alone is composed again (`freshDisplay`) — for a capture, a flush,
// the canvas texture a dropped frame took — at the exposure it was shown at. Under an automatic
// exposure that moves, that is the scale the GPU measured on it and copied into the composition's
// uniform, which the CPU reads back frames late: a frame of the view encoded after it and dropped
// wrote its own guess there through the queue, and only the view's meter still holds the measure
// (`ExposureMeter.reshow`). A held exposure is put back from the number the CPU wrote for the image:
// the frame dropped wrote its own into the exposure buffer, through the queue too. An image the
// meter measured nothing of is put back at the CPU's scale it was shown at, never the buffer's last
// measure. The tone table is put back first (`ToneLut.restore`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { commitSubmitted, dropSubmitted } from '../../gpu/core/frameRetire.ts'
import { EXPOSURE_AT } from '../../post/exposure/frame.ts'
import { SHOWN_AT } from '../../post/exposure/meterLayout.ts'
import {
  encodedImage,
  metersOf,
  readyDevice,
  viewOf,
  type ImageParts,
} from '../../post/exposure/exposureFrame.fixture.ts'
import { freshDisplay } from './displayRead.ts'

type Bytes = { data: Uint8Array }

/** A lit view of the scene's exposure `exposure` on a device that runs an encoder's commands when it
 *  is submitted, none of one dropped, its images composed onto the canvas alone. `steps` says what a
 *  composition again did, in order: the table put back, then the compose and the copies of the
 *  exposure into the composition's uniform made before it. */
async function shownAlone(exposure: unknown, settings: object = {}) {
  const { device, buffers, copies } = await readyDevice({ deferred: true })
  const rt = viewOf(device, { exposure, settings })
  const uniform = rt.gpu.deferred!.uniform
  const words = (uniform as unknown as Bytes).data
  const display = device.createTexture({
    size: [4, 4],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })
  const steps: string[] = []
  const copied = () =>
    copies.filter(({ to, toOffset }) => to === uniform && toOffset === EXPOSURE_AT)
  let before = 0
  Object.assign(rt.gpu, {
    device,
    displayTexture: display,
    composedDisplay: display,
    displayView: display.createView(),
    deferred: {
      uniform,
      toneLut: { restore: () => void steps.push('table') },
      compose: () => void steps.push(`composed, ${copied().length - before} copied`),
    },
  })
  const record = {
    clear: { r: 0, g: 0, b: 0, a: 1 },
    composed: { color: {} as GPUTextureView },
    asIs: false,
    source: { drawn: [4, 4], shown: [4, 4], surface: [4, 4] },
  }
  /** The image at `wall` ms: its exposure encoded, the view's words written through the queue as
   *  the lighting writes them (the CPU's scale, `writeExposureWords`), what the update leaves in the
   *  exposure buffer as the device runs it (`measured`), then submitted with its display composed
   *  onto the canvas alone (`displaySubmitted`), or dropped. */
  function image(wall: number, submitted: boolean, measured?: number, parts?: ImageParts) {
    const encoder = device.createCommandEncoder()
    const pre = encodedImage(rt, device, encoder, wall, parts)
    device.queue.writeBuffer(uniform, EXPOSURE_AT, new Float32Array([pre.shown]))
    if (measured !== undefined) metersOf(buffers).exposure()[SHOWN_AT / 4] = measured
    if (!submitted) return dropSubmitted(encoder)
    device.queue.submit([encoder.finish()])
    commitSubmitted(encoder)
    rt.gpu.canvasOnly = record as unknown as typeof rt.gpu.canvasOnly
  }
  /** The scale the composition's uniform holds. */
  const scale = () => new Float32Array(words.buffer, words.byteOffset + EXPOSURE_AT, 1)[0]
  /** The image composed again into the display. */
  function recompose() {
    before = copied().length
    steps.length = 0
    return freshDisplay(rt)
  }
  return { rt, image, scale, recompose, steps }
}

test('an automatic exposure: the image composed again after a frame of its view dropped is shown at the measure it was shown at, not the CPU’s guess the frame dropped wrote', async () => {
  const view = await shownAlone('auto')
  view.image(0, true, 0.37)
  const shown = view.scale()
  assert.equal(shown, Math.fround(0.37), 'shown at the measure the GPU copied')
  view.image(16, false)
  assert.notEqual(view.scale(), shown, 'the frame dropped left its guess in the uniform')
  assert.equal(view.recompose(), true)
  assert.equal(view.scale(), shown, 'the measure again, bit for bit')
  assert.deepEqual(view.steps, ['table', 'composed, 1 copied'], 'put back before the compose')
})

test('a held exposure: the image composed again after a frame of its view dropped is shown at the number written for it, not the one the frame dropped wrote into the exposure buffer', async () => {
  const view = await shownAlone(0.25, { preExposure: false })
  view.image(0, true)
  const shown = view.scale()
  assert.equal(shown, Math.fround(0.25))
  ;(view.rt.lights.store.environment as { exposure: number }).exposure = 0.5
  view.image(16, false)
  assert.equal(view.scale(), Math.fround(0.5), 'the frame dropped wrote its own')
  assert.equal(view.recompose(), true)
  assert.equal(view.scale(), shown, 'the number the image was shown at, bit for bit')
  assert.deepEqual(view.steps, ['table', 'composed, 0 copied'], 'the buffer holds the other')
})

test('an image the meter measured nothing of, no scene begun, is composed again at the CPU’s scale it was shown at, not the buffer’s last measure', async () => {
  const view = await shownAlone('auto')
  view.image(0, true, 0.37)
  const measured = view.scale()
  view.image(16, true, undefined, { scene: null })
  const shown = view.scale()
  assert.notEqual(shown, measured, 'shown at the CPU’s scale, nothing copied over it')
  assert.equal(view.recompose(), true)
  assert.equal(view.scale(), shown, 'its own scale again, bit for bit')
  assert.deepEqual(view.steps, ['table', 'composed, 0 copied'], 'written, not copied')
})
