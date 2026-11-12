// S13: a canvas keeps the image last presented into it — WebGPU replaces its drawing buffer only
// when a texture is taken from it, when it is configured or sized. A held frame whose image the
// canvas still shows whole encodes nothing, and a capture reads the display image, never the canvas.
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdWebgpuFrame, keepWebgpuFrame, placedOver, presentAtSlot } from './hold.ts'
import { HZ120 } from '../scale/scaleFit.fixture.ts'
import { drawFinalImage, settledRt } from './hold.fixture.ts'
import { createGpuPresenter } from '../../gpu/core/presentation.ts'
import { captureImage } from '../io/hostApi.ts'
import { renderWebgpuPages } from '../render/render.ts'
import type { ViewCamera } from '../../camera/world.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { submitColorCopy, waitsForSlot } from '../render/encoder.ts'
import { awayCamera, drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { skipsWebgpuFrame } from './interactiveFrame.ts'
import { askDrawingSize } from '../../gpu/core/drawingSize.ts'
import type { WebgpuView } from '../backend/state/view.ts'

/** A display image's usage, as the engine's targets have it: drawn, sampled, copied out. */
const display = () =>
  GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC

/** A settled runtime whose last frame was drawn and presented whole, as `submitColorCopy` does,
 *  into a canvas that counts the textures taken from it, on a device that counts its encoders; the
 *  presenter's program compiled, as prepare leaves it (`pipelinesSettled`). */
async function presented() {
  const { device, passes } = fakeDevice()
  const counts = { encoders: 0, taken: 0 }
  const encoder = device.createCommandEncoder.bind(device)
  device.createCommandEncoder = (descriptor) => (counts.encoders++, encoder(descriptor))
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
  counts.encoders = counts.taken = 0
  /** Encoders made and canvas textures taken since the last call. */
  const spent = () => {
    const now = [counts.encoders, counts.taken]
    counts.encoders = counts.taken = 0
    return now
  }
  return { rt, canvas, device, presenter, image, spent, passes }
}

test('the main view at a rectangle of its canvas presents its held image there, the canvas cleared around it', async () => {
  const { rt, canvas, device, passes } = await presented()
  rt.views.main.rect = { x: 1, y: 2, width: 2, height: 2 }
  passes.length = 0
  assert.equal(holdWebgpuFrame(rt, device), true)
  const [pass] = passes
  assert.equal(pass?.colors[0]?.loadOp, 'clear', 'the canvas taken and cleared first')
  const viewport = pass?.commands.find(([name]) => name === 'setViewport')?.[1]
  assert.deepEqual(viewport?.slice(0, 4), [1, 2, 2, 2], 'the image at the main view’s rectangle')
  assert.deepEqual([canvas.width, canvas.height], [4, 4], 'the canvas at its own size')
  passes.length = 0
  submitColorCopy(rt, device, device.createCommandEncoder(), 2, 2)
  assert.equal(passes[0]?.colors[0]?.loadOp, 'clear', 'a drawn image too: the canvas cleared first')
})

test('a still view at a rectangle of its canvas — a camera that keeps its shape, `world.viewport` — encodes nothing once placed', async () => {
  const { rt, canvas, device, spent } = await presented()
  rt.views.main.rect = { x: 1, y: 2, width: 2, height: 2 }
  holdWebgpuFrame(rt, device)
  assert.deepEqual(spent(), [1, 1], 'placed there once, the canvas cleared around it')
  for (let i = 0; i < 3; i++) {
    holdWebgpuFrame(rt, device)
    assert.deepEqual(spent(), [0, 0], 'the canvas holds it: no encoder, no canvas texture taken')
  }
  rt.views.main.rect = { x: 0, y: 2, width: 2, height: 2 }
  holdWebgpuFrame(rt, device)
  assert.deepEqual(spent(), [1, 1], 'moved: placed again')
  holdWebgpuFrame(rt, device)
  assert.deepEqual(spent(), [0, 0])
  askDrawingSize(canvas, 6, 6)
  holdWebgpuFrame(rt, device)
  assert.deepEqual(spent(), [1, 1], 'the canvas asked at another size: taken at it')
  assert.deepEqual([canvas.width, canvas.height], [6, 6])
  holdWebgpuFrame(rt, device)
  assert.deepEqual(spent(), [0, 0])
  // A view placed on the canvas presents over what the main view took this frame: the main view
  // presents at each of its held frames, whole or at its rectangle.
  rt.views.persistent.push({ rect: { x: 0, y: 0, width: 1, height: 1 } } as WebgpuView)
  for (const rect of [rt.views.main.rect, undefined])
    for (let i = 0; i < 2; i++) {
      rt.views.main.rect = rect
      holdWebgpuFrame(rt, device)
      assert.deepEqual(spent(), [1, 1], 'a view placed on its canvas: presented each frame')
    }
  // A view drawn on a canvas of its own holds there, whatever is placed on the main one.
  const { views } = rt
  views.main = { ...views.active, gpu: rt.gpu }
  views.active.ownsCanvas = true
  holdWebgpuFrame(rt, device)
  assert.deepEqual(spent(), [0, 0], 'its canvas holds its image')
})

test('a view whose camera keeps its own shape presents its held image in its frame, or clears its own canvas', async (t) => {
  const { rt, device, presenter } = await presented()
  const at = { x: 1, y: 1, width: 2, height: 1 },
    frame = { x: 1, y: 0, width: 2, height: 4 }
  // The view drawn is another than the main one, which draws elsewhere.
  const { views } = rt,
    drawn = views.active
  views.main = { ...drawn, gpu: rt.gpu }
  Object.assign(drawn, { rect: at, frame, ownsCanvas: false })
  const present = t.mock.method(presenter, 'present')
  holdWebgpuFrame(rt, device)
  const last = () => present.mock.calls.at(-1)?.arguments.slice(4)
  assert.deepEqual(last(), [at, false, frame], 'on the main canvas, in its frame')
  Object.assign(drawn, { frame: undefined, ownsCanvas: true })
  holdWebgpuFrame(rt, device)
  assert.deepEqual(last(), [at, true, undefined], 'on its own canvas, cleared around it')
})

test('S13: a held frame after a presented one encodes nothing, and submits nothing', async () => {
  const { rt, device, spent } = await presented()
  for (let i = 0; i < 3; i++) {
    assert.equal(holdWebgpuFrame(rt, device), true)
    assert.deepEqual(spent(), [0, 0], 'no encoder, no canvas texture taken')
  }
  assert.equal(rt.run.frameHeld, true)
  assert.equal(rt.run.imageRevision, 1, 'no image was submitted')
  assert.equal(rt.run.gpuDrawCalls, 0, 'not even a present')
})

test('S13: after its canvas is sized, or a view presented on it, a held frame presents once', async () => {
  const { rt, canvas, device, presenter, image, spent } = await presented()
  canvas.width = 8
  assert.equal(holdWebgpuFrame(rt, device), true)
  assert.deepEqual(spent(), [1, 1], 'a canvas sized by its owner shows nothing it was given')
  assert.deepEqual([canvas.width, rt.run.imageRevision, rt.run.gpuDrawCalls], [4, 2, 1])
  holdWebgpuFrame(rt, device)
  assert.deepEqual(spent(), [0, 0], 'presented again, it holds the image')
  // A frame was drawn (`forget`): the canvas is not known to hold the image any more.
  presenter.forget()
  holdWebgpuFrame(rt, device)
  assert.deepEqual(spent(), [1, 1])
  // A persistent view drew its rectangle over it: the canvas no longer shows the image whole.
  presenter.present(device.createCommandEncoder(), image, 2, 2, {
    x: 0,
    y: 0,
    width: 2,
    height: 2,
  })
  spent()
  holdWebgpuFrame(rt, device)
  assert.deepEqual(spent(), [1, 1])
  // Another display image, the same canvas: what it shows is not that image. Targets just granted
  // hold no image yet: the canvas keeps the one it shows, never a blank one.
  rt.gpu.displayTexture = device.createTexture({
    size: [4, 4],
    format: 'rgba8unorm',
    usage: display(),
  })
  holdWebgpuFrame(rt, device)
  assert.deepEqual(spent(), [0, 0], 'no image composed for it: nothing presented')
  // Composed for, it is presented.
  rt.gpu.composedDisplay = rt.gpu.displayTexture
  holdWebgpuFrame(rt, device)
  assert.deepEqual(spent(), [1, 1])
})

test('S13: a capture copies the display image once, never presents nor takes the canvas', async () => {
  const { rt, presenter, spent } = await presented()
  presenter.forget()
  // A frame was drawn: the camera it was drawn from is kept.
  Object.assign(rt.run, { lastCamera: {} })
  const draw = (camera: ViewCamera) => renderWebgpuPages(rt, camera)
  const pixels = await captureImage(rt, draw)
  assert.equal(pixels.length, 4 * 4 * 4)
  assert.deepEqual(spent(), [1, 0], 'one copy encoded, no canvas texture taken')
  assert.equal(await captureImage(rt, draw), pixels, 'the same image is read once')
  assert.deepEqual(spent(), [0, 0])
  rt.run.imageRevision++
  assert.notEqual(await captureImage(rt, draw), pixels, 'a new image is read again')
  assert.deepEqual(spent(), [1, 0])
})

/** `presented()` on a measured 120 Hz refresh, the pace holding its images `after` refreshes. */
async function paced(after: number) {
  const parts = await presented(),
    { scale } = parts.rt.views.main
  Object.defineProperty(scale, 'refreshMs', { value: HZ120 })
  const hold = (refreshes: number) =>
    Object.defineProperty(scale, 'presentsAfter', { value: refreshes, configurable: true })
  hold(after)
  /** The loop draws an image at refresh `k`, its target chosen as the composition chooses it — its
   *  slot, or the canvas with its submit (`waitsForSlot`): canvas textures its own submit took. */
  const draw = (k: number) => {
    presentAtSlot(parts.rt, k * HZ120, false, !placedOver(parts.rt.views))
    parts.presenter.forget()
    parts.spent()
    const slot = waitsForSlot(parts.rt)
    submitColorCopy(parts.rt, parts.device, parts.device.createCommandEncoder(), 4, 4, slot)
    return parts.spent()[1]
  }
  return { ...parts, hold, draw }
}

test('paced at five, the image goes on the canvas at the last tick of its slot, never with its own submit', async () => {
  const { rt, spent, draw } = await paced(4)
  assert.equal(draw(0), 0, 'its own submit takes no canvas texture')
  for (let k = 1; k < 4; k++) {
    presentAtSlot(rt, k * HZ120, true, true)
    assert.deepEqual(spent(), [0, 0], `nothing at refresh ${k}`)
  }
  presentAtSlot(rt, 4 * HZ120, true, true)
  assert.deepEqual(spent(), [1, 1], 'put on the canvas at refresh 4, the last of its slot')
  presentAtSlot(rt, 4.5 * HZ120, true, true)
  assert.deepEqual(spent(), [0, 0], 'once')
  // The next image: a frame drawn before its slot's last tick — the pace come back to fewer
  // refreshes, or that tick lost to a hidden page — puts it on the canvas first, never drops it.
  assert.equal(draw(5), 0)
  presentAtSlot(rt, 7 * HZ120, false, true)
  assert.deepEqual(spent(), [1, 1])
})

test('at every refresh, or under a view placed over the main canvas, the image leaves with its submit', async () => {
  const { rt, hold, draw } = await paced(0)
  assert.equal(draw(0), 1, 'at every refresh')
  hold(4)
  rt.views.persistent.push({ rect: { x: 0, y: 0, width: 1, height: 1 } } as WebgpuView)
  assert.equal(draw(1), 1, 'its present taken over by the view placed on the main canvas')
  rt.views.persistent.length = 0
  assert.equal(draw(6), 0, 'paced again')
})

test('a paced frame drawn through the composition takes no canvas texture: the loop puts its image on the canvas at its slot', async () => {
  // The quad's runtime presenting into a host canvas that counts the textures taken from it.
  let taken = 0
  const context = {
    configure() {},
    unconfigure() {},
    getCurrentTexture: () => (taken++, { createView: () => ({}) }),
  }
  const canvas = { width: 32, height: 32, getContext: () => context } as unknown
  const { rt } = await drawnQuad({ gpuCanvas: canvas as HTMLCanvasElement })
  const { scale } = rt.views.main
  // Paced at five refreshes of 120 Hz: drawn at refresh 0, refreshes 1 to 4 left out.
  Object.defineProperty(scale, 'refreshMs', { value: HZ120 })
  Object.defineProperty(scale, 'presentsAfter', { value: 4 })
  /** The loop's tick at refresh `k`, on the document's timeline (`frameStart`), the pace leaving it
   *  out where it `skips` and the loop where it is `left` out: textures taken. */
  const tick = (k: number, skips: boolean, left = skips) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'document'),
      timeline = { currentTime: k * HZ120 }
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { timeline } })
    Object.defineProperty(scale, 'skips', { configurable: true, value: () => skips })
    taken = 0
    try {
      assert.equal(skipsWebgpuFrame(rt), left)
    } finally {
      if (previous) Object.defineProperty(globalThis, 'document', previous)
      else Reflect.deleteProperty(globalThis, 'document')
    }
    return taken
  }
  tick(0, false)
  taken = 0
  // A camera moved: the frame is drawn, composed, submitted.
  renderWebgpuPages(rt, awayCamera())
  assert.equal(taken, 0, 'its frame takes no canvas texture')
  for (let k = 1; k < 4; k++) assert.equal(tick(k, true), 0, `nothing at refresh ${k}`)
  assert.equal(tick(4, true), 1, 'put on the canvas at refresh 4, the last of its slot')
  assert.equal(tick(5, false), 0, 'once')
  // Two images on the device: the loop begins no third, whatever the pace (`deviceSaturated`).
  rt.run.gpuFramesInFlight = 2
  tick(6, false, true)
})
