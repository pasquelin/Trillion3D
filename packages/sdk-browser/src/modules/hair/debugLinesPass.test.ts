// The lines pass of the debug views holds no image for its programs, as a diagnostic view's screen
// pass (`screenPassReady`): its two line pipelines are started, never asked, the text drawn from the
// image they landed; and a view's text, which hands no box (`NO_BOXES`), compiles none of the boxes'
// kernels. Before, the lines were asked and each box kernel was asked at every image whatever the
// boxes: a shadow map view landing between two barrier images held the next ones empty while they
// compiled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import {
  heldCompiles,
  noteFirstImage,
  pipelinesCompiling,
} from '../../lighting/deferred/compileLedger.ts'
import {
  gatedDevice,
  NO_GATE,
  tellingGate,
} from '../../lighting/deferred/gatedDevice.fixture.ts'
import { createDebugLines, DEBUG_COLORS } from '../../diagnostic/see/debugLines.ts'
import { DISPLAY_FORMAT } from '../../scene/targetFormats.ts'
import { createDebugLinesGpu } from './debugLinesPass.ts'

/** The clip from the world relative to the eye: none. */
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

test("a view's text holds no image for the lines' programs and compiles no box kernel", async () => {
  installGpuGlobals()
  const { device, land, compiled, commands } = gatedDevice()
  const display = device
    .createTexture({
      size: [8, 8],
      format: DISPLAY_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    })
    .createView()
  const pass = createDebugLinesGpu(device, NO_GATE)
  const lines = createDebugLines()
  const draw = () => {
    lines.begin([0, 0, 0])
    lines.pixel(0, 0, 4, 4, DEBUG_COLORS.green)
    const encoder = device.createCommandEncoder()
    pass.encode(encoder, display, [8, 8], IDENTITY, lines, {})
    device.queue.submit([encoder.finish()])
  }
  assert.equal(pipelinesCompiling(device), false, 'made: no image waits for its lines')
  const before = commands.length
  draw()
  assert.equal(pipelinesCompiling(device), false, 'compiling: no image held for them')
  assert.ok(
    !commands.slice(before).some((command) => command.includes('debug lines')),
    'compiling: the text not drawn',
  )
  await land()
  const landed = commands.length
  draw()
  assert.ok(
    commands.slice(landed).some((command) => command.includes('debug lines')),
    'landed: the text drawn from this image',
  )
  assert.deepEqual(compiled, { sync: 0, async: 2 }, "the two lines' pipelines alone, off the frame")
})

// A view whose boxes are turned on after the first image (the deep shadows' slots, the macro groups,
// the voxel nodes) swaps their kernel in: no frame held while it compiles, its boxes drawn from the
// image it landed, which its landing tells the gate. Before, the kernel was asked (`get`): each image
// was held while it compiled.
test('a kind of box turned on after the first image holds no frame for its kernel', async () => {
  installGpuGlobals()
  const { device, land, commands } = gatedDevice()
  const display = device
    .createTexture({
      size: [8, 8],
      format: DISPLAY_FORMAT,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    })
    .createView()
  const gate = tellingGate()
  const pass = createDebugLinesGpu(device, gate)
  const lines = createDebugLines()
  const aabb = device.createBuffer({ size: 64, usage: GPUBufferUsage.STORAGE })
  const draw = (boxes: Parameters<typeof pass.encode>[5]) => {
    lines.begin([0, 0, 0])
    const encoder = device.createCommandEncoder()
    pass.encode(encoder, display, [8, 8], IDENTITY, lines, boxes)
    device.queue.submit([encoder.finish()])
  }
  // The lines' own pipelines landed first: what follows is the box kernel's alone.
  draw({})
  await land()
  noteFirstImage(device)
  gate.told.length = 0
  const before = commands.length
  draw({ macro: { count: 2, aabb } })
  assert.equal(pipelinesCompiling(device), false, 'compiling: no image held for the kernel')
  assert.deepEqual(heldCompiles(device), [], 'compiling: nothing the frames wait for')
  assert.ok(
    !commands.slice(before).some((command) => command.endsWith('debug lines macro')),
    'compiling: no box drawn',
  )
  await land()
  assert.deepEqual(gate.told, [CAUSE.programLanded], 'landed: told the gate once')
  const landed = commands.length
  draw({ macro: { count: 2, aabb } })
  assert.ok(
    commands.slice(landed).some((command) => command.endsWith('debug lines macro')),
    'landed: the boxes drawn from this image',
  )
})
