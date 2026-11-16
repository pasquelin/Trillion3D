import assert from 'node:assert/strict'
import test from 'node:test'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyAllRetired, openEncoder } from '../../../gpu/core/frameRetire.ts'
import { createGpuLines, gpuLineColor, gpuLineSink } from './gpuLines.ts'

test('a colour is the bytes r, g, b, a of a word', () => {
  assert.equal(gpuLineColor(1, 1, 0), '4278255615u')
})

test('the sink appends with one atomic count and drops what is past the capacity', () => {
  const code = wgslProgram(
    '@compute @workgroup_size(1) fn main(){gpuLineRect(vec2f(0.0),vec2f(1.0),1u);}',
    [gpuLineSink(3, 4)],
  )
  assert.match(code, /@binding\(3\) var<storage,read_write> sinkLines:array<DebugLine>/)
  assert.match(code, /@binding\(4\) var<storage,read_write> sinkCount:atomic<u32>/)
  assert.match(code, /if\(at<arrayLength\(&sinkLines\)\)\{sinkLines\[at\]=line;\}/)
})

test('a filled quad is one pixel line as wide as the quad', () => {
  assert.match(
    gpuLineSink(0, 1).text,
    /fn gpuLineFilled\(lo:vec2f,hi:vec2f,color:u32\)\{\n let middle=0\.5\*\(lo\.y\+hi\.y\);/,
  )
})

test('the lines a kernel appends are given back retired with the image that may name them', () => {
  installGpuGlobals()
  const gpu = fakeDevice()
  const device = gpu.device as unknown as GPUDevice
  const before = gpu.buffers.length
  const lines = createGpuLines(device, 4)
  lines.uniform('view', new ArrayBuffer(16))
  const made = gpu.buffers.slice(before)
  assert.equal(made.length, 4, 'the lines, their count, the arguments and a uniform')
  openEncoder(device, () => device.createCommandEncoder())
  lines.dispose()
  const destroyed = () => made.filter((buffer) => gpu.destroyed.includes(buffer)).length
  assert.equal(destroyed(), 0, 'none destroyed while an image may name them')
  destroyAllRetired(device)
  assert.equal(destroyed(), 4, 'all destroyed once no image may')
})
