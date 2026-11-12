// What a canvas holds is a fact of the submits that carry images to it (`canvasRecord`), and a
// task never ends on a canvas texture taken and left blank: a browser presents a texture taken
// within a task at its end, as transparent black where nothing was drawn into it. A frame that
// takes its canvas's texture to compose onto it, then is dropped — the translucent object shadows'
// table awaited (`encodeVis.ts`), a throw in its encode, a submit refused —, has the image the
// canvas showed presented into that texture (`keepCanvasImage`). Before, the dropped frame left the
// texture blank and its compose's record said the canvas held the image: the held frames that
// followed skipped presenting it, the canvas black while the table was awaited.
import test from 'node:test'
import assert from 'node:assert/strict'
import { drawFinalImage, settledRt } from '../loop/hold.fixture.ts'
import { holdWebgpuFrame, keepWebgpuFrame } from '../loop/hold.ts'
import { createGpuPresenter } from '../../gpu/core/presentation.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { abandonFrameEncoder } from './encoder.ts'
import { mainCanvasImage } from '../io/displayRead.ts'

/** A display image's usage, as the engine's targets have it: drawn, sampled, copied out. */
const display = () =>
  GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC

/** A canvas as a browser keeps it: the texture taken within a task is the one handed again until
 *  the task ends (`endTask`); each texture taken, and every view made of it, listed (`taken`). */
function browserCanvas() {
  type Taken = { views: object[]; createView(): object }
  const taken: Taken[] = []
  let current: Taken | undefined
  const getCurrentTexture = () => {
    if (current) return current
    const views: object[] = []
    current = { views, createView: () => (views.push({}), views.at(-1)!) }
    taken.push(current)
    return current
  }
  const context = { configure() {}, unconfigure() {}, getCurrentTexture }
  const canvas = { width: 4, height: 4, getContext: () => context } as unknown as HTMLCanvasElement
  return { canvas, taken, endTask: () => void (current = undefined) }
}

/** A settled session whose display holds an image (`held`) the canvas shows, presented and
 *  submitted in a task before; the passes drawn into a canvas texture taken, by the device. */
async function shown(held = true) {
  const { device, passes } = fakeDevice()
  const { canvas, taken, endTask } = browserCanvas()
  const image = device.createTexture({ size: [4, 4], format: 'rgba8unorm', usage: display() })
  const rt = settledRt()
  const presenter = createGpuPresenter(device, canvas)
  await pipelinesSettled(device)
  Object.assign(rt.gpu, { device, presenter, displayTexture: image, displaySize: [4, 4] })
  // Two identical frames arm the hold, and the establishment ends on its final image.
  for (let i = 0; i < 2; i++) {
    rt.run.frame++
    keepWebgpuFrame(rt)
  }
  drawFinalImage(rt, device)
  if (held) rt.gpu.composedDisplay = image
  presenter.present(device.createCommandEncoder(), image, 4, 4)
  presenter.submitted()
  rt.run.imageRevision = 1
  endTask()
  /** The passes drawn into the texture taken last. */
  const drawnInto = () =>
    passes.filter(({ colors }) => taken.at(-1)!.views.includes(colors[0]!.view))
  /** A frame that takes the canvas's texture and composes onto it (`composeImage`), then is
   *  dropped. */
  const dropped = () => {
    rt.timing.frameEncoder = device.createCommandEncoder()
    presenter.targetView(4, 4)
    presenter.composed(image, 4, 4)
    abandonFrameEncoder(rt)
  }
  return { rt, device, presenter, image, taken, endTask, drawnInto, dropped }
}

test('a frame dropped after it took its canvas texture presents the image the canvas showed into it, and the canvas holds it', async () => {
  const { rt, device, presenter, image, taken, endTask, drawnInto, dropped } = await shown()
  dropped()
  assert.equal(taken.length, 2, 'one texture taken this task')
  assert.equal(drawnInto().length, 1, 'the image the canvas showed, drawn into it: never blank')
  assert.equal(presenter.holds(image, 4, 4), true, 'drawn and submitted: the canvas holds it')
  endTask()
  // The frames held on the device's answer after it take nothing: the canvas keeps that image.
  holdWebgpuFrame(rt, device)
  assert.equal(taken.length, 2, 'the image held: nothing taken')
})

test('a frame dropped after it took its canvas texture, no display holding an image to show, leaves the canvas holding none: never the image its compose drew', async () => {
  const { presenter, image, dropped } = await shown(false)
  dropped()
  assert.equal(presenter.holds(image, 4, 4), false, 'what a dropped frame drew is not the canvas’s')
})

// A view placed on the main canvas (a split view) draws in a task where the main view took no
// texture — held on an answer —: the texture it takes is this task's first, blank. Before, it drew
// nothing into it, and the canvas was black for that task.
test('a view placed on the canvas that takes its texture first in a task puts the image the canvas showed back before its rectangle; a second one draws its rectangle alone', async () => {
  const { rt, device, presenter, image, taken, drawnInto } = await shown()
  presenter.keepWith(() => mainCanvasImage(rt))
  const placed = device.createTexture({ size: [2, 2], format: 'rgba8unorm', usage: display() })
  const at = (x: number) => ({ x, y: 0, width: 2, height: 2 })
  presenter.present(device.createCommandEncoder(), placed, 2, 2, at(0))
  assert.equal(taken.length, 2, 'this task’s texture, taken by the placed view')
  assert.deepEqual(
    drawnInto().map(({ colors }) => colors[0]!.loadOp),
    ['clear', 'load'],
    'the image the canvas showed, whole, then the rectangle over it',
  )
  presenter.present(device.createCommandEncoder(), placed, 2, 2, at(2))
  assert.equal(drawnInto().length, 3, 'a second view in the same task: its rectangle alone')
  presenter.submitted()
  assert.equal(presenter.holds(image, 4, 4), false, 'views drawn over it: no one image whole')
})

test('a frame dropped before it took its canvas texture leaves the canvas as it was: nothing taken, the image held', async () => {
  const { rt, device, presenter, image, taken } = await shown()
  rt.timing.frameEncoder = device.createCommandEncoder()
  abandonFrameEncoder(rt)
  assert.equal(taken.length, 1, 'nothing taken')
  assert.equal(presenter.holds(image, 4, 4), true, 'the image the canvas showed, held')
})
