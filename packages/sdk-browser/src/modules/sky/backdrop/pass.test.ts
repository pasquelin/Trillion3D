// The backdrop's draws of one frame each write a block of their own — every lit view (the main one, a
// planar reflection's) and every face of a captured scene draws before the submit that reads them,
// and a write lands before it: one block would hold the last draw's alone —, each its own view's
// matrix and eye; the next frame writes again from the first; within the sky pass it is drawn by the
// program of that pass's targets, its feedback target written none; a draw allocates nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { leastHeapGrowth } from '../../../../../sdk-core/src/runtime/collect.fixture.ts'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { FEEDBACK_FORMAT } from '../../../scene/targetFormats.ts'
import {
  backdropHolds,
  drawBackdrop,
  encodeBackdropPass,
  backdropInPass,
  backdropPass,
  type BackdropDraw,
} from './pass.ts'
import { BACKDROP_LAYOUT } from './backdropWgsl.ts'
import { noteFirstImage, pipelinesCompiling } from '../../../lighting/deferred/compileLedger.ts'

const draw = (frame: number): BackdropDraw => ({
  inverseViewProj: new Float64Array(16),
  eye: [0, 0, 0],
  perspective: 1,
  picture: {} as GPUTextureView,
  turn: [0, 1],
  scale: 1,
  size: [4, 4],
  frame,
})

const TARGET = {} as GPUTextureView

test('each draw of a frame writes its own block, the next frame from the first again', async () => {
  const { device, land } = gatedDevice(BACKEND)
  const written: { buffer: GPUBuffer; offset: number }[] = []
  const write = device.queue.writeBuffer.bind(device.queue)
  device.queue.writeBuffer = (...args: Parameters<GPUQueue['writeBuffer']>) => {
    written.push({ buffer: args[0], offset: args[1] })
    return write(...args)
  }
  const holds = backdropHolds()
  const encoder = device.createCommandEncoder()
  const encode = (view: BackdropDraw) =>
    encodeBackdropPass(device, holds, encoder, view, TARGET, TARGET)
  assert.equal(encode(draw(1)), false, 'its program compiling')
  await land()
  for (let view = 0; view < 6; view++) encode(draw(1))
  encode(draw(2))
  const offsets = written.map(({ offset }) => offset)
  assert.equal(new Set(offsets.slice(0, 6)).size, 6, `six blocks in one frame: ${offsets}`)
  assert.equal(offsets[6], 0, 'the next frame writes from the first')
  assert.equal(written[6]!.buffer, holds.buffer, 'in the buffer grown for six')
})

test('each view’s block holds its own matrix and eye, an orthographic one’s weight 0', async () => {
  const { device, land } = gatedDevice(BACKEND)
  const blocks: Float32Array[] = []
  const write = device.queue.writeBuffer.bind(device.queue)
  device.queue.writeBuffer = (...args: Parameters<GPUQueue['writeBuffer']>) => {
    blocks.push(new Float32Array((args[2] as Float32Array).slice()))
    return write(...args)
  }
  const holds = backdropHolds()
  const encode = (view: BackdropDraw) =>
    encodeBackdropPass(device, holds, device.createCommandEncoder(), view, TARGET, TARGET)
  encode(draw(1))
  await land()
  blocks.length = 0
  const main = { ...draw(1), inverseViewProj: new Float64Array(16).fill(1), eye: [1, 2, 3] }
  const mirror = { ...draw(1), inverseViewProj: new Float64Array(16).fill(2), eye: [1, -2, 3] }
  const ortho = { ...draw(1), perspective: 0 }
  for (const view of [main, mirror, ortho]) encode(view)
  const { at } = BACKDROP_LAYOUT
  assert.deepEqual([...blocks[0]!.subarray(at.eye, at.eye + 4)], [1, 2, 3, 1])
  assert.deepEqual([...blocks[1]!.subarray(at.eye, at.eye + 4)], [1, -2, 3, 1], 'the mirror’s eye')
  assert.equal(blocks[1]![at.inverseViewProj], 2, 'and its matrix')
  assert.equal(blocks[2]![at.eye + 3], 0, 'an orthographic view')
})

test('within the sky pass it is drawn by the program of its targets, the feedback written none', async () => {
  const { device, land } = gatedDevice(BACKEND)
  const holds = backdropHolds()
  const set: GPURenderPipelineDescriptor[] = []
  const pass = {
    setPipeline: (pipeline: GPURenderPipelineDescriptor) => void set.push(pipeline),
    setBindGroup() {},
    draw() {},
  } as unknown as GPURenderPassEncoder
  assert.equal(drawBackdrop(device, holds, pass, draw(1), true), false, 'its program compiling')
  backdropPass(device)
  await land()
  assert.equal(drawBackdrop(device, holds, pass, draw(1), true), true)
  assert.equal(drawBackdrop(device, holds, pass, draw(1), false), true)
  const [inSky, alone] = set.map((pipeline) => [...pipeline.fragment!.targets])
  assert.deepEqual(inSky![1], { format: FEEDBACK_FORMAT, writeMask: 0 })
  assert.equal(alone!.length, 1, 'alone: the lit image only')
})

// The pass of its own draws the backdrop while the program within the sky pass compiles: no frame is
// held for it (`pipelinesCompiling`), the image swaps to it once it landed.
test('the program within a sky pass whose feedback target is bound is started where one first draws it, no frame held, the one alone asked before the first image', async () => {
  const { device, land } = gatedDevice(BACKEND)
  backdropPass(device)
  assert.equal(
    pipelinesCompiling(device),
    true,
    'alone, before the first image: prepare waits for it',
  )
  await land()
  assert.equal(backdropInPass(device, false), true, 'alone, or in a sky pass with no feedback')
  assert.equal(backdropInPass(device, true), false, 'with feedback: started now, compiling')
  assert.equal(
    pipelinesCompiling(device),
    false,
    'no frame waits for it: the pass of its own draws',
  )
  await land()
  assert.equal(backdropInPass(device, true), true)
})

test('a draw of the backdrop allocates nothing', async () => {
  const { device, land } = gatedDevice(BACKEND)
  const holds = backdropHolds()
  encodeBackdropPass(device, holds, device.createCommandEncoder(), draw(1), TARGET, TARGET)
  await land()
  device.queue.writeBuffer = () => {}
  const pass = {
    setViewport() {},
    setPipeline() {},
    setBindGroup() {},
    draw() {},
    end() {},
  }
  const encoder = { beginRenderPass: () => pass } as unknown as GPUCommandEncoder
  const view = draw(1)
  let frame = 1
  const least = leastHeapGrowth(() => {
    view.frame = frame++
    encodeBackdropPass(device, holds, encoder, view, TARGET, TARGET)
  })
  assert.ok(least < 50_000, `${least} bytes over ten thousand draws`)
})

// After the session's first image the pass's program alone is started too, never asked: a backdrop
// that appears then holds no frame.
test('the program alone, asked after the first image, is started: no frame waits for it', async () => {
  const { device, land } = gatedDevice(BACKEND)
  noteFirstImage(device)
  const pass = backdropPass(device)
  assert.deepEqual([pass.ready, pass.pending], [false, true], 'compiling')
  assert.equal(pipelinesCompiling(device), false, 'no frame held for it')
  await land()
  assert.equal(backdropPass(device).ready, true)
})
