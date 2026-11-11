// The backdrop's draws of one frame each write a block of their own — every lit view (the main one, a
// planar reflection's) and every face of a captured scene draws before the submit that reads them,
// and a write lands before it: one block would hold the last draw's alone —, each its own view's
// matrix and eye; the next frame writes again from the first; a draw allocates nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { getHeapStatistics, setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { backdropHolds, encodeBackdropPass, type BackdropDraw } from './pass.ts'
import { BACKDROP_LAYOUT } from './backdropWgsl.ts'

const draw = (frame: number): BackdropDraw => ({
  inverseViewProj: new Float64Array(16),
  eye: [0, 0, 0],
  perspective: true,
  picture: {} as GPUTextureView,
  turn: [0, 1],
  scale: 1,
  most: 1,
  hdr: {} as GPUTextureView,
  depth: {} as GPUTextureView,
  size: [4, 4],
  frame,
})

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
  assert.equal(encodeBackdropPass(device, holds, encoder, draw(1)), false, 'its program compiling')
  await land()
  for (let view = 0; view < 6; view++) encodeBackdropPass(device, holds, encoder, draw(1))
  encodeBackdropPass(device, holds, encoder, draw(2))
  const offsets = written.map(({ offset }) => offset)
  assert.equal(new Set(offsets.slice(0, 6)).size, 6, `six blocks in one frame: ${offsets}`)
  assert.equal(offsets[6], 0, 'the next frame writes from the first')
  assert.equal(written[6]!.buffer, holds.buffer, 'in the buffer grown for six')
})

test('each view’s block holds its own matrix and eye, an orthographic one’s flagged', async () => {
  const { device, land } = gatedDevice(BACKEND)
  const blocks: Float32Array[] = []
  const write = device.queue.writeBuffer.bind(device.queue)
  device.queue.writeBuffer = (...args: Parameters<GPUQueue['writeBuffer']>) => {
    blocks.push(new Float32Array((args[2] as Float32Array).slice()))
    return write(...args)
  }
  const holds = backdropHolds()
  encodeBackdropPass(device, holds, device.createCommandEncoder(), draw(1))
  await land()
  blocks.length = 0
  const main = { ...draw(1), inverseViewProj: new Float64Array(16).fill(1), eye: [1, 2, 3] }
  const mirror = { ...draw(1), inverseViewProj: new Float64Array(16).fill(2), eye: [1, -2, 3] }
  const ortho = { ...draw(1), perspective: false }
  for (const view of [main, mirror, ortho])
    encodeBackdropPass(device, holds, device.createCommandEncoder(), view)
  const { at } = BACKDROP_LAYOUT
  assert.deepEqual([...blocks[0]!.subarray(at.eye, at.eye + 4)], [1, 2, 3, 1])
  assert.deepEqual([...blocks[1]!.subarray(at.eye, at.eye + 4)], [1, -2, 3, 1], 'the mirror’s eye')
  assert.equal(blocks[1]![at.inverseViewProj], 2, 'and its matrix')
  assert.equal(blocks[2]![at.eye + 3], 0, 'an orthographic view')
})

test('a draw of the backdrop allocates nothing', async () => {
  const { device, land } = gatedDevice(BACKEND)
  const holds = backdropHolds()
  encodeBackdropPass(device, holds, device.createCommandEncoder(), draw(1))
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
  const run = () => {
    view.frame = frame++
    encodeBackdropPass(device, holds, encoder, view)
  }
  setFlagsFromString('--expose-gc')
  const gc = runInNewContext('gc') as () => void
  let least = Infinity
  for (let round = 0; round < 5; round++) {
    for (let i = 0; i < 20_000; i++) run()
    gc()
    const before = getHeapStatistics().used_heap_size
    for (let i = 0; i < 10_000; i++) run()
    least = Math.min(least, getHeapStatistics().used_heap_size - before)
  }
  assert.ok(least < 50_000, `${least} bytes over ten thousand draws`)
})
