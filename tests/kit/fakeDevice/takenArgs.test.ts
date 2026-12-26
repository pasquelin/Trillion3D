// The kit's device takes what a call is given at the call, as a device does: a caller that writes
// one scratch list or descriptor again for its next call finds each call recorded, checked and
// run with the values that call gave, a deferred device's included. A row a place the take is
// wired in and a kind of value it takes; how each argument is taken is WebGPU's typing, which the
// compiler holds the kit's tables to (the witnesses at the end).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from './fakeDevice.ts'
import { commandArgs, type PassCommands } from './fakeRenderPass.ts'
import { asWebgpuDevice } from './fakeWebgpuDevice.ts'
import type { FakeBuffer, FakeTexture } from './fakeRecords.ts'
import { taking } from './takenArgs.ts'
import { assertRefused } from '../gpuErrors.ts'
import { BYTES, KEPT, kept, type Calls, type Table } from './webgpuTyping.ts'
import {
  bufferEntry,
  resourceEntry,
} from '../../../packages/sdk-browser/src/gpu/bind/liveEntries.ts'

/** A group whose layout reads no dynamic offset count: the scope checks none. */
const group = {} as GPUBindGroup

/** A view over shared memory, which WebGPU's `AllowSharedBufferSource` takes (`[AllowShared]
 *  ArrayBufferView`): the installed declarations (`GPUAllowSharedBufferSource`, `BufferSource |
 *  SharedArrayBuffer`) lag the specification there. */
const sharedView = (memory: SharedArrayBuffer) =>
  new DataView(memory) as unknown as GPUAllowSharedBufferSource

/** The dynamic offsets each `setBindGroup` among `commands` was recorded with. */
const recordedOffsets = (commands: PassCommands) =>
  commandArgs(commands, 'setBindGroup').map((args) => [...(args[2] as Iterable<number>)])

test('a compute pass records and runs each group set with the offsets of its own call', () => {
  const ran: number[][] = []
  const { device, computePasses } = fakeDevice({
    deferred: true,
    kernel: (_entryPoint, _bind, offsets) => () => void ran.push([...(offsets ?? [])]),
  })
  const encoder = device.createCommandEncoder()
  const pass = encoder.beginComputePass()
  const offsets = [0]
  for (const offset of [0, 256]) {
    offsets[0] = offset
    pass.setBindGroup(0, group, offsets)
    pass.dispatchWorkgroups(1)
  }
  pass.end()
  device.queue.submit([encoder.finish()])
  assert.deepEqual(recordedOffsets(computePasses[0].commands), [[0], [256]], 'compute offsets')
  assert.deepEqual(ran, [[0], [256]], 'kernel offsets')
})

test('a render pass and a bundle record each group set with the offsets of its own call', () => {
  const { device, passes } = fakeDevice()
  const bundle = device.createRenderBundleEncoder({ colorFormats: ['rgba8unorm'] })
  const pass = device.createCommandEncoder().beginRenderPass({ colorAttachments: [] })
  // A typed array, with its start and length: the form a Dawn device takes it in.
  const offsets = new Uint32Array(1)
  for (const offset of [0, 256]) {
    offsets[0] = offset
    pass.setBindGroup(0, group, offsets, 0, 1)
    bundle.setBindGroup(0, group, offsets, 0, 1)
  }
  offsets[0] = 512
  pass.executeBundles([bundle.finish()])
  pass.end()
  assert.deepEqual(
    recordedOffsets(passes[0].commands),
    [[0], [256], [0], [256]],
    'render and bundle offsets',
  )
})

test('a render pass begun with an empty colour slot records it null, as a device converts it', () => {
  const { device, passes } = fakeDevice()
  device
    .createCommandEncoder()
    .beginRenderPass({ colorAttachments: [undefined] })
    .end()
  assert.deepEqual(passes[0].colors, [null], 'empty slots')
})

test('a creation and a queue write keep the values of their call, though the caller fills its descriptors again', () => {
  const kit = fakeDevice()
  const { device } = kit
  const usage = GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
  const texture = device.createTexture({ size: [2, 1], format: 'r32uint', usage })
  // One descriptor of each kind, filled again, in place, for the second call.
  const binding: GPUBufferBindingLayout = {}
  const groupLayout = {
    entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: binding }],
  }
  const written: GPUTexelCopyBufferLayout = {}
  for (const n of [1, 2]) {
    binding.type = n === 1 ? 'uniform' : 'read-only-storage'
    device.createBindGroupLayout(groupLayout)
    written.bytesPerRow = 256 * n
    device.queue.writeTexture({ texture }, new Uint32Array(n), written, [n, 1])
  }
  assert.deepEqual(
    kit.bindGroupLayouts.map((made) => [...made.entries][0].buffer?.type),
    ['uniform', 'read-only-storage'],
    'group layouts',
  )
  assert.deepEqual(
    kit.textureWrites.map((write) => write.layout.bytesPerRow),
    [256, 512],
    'texture writes',
  )
})

test('a group holds what its entries answered at its creation, and a pipeline the constants of its call', () => {
  const { device, bindGroups, computePipelines } = fakeDevice()
  const [a, b] = ['a', 'b'].map((label) =>
    device.createBuffer({ label, size: 1024, usage: GPUBufferUsage.UNIFORM }),
  )
  const [front, back] = [{}, {}] as GPUTextureView[]
  const owner = { buffer: a, offset: 256, size: 64, view: front }
  // A binding and constants of the caller's own, filled again after the call.
  const plain = { buffer: a, offset: 0 },
    constants = { A: 1 }
  device.createBindGroup({
    layout: {} as GPUBindGroupLayout,
    entries: [
      bufferEntry(
        0,
        () => owner.buffer,
        () => owner.offset,
        () => owner.size,
      ),
      resourceEntry(1, () => owner.view),
      { binding: 2, resource: plain },
    ],
  })
  const module = device.createShaderModule({ code: '' })
  device.createComputePipeline({ layout: 'auto', compute: { module, constants } })
  Object.assign(owner, { buffer: b, offset: 512, size: 128, view: back })
  plain.offset = 768
  constants.A = 2
  const [live, viewed, own] = [...bindGroups[0].entries]
  assert.deepEqual(own.resource, { buffer: a, offset: 0 }, 'buffer binding')
  const { buffer, offset, size } = live.resource as GPUBufferBinding
  assert.deepEqual(
    [buffer === a, offset, size, viewed.resource === front],
    [true, 256, 64, true],
    'live entries',
  )
  assert.deepEqual(computePipelines[0].compute.constants, { A: 1 }, 'constants')
})

test('a texture copy records the extent its call gave, a typed list read as the sequence it holds', () => {
  const { device, textureCopies } = fakeDevice()
  const usage = GPUTextureUsage.COPY_SRC | GPUTextureUsage.COPY_DST
  const [from, to] = ['a', 'b'].map((label) =>
    device.createTexture({ label, size: [4, 1], format: 'r32uint', usage }),
  )
  const size = Uint32Array.of(1, 1)
  device.createCommandEncoder().copyTextureToTexture({ texture: from }, { texture: to }, size)
  size[0] = 2
  assert.deepEqual(textureCopies[0].size, [1, 1], 'texture copies')
})

test("a view is made of its descriptor as the call gave it: the caller's own stays as written", () => {
  const { device } = fakeDevice()
  const usage = GPUTextureUsage.TEXTURE_BINDING
  const texture = device.createTexture({ size: [1, 1], format: 'r32uint', usage })
  const descriptor: GPUTextureViewDescriptor = { dimension: '2d' }
  texture.createView(descriptor)
  assert.deepEqual(descriptor, { dimension: '2d' }, 'views')
})

test('a copy is checked on the arguments the device took: a typed extent of three rows needs its bytesPerRow', () => {
  const { device } = fakeDevice()
  const usage = GPUTextureUsage.COPY_SRC
  const texture = device.createTexture({ size: [4, 3], format: 'r32uint', usage })
  const buffer = device.createBuffer({ size: 4096, usage: GPUBufferUsage.COPY_DST })
  const encoder = device.createCommandEncoder()
  assertRefused(
    () => encoder.copyTextureToBuffer({ texture }, { buffer }, Uint32Array.of(4, 3)),
    /bytesPerRow missing for 3 rows/,
    'typed extent refused',
  )
})

test('a call that would record bytes, and a device call with no entry, are refused where each is wrapped', () => {
  assert.throws(() => taking({ writeBuffer() {} }, []), /would record bytes/, 'recorded bytes')
  const made = () => asWebgpuDevice({ importExternalTexture() {} })
  assert.throws(made, /no entry in CALLS/, 'no entry')
})

test('a creation is taken before it is checked: its descriptor read once, the buffer made of the size checked', () => {
  const { device, buffers } = fakeDevice()
  let reads = 0
  // A size read again after its check would be made 6, a size the check never saw.
  const descriptor = {
    usage: GPUBufferUsage.STORAGE,
    get size() {
      return ++reads === 1 ? 16 : 6
    },
  }
  device.createBuffer(descriptor)
  assert.equal(reads, 1, 'read once, at the call')
  assert.equal(buffers.at(-1)!.size, 16, 'made of what was checked')
})

test('a queue write reads a SharedArrayBuffer and a DataView by their bytes, a window past the view refused', () => {
  const kit = fakeDevice()
  const { device } = kit
  const buffer = device.createBuffer({ size: 16, usage: GPUBufferUsage.COPY_DST })
  const shared = new SharedArrayBuffer(8)
  new Uint8Array(shared).set([1, 2, 3, 4, 5, 6, 7, 8])
  device.queue.writeBuffer(buffer, 0, shared, 4, 4)
  device.queue.writeBuffer(buffer, 4, sharedView(shared), 4)
  assert.deepEqual(
    kit.writes.map((write) => [...write.data]),
    [
      [5, 6, 7, 8],
      [5, 6, 7, 8],
    ],
  )
  assert.deepEqual(
    [...(buffer as unknown as FakeBuffer).data.subarray(0, 8)],
    [5, 6, 7, 8, 5, 6, 7, 8],
  )
  const view = new DataView(new ArrayBuffer(16), 0, 4)
  assert.throws(() => device.queue.writeBuffer(buffer, 8, view, 0, 8), /larger than data's size/)
  const usage = GPUTextureUsage.COPY_DST
  const texture = device.createTexture({ size: [2, 1], format: 'r32uint', usage })
  const texels = new SharedArrayBuffer(8)
  new Uint32Array(texels).set([7, 9])
  for (const data of [texels, sharedView(texels)])
    device.queue.writeTexture({ texture }, data, { bytesPerRow: 256 }, [2, 1])
  assert.deepEqual([...(texture as unknown as FakeTexture).words!], [7, 9])
  assert.deepEqual(
    kit.textureWrites.map((write) => [...write.data]),
    [
      [7, 0, 0, 0, 9, 0, 0, 0],
      [7, 0, 0, 0, 9, 0, 0, 0],
    ],
  )
  // A piece of a table handed over whole: the write keeps the rows it sends, never the table.
  const table = Uint32Array.from({ length: 1 << 16 }, (_, i) => i),
    tall = device.createTexture({ size: [2, 3], format: 'r32uint', usage })
  device.queue.writeTexture({ texture: tall }, table, { offset: 1024, bytesPerRow: 256 }, [2, 3])
  const { data, layout, source } = kit.textureWrites.at(-1)!
  assert.deepEqual([data.length, data[0], layout], [130, 256, { offset: 0, bytesPerRow: 256 }])
  assert.equal(source, table.buffer)
  assert.deepEqual([...(tall as unknown as FakeTexture).words!], [256, 257, 320, 321, 384, 385])
  // A compressed format's rows are of blocks of four texels: two rows of two blocks, sixteen bytes
  // each, a layer.
  const blocks = Uint8Array.from({ length: 4096 }, (_, i) => i),
    packed = device.createTexture({ size: [8, 8, 2], format: 'bc7-rgba-unorm', usage })
  const at = { offset: 512, bytesPerRow: 256, rowsPerImage: 2 }
  device.queue.writeTexture({ texture: packed }, blocks, { ...at }, [8, 8])
  device.queue.writeTexture({ texture: packed }, blocks, { ...at }, [8, 8, 2])
  assert.deepEqual(
    kit.textureWrites.slice(-2).map((write) => [write.data.length, write.layout.offset]),
    [
      [256 + 32, 0],
      [3 * 256 + 32, 0],
    ],
  )
})

// The compile-time witnesses: each line below is a mistake in WebGPU's typing as the kit writes it
// (`webgpuTyping.ts`), which `tsc` must refuse — an unused `@ts-expect-error` fails it, so each
// proves the check live.
const bufferTable = { buffer: KEPT, offset: KEPT, size: KEPT } as const
// @ts-expect-error a member WebGPU declares, missing
void ({ r: KEPT, g: KEPT, b: KEPT } satisfies Table<GPUColorDict>)
// @ts-expect-error a member WebGPU does not declare
void ({ r: KEPT, g: KEPT, b: KEPT, a: KEPT, w: KEPT } satisfies Table<GPUColorDict>)
// @ts-expect-error a dictionary typed as kept
void ({ color: KEPT, alpha: KEPT } satisfies Table<GPUBlendState>)
// @ts-expect-error a kept member typed as a dictionary
void ({ buffer: { x: KEPT }, offset: KEPT, size: KEPT } satisfies Table<GPUBufferBinding>)
// @ts-expect-error a record typed as kept
void ({ module: KEPT, entryPoint: KEPT, constants: KEPT } satisfies Table<GPUProgrammableStage>)
// @ts-expect-error a union of GPU objects and a dictionary, without the member that tells them
void ({ binding: KEPT, resource: bufferTable } satisfies Table<GPUBindGroupEntry>)
// @ts-expect-error a union told by a member a GPU object holds too
void ({ at: [{ size: KEPT }, 'size'] } satisfies Table<{ at: GPUBuffer | { size: number } }>)
// @ts-expect-error a union told by a member its dictionary may leave out
void ({ binding: KEPT, resource: [bufferTable, 'offset'] } satisfies Table<GPUBindGroupEntry>)
// @ts-expect-error bytes at a dictionary's member
void ({ data: BYTES } satisfies Table<{ data: ArrayBuffer }>)
// @ts-expect-error a typed list typed as kept
void ({ setBindGroup: [KEPT, KEPT, KEPT, KEPT, KEPT] } satisfies Calls<GPURenderPassEncoder>)
// @ts-expect-error a write's bytes typed as kept
void ({ writeBuffer: [KEPT, KEPT, KEPT, KEPT, KEPT] } satisfies Calls<GPUQueue>)
// @ts-expect-error a call the interface does not declare
void ({ createBufer: [bufferTable] } satisfies Calls<GPUDevice>)
// @ts-expect-error a call that takes a dictionary, named as one whose every argument is kept
void kept<GPUCommandEncoder>('beginRenderPass')
// @ts-expect-error a call that takes bytes, named as one whose every argument is kept
void kept<GPUQueue>('writeBuffer')
// @ts-expect-error a member that is no call, named as one
void kept<GPURenderPassEncoder>('label')
