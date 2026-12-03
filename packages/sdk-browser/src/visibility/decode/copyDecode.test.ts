// A session that draws copies of models' instances decodes its clusters with the copies' variant,
// which binds the copies' fade groups as an eighth buffer, once it draws a copy, the variant is
// compiled and the fade groups are made (`decodeOf`); the plain decode of seven buffers, which never
// binds them, otherwise — a copy drawn the while without its random number and fade.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { RASTER_PASS_MAIN } from '../raster/contract.ts'
import { decodeOf } from '../passes/binning.ts'
import { createGpuDecode, type DecodeInputs, type GpuDecode } from './decode.ts'

/** The buffers a decode reads and writes, each its own, the fade groups' among them. */
function inputsOf(device: GPUDevice): DecodeInputs {
  const buffer = (label: string) =>
    device.createBuffer({
      label,
      size: 256,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.INDIRECT,
    })
  return {
    visible: buffer('visible'),
    info: buffer('info'),
    rootWorlds: buffer('worlds'),
    placements: buffer('placements'),
    outputs: buffer('outputs'),
    pages: buffer('pages'),
    work: buffer('work'),
    fades: buffer('fades'),
    args: buffer('args'),
  }
}

/** A compute pass that takes every call and does nothing. */
const compute = {
  setBindGroup() {},
  setPipeline() {},
  dispatchWorkgroups() {},
  dispatchWorkgroupsIndirect() {},
} as unknown as GPUComputePassEncoder

test('the plain decode binds seven buffers and never the fade groups; the copies’ variant binds them eighth', async () => {
  for (const copies of [false, true]) {
    const fake = fakeDevice()
    const decode = createGpuDecode(fake.device, copies)
    await decode.prepare()
    const inputs = inputsOf(fake.device)
    decode.encode(compute, RASTER_PASS_MAIN, inputs)
    // The plan's group binds three buffers; the decode's, the others.
    const made = fake.bindGroups.find((group) => [...group.entries].length !== 3)!
    const layout = made.layout as unknown as GPUBindGroupLayoutDescriptor
    const bound = [...made.entries].map((entry) => (entry.resource as GPUBufferBinding).buffer)
    const kinds = copies ? 8 : 7
    assert.equal([...layout.entries].length, kinds, `copies ${copies}: the layout`)
    assert.equal(bound.length, kinds, `copies ${copies}: the group`)
    assert.equal(bound.includes(inputs.fades!), copies, `copies ${copies}: the fade groups`)
  }
})

test('a session decodes with the copies’ variant once it draws a copy, the variant is compiled and the fade groups are made; with the plain decode the while', () => {
  const plain = { name: 'plain' } as unknown as GpuDecode,
    variant = { ready: false }
  const vis = {
    drawsCopies: false,
    gpuDecode: plain,
    gpuCopyDecode: variant as unknown as GpuDecode,
    placementGpu: { fades: {} as object | undefined },
  }
  const chosen = () => decodeOf({ vis } as never)
  assert.equal(chosen(), plain, 'no copy drawn')
  vis.drawsCopies = true
  assert.equal(chosen(), plain, 'the variant compiling')
  variant.ready = true
  assert.equal(chosen(), variant, 'compiled: the copies’ variant')
  vis.placementGpu.fades = undefined
  assert.equal(chosen(), plain, 'no fade groups made: none to bind')
  vis.placementGpu.fades = {}
  vis.drawsCopies = false
  assert.equal(chosen(), plain, 'compiled, but no copy drawn')
})
