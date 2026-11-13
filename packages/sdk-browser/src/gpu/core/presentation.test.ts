import test from 'node:test'
import assert from 'node:assert/strict'
import { createGpuPresenter } from './presentation.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { claimGpuDevice } from './deviceOwners.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

test('presentation acquires a fresh canvas target after resizing, shared by fused and copy paths', async () => {
  const sizes: number[][] = [],
    views: object[] = []
  let configured: GPUCanvasConfiguration | undefined,
    unconfigured = false
  const canvas = {
    width: 1,
    height: 1,
    getContext: () => ({
      configure(value: GPUCanvasConfiguration) {
        configured = value
      },
      getCurrentTexture() {
        sizes.push([canvas.width, canvas.height])
        return {
          createView() {
            const view = {}
            views.push(view)
            return view
          },
        }
      },
      unconfigure() {
        unconfigured = true
      },
    }),
  } as unknown as HTMLCanvasElement
  const { device, passes } = fakeDevice()
  const encoder = device.createCommandEncoder()
  const presenter = createGpuPresenter(device, canvas)
  await pipelinesSettled(device) // the program, asked as the presenter is made
  try {
    const first = presenter.targetView(32, 24),
      second = presenter.targetView(64, 48)
    assert.notEqual(first, second, 'swapchain views cannot survive a new frame')
    assert.deepEqual(sizes, [
      [32, 24],
      [64, 48],
    ])
    assert.equal(passes.length, 0, 'acquiring a target must not encode a copy pass')
    presenter.present(encoder, { createView: () => ({}) } as GPUTexture, 16, 12)
    assert.deepEqual(sizes.at(-1), [16, 12])
    assert.equal(passes[0].colors[0]?.view, views[2])
    assert.equal(configured?.format, 'bgra8unorm')
    assert.equal(configured?.alphaMode, 'opaque')
  } finally {
    presenter.dispose()
  }
  assert.equal(unconfigured, true)
})

test("a session's canvas is configured with the device itself, not the session's handle", () => {
  let given: GPUDevice | undefined
  const canvas = {
    getContext: () => ({
      configure: (value: GPUCanvasConfiguration) => (given = value.device),
      unconfigure() {},
    }),
  } as unknown as HTMLCanvasElement
  const { device } = fakeDevice()
  const claim = claimGpuDevice(device, {
    error() {},
    closedError() {},
    unownedError() {},
    lost() {},
  })
  createGpuPresenter(claim.device, canvas).dispose()
  assert.equal(given, device)
})

test('a view presents at its rectangle: the canvas keeps its size and what it shows', async () => {
  // The canvas hands a new texture once the last one is shown, as a browser frame does.
  let current = { createView: () => ({}) }
  const canvas = {
    width: 64,
    height: 48,
    getContext: () => ({
      configure() {},
      getCurrentTexture: () => current,
      unconfigure() {},
    }),
  } as unknown as HTMLCanvasElement
  const { device, passes } = fakeDevice()
  const encoder = device.createCommandEncoder()
  /** The viewport, scissor and draws `pass` set, each with its arguments. */
  const steps = (pass: (typeof passes)[number]) =>
    pass.commands.flatMap(([name, args]) => {
      const step = { setViewport: 'viewport', setScissorRect: 'scissor', draw: 'draw' }[name]
      return step ? [[step, ...args]] : []
    })
  const presenter = createGpuPresenter(device, canvas)
  await pipelinesSettled(device) // the program, asked as the presenter is made
  const image = { createView: () => ({}) } as GPUTexture
  presenter.present(encoder, image, 16, 8, { x: 40, y: 44, width: 32, height: 8 })
  assert.equal(passes.length, 0, 'no whole image this frame: the canvas keeps the last one')
  presenter.present(encoder, image, 64, 48)
  presenter.present(encoder, image, 16, 8, { x: 40, y: 44, width: 32, height: 8 })
  assert.deepEqual([canvas.width, canvas.height], [64, 48], 'the canvas is not resized')
  assert.equal(passes[1].colors[0]?.loadOp, 'load')
  assert.deepEqual(steps(passes[1]), [
    ['viewport', 40, 44, 24, 4, 0, 1],
    ['scissor', 40, 44, 24, 4],
    ['draw', 3, 1, 0, 40 + 44 * 65536],
  ])
  presenter.present(encoder, image, 16, 8, { x: 64, y: 0, width: 16, height: 8 })
  assert.equal(passes.length, 2, 'a rectangle outside the canvas draws nothing')
  current = { createView: () => ({}) }
  presenter.present(encoder, image, 16, 8, { x: 40, y: 44, width: 32, height: 8 })
  assert.equal(passes.length, 2, 'the next frame, not yet drawn whole, keeps its last image')
  presenter.dispose()
})

/** A presenter over a canvas of 64 × 48 that hands one texture, its present program compiled: the
 *  canvas, the fake device's passes, an encoder and an image to present. */
async function settledPresenter() {
  const current = { createView: () => ({}) }
  const canvas = {
    width: 64,
    height: 48,
    getContext: () => ({ configure() {}, getCurrentTexture: () => current, unconfigure() {} }),
  } as unknown as HTMLCanvasElement
  const { device, passes } = fakeDevice()
  const encoder = device.createCommandEncoder()
  const presenter = createGpuPresenter(device, canvas)
  await pipelinesSettled(device) // the program, asked as the presenter is made
  const image = { createView: () => ({}) } as GPUTexture
  return { canvas, passes, encoder, presenter, image }
}

test('the whole canvas and a view placed on it are drawn by one present program', async () => {
  const { passes, encoder, presenter, image } = await settledPresenter()
  presenter.present(encoder, image, 64, 48)
  presenter.present(encoder, image, 16, 8, { x: 8, y: 4, width: 16, height: 8 })
  const pipelineOf = (pass: (typeof passes)[number]) =>
    pass.commands.find(([name]) => name === 'setPipeline')?.[1][0]
  assert.equal(passes.length, 2)
  assert.ok(pipelineOf(passes[0]))
  assert.equal(pipelineOf(passes[0]), pipelineOf(passes[1]), 'one program, compiled once')
  assert.equal(passes[0].colors[0]?.loadOp, 'clear', 'the whole canvas, cleared first')
  presenter.dispose()
})

test('the canvas’s own view at a rectangle takes the canvas, clears it and places its image; a view after draws over the rest', async () => {
  const { canvas, passes, encoder, presenter, image } = await settledPresenter()
  const viewportOf = (pass: (typeof passes)[number]) =>
    pass.commands.find(([name]) => name === 'setViewport')?.[1].slice(0, 4)
  assert.equal(
    presenter.present(encoder, image, 16, 8, { x: 8, y: 4, width: 16, height: 8 }, true),
    true,
  )
  assert.equal(passes[0].colors[0]?.loadOp, 'clear', 'the canvas cleared first')
  assert.deepEqual(viewportOf(passes[0]), [8, 4, 16, 8], 'its image at its rectangle')
  presenter.present(encoder, image, 16, 8, { x: 32, y: 4, width: 16, height: 8 })
  assert.equal(passes[1].colors[0]?.loadOp, 'load', 'a view placed after keeps it')
  assert.deepEqual(viewportOf(passes[1]), [32, 4, 16, 8])
  assert.deepEqual([canvas.width, canvas.height], [64, 48], 'the canvas at its own size')
  presenter.present(encoder, image, 16, 8, { x: 64, y: 0, width: 16, height: 8 }, true)
  assert.equal(passes.length, 3, 'a rectangle off the canvas still clears it')
  assert.equal(viewportOf(passes[2]), undefined, 'and draws nothing')
  presenter.dispose()
})

test('a view placed on the canvas whose camera keeps its own shape fills its frame black, then its picture', async () => {
  const { passes, encoder, presenter, image } = await settledPresenter()
  presenter.present(encoder, image, 64, 48)
  const at = { x: 32, y: 10, width: 32, height: 8 },
    frame = { x: 32, y: 0, width: 32, height: 28 }
  await presenter.preparePlaced()
  assert.equal(presenter.present(encoder, image, 32, 8, at, false, frame), true)
  const steps = passes[1].commands.flatMap(([name, args]): unknown[] =>
    name === 'setPipeline'
      ? [(args[0] as GPURenderPipelineDescriptor).fragment!.entryPoint]
      : name === 'setScissorRect' || name === 'draw'
        ? [[name, ...args]]
        : [],
  )
  assert.deepEqual(steps, [
    'presentBars',
    ['setScissorRect', 32, 0, 32, 28],
    ['draw', 3, 1, 0, 0],
    'presentAt',
    ['setScissorRect', 32, 10, 32, 8],
    ['draw', 3, 1, 0, 32 + 10 * 65536],
  ])
  assert.equal(passes[1].colors[0]?.loadOp, 'load', 'the rest of the canvas kept')
  presenter.dispose()
})

// A canvas texture taken and never drawn into is shown blank at the end of the task: the present
// program still compiling, none is taken, and the canvas keeps the image it shows.
test('a canvas texture is taken only where the present program draws now: none while it compiles', async () => {
  let taken = 0
  const context = {
    configure() {},
    unconfigure() {},
    getCurrentTexture: () => (taken++, { createView: () => ({}) }),
  }
  const canvas = { width: 8, height: 8, getContext: () => context } as unknown as HTMLCanvasElement
  const { device } = fakeDevice()
  const presenter = createGpuPresenter(device, canvas)
  const image = { createView: () => ({}) } as GPUTexture
  assert.equal(presenter.present(device.createCommandEncoder(), image, 8, 8), false)
  assert.equal(taken, 0, 'compiling: nothing taken')
  await pipelinesSettled(device)
  assert.equal(presenter.present(device.createCommandEncoder(), image, 8, 8), true)
  assert.equal(taken, 1, 'compiled: taken to be drawn into')
  presenter.dispose()
})

/** A presenter over a canvas of 8 × 8 that hands a new texture at each ask, its present program
 *  still compiling, and the fake device it was made on. */
function compilingPresenter() {
  const context = {
    configure() {},
    unconfigure() {},
    getCurrentTexture: () => ({ createView: () => ({}) }),
  }
  const canvas = { width: 8, height: 8, getContext: () => context } as unknown as HTMLCanvasElement
  const { device } = fakeDevice()
  return { device, presenter: createGpuPresenter(device, canvas) }
}

// The frame-difference and atlas views take the canvas's texture and draw their own picture into it,
// no display image (`composeImage`): once submitted, that texture is written. Before, it was still
// handed back by the next frame dropped before its compose, which then presented the plain scene
// over the picture the canvas showed.
test('a canvas texture an image took is written once it is submitted, whatever it drew there: a frame dropped after hands none back', async () => {
  const { device, presenter } = compilingPresenter()
  presenter.targetView(8, 8)
  presenter.submitted()
  assert.equal(presenter.dropped(), undefined, 'nothing taken by the dropped frame')
  presenter.targetView(8, 8)
  assert.notEqual(presenter.dropped(), undefined, 'taken by the frame dropped: handed back')
  await pipelinesSettled(device)
  presenter.dispose()
})

// A view placed on the canvas that takes its texture first in a task puts the canvas's own image
// back first (`keepInto`): asking for it may compose it again and submit, so it is asked only where
// the present program draws now.
test('a view placed on the canvas asks no image to put back while the present program compiles', async () => {
  const { device, presenter } = compilingPresenter()
  let asked = 0
  presenter.keepWith(() => (asked++, false))
  const image = { createView: () => ({}) } as GPUTexture
  presenter.present(device.createCommandEncoder(), image, 2, 2, { x: 0, y: 0, width: 2, height: 2 })
  assert.equal(asked, 0, 'compiling: nothing asked')
  await pipelinesSettled(device)
  presenter.dispose()
})

test('two presenters on one canvas: the first to close, either one, leaves it configured; the last withdraws it', () => {
  for (const firstCloses of [0, 1]) {
    let unconfigured = 0
    const context = {
      configure() {},
      unconfigure: () => void unconfigured++,
    }
    const canvas = {
      width: 1,
      height: 1,
      getContext: () => context,
    } as unknown as HTMLCanvasElement
    const { device } = fakeDevice()
    const presenters = [createGpuPresenter(device, canvas), createGpuPresenter(device, canvas)]
    presenters[firstCloses].dispose()
    assert.equal(unconfigured, 0, 'the other presenter still draws on the canvas')
    presenters[1 - firstCloses].dispose()
    assert.equal(unconfigured, 1)
  }
})
