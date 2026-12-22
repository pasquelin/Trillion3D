// The kit's device validates as WebGPU does (`validation.ts`): each rule refuses the call a real
// device refuses — by its name — and lets the valid twin through, on `fakeDevice` alone and as a
// backend runs on it (`BACKEND`) alike. The first case is the device loss a unit test once missed: an sRGB view of a storage
// texture that inherits the texture's usage, storage binding included.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from './fakeDevice.ts'
import { BACKEND } from './fakeRecords.ts'
import { assertRefused } from '../gpuErrors.ts'

const T = () => GPUTextureUsage,
  B = () => GPUBufferUsage

/** A storage texture viewed in sRGB, as a material mip chain is (`texture/mips.ts`). */
const chain = (device: GPUDevice, mipLevelCount = 1) =>
  device.createTexture({
    size: [4, 4],
    format: 'rgba8unorm',
    viewFormats: ['rgba8unorm-srgb'],
    mipLevelCount,
    usage: T().STORAGE_BINDING | T().TEXTURE_BINDING,
  })

test('an sRGB view of a storage texture names its usage: inherited, storage binding is refused', () => {
  for (const device of [fakeDevice().device, fakeDevice(BACKEND).device]) {
    const texture = chain(device)
    assertRefused(
      () => texture.createView({ format: 'rgba8unorm-srgb' }),
      /includes StorageBinding, incompatible with the format/,
    )
    texture.createView({ format: 'rgba8unorm-srgb', usage: T().TEXTURE_BINDING })
    texture.createView()
  }
})

test('a texture holds a usage its format takes, sRGB twins as views, a chain its size allows', () => {
  const { device } = fakeDevice()
  const make = (d: Partial<GPUTextureDescriptor>) =>
    device.createTexture({ size: [4, 4], format: 'rgba8unorm', usage: T().TEXTURE_BINDING, ...d })
  const storage = T().STORAGE_BINDING
  assertRefused(() => make({ format: 'rgba8unorm-srgb', usage: storage }), /StorageBinding/)
  assertRefused(() => make({ format: 'depth32float', usage: storage }), /StorageBinding/)
  assertRefused(() => make({ format: 'rgba8snorm', usage: T().RENDER_ATTACHMENT }), /RenderAtt/)
  assertRefused(() => make({ viewFormats: ['bgra8unorm'] }), /by more than -srgb/)
  assertRefused(() => make({ mipLevelCount: 4 }), /past the full chain \(3\)/)
  assertRefused(() => make({ size: [0, 4] }), /an empty side/)
  assertRefused(() => make({ usage: 0 }), /usage is 0/)
  make({ format: 'rgba8unorm', usage: storage | T().RENDER_ATTACHMENT, mipLevelCount: 3 })
  make({ format: 'depth32float', usage: T().RENDER_ATTACHMENT, viewFormats: [] })
  make({ viewFormats: ['rgba8unorm-srgb'] })
})

test("a view reads a format the texture lists, within the texture's usage, mips and layers", () => {
  const { device } = fakeDevice()
  const texture = chain(device, 3)
  assertRefused(() => texture.createView({ format: 'bgra8unorm' }), /nor one of its viewFormats/)
  assertRefused(
    () => texture.createView({ usage: T().RENDER_ATTACHMENT }),
    /not within the texture's/,
  )
  assertRefused(() => texture.createView({ baseMipLevel: 2, mipLevelCount: 2 }), /mips 2\+2 past/)
  texture.createView({ baseMipLevel: 2, mipLevelCount: 1 })
  const layered = device.createTexture({
    size: [4, 4, 2],
    format: 'r32float',
    usage: T().TEXTURE_BINDING,
  })
  assertRefused(() => layered.createView({ baseArrayLayer: 2 }), /layers 2\+0 past/)
  assertRefused(() => layered.createView({ dimension: 'cube' }), /layers 0\+6 past/)
  layered.createView({ dimension: '2d', baseArrayLayer: 1 })
})

test('a group binds each entry with a resource of its kind, usage, format and alignment', () => {
  const { device } = fakeDevice()
  const visibility = GPUShaderStage.COMPUTE
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility, buffer: { type: 'uniform' } },
      { binding: 1, visibility, storageTexture: { format: 'rgba8unorm' } },
      { binding: 2, visibility, texture: {} },
    ],
  })
  const uniform = device.createBuffer({ size: 512, usage: B().UNIFORM }),
    storage = device.createBuffer({ size: 512, usage: B().STORAGE })
  const texture = chain(device, 2)
  const level = texture.createView({ mipLevelCount: 1 }),
    srgb = texture.createView({ format: 'rgba8unorm-srgb', usage: T().TEXTURE_BINDING })
  const group = (buffer: GPUBufferBinding, stored: unknown, sampled: unknown) =>
    device.createBindGroup({
      layout,
      entries: [
        { binding: 0, resource: buffer },
        { binding: 1, resource: stored as GPUTextureView },
        { binding: 2, resource: sampled as GPUTextureView },
      ],
    })
  assertRefused(() => group({ buffer: storage }, level, srgb), /lacks Uniform/)
  assertRefused(() => group({ buffer: uniform, offset: 128 }, level, srgb), /not aligned to 256/)
  assertRefused(() => group({ buffer: uniform }, srgb, srgb), /lacks StorageBinding/)
  assertRefused(() => group({ buffer: uniform }, texture.createView(), srgb), /of 2 mips/)
  assertRefused(() => group({ buffer: uniform }, level, device.createSampler()), /a sampler bound/)
  group({ buffer: uniform, offset: 256 }, level, srgb)
})

test('a group names each binding of its layout once and no other, refused in the device’s words', () => {
  // A group naming a binding its layout lacks lost the device at an imprint capture's first image
  // ("In entries[16], binding index 17 not present in the bind group layout").
  const { device } = fakeDevice()
  const visibility = GPUShaderStage.COMPUTE
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility, buffer: { type: 'storage' } },
      { binding: 2, visibility, buffer: { type: 'storage' } },
    ],
  })
  const group = (...bindings: number[]) =>
    device.createBindGroup({
      layout,
      entries: bindings.map((binding) => ({
        binding,
        resource: { buffer: device.createBuffer({ size: 64, usage: B().STORAGE }) },
      })),
    })
  // The count first, as the device checks it.
  assertRefused(() => group(0, 2, 17), /Number of entries \(3\) did not match the expected .*\(2\)/)
  assertRefused(() => group(0), /Number of entries \(1\) did not match/)
  assertRefused(() => group(0, 17), /in entries\[1\], binding index 17 not present in the bind/)
  assertRefused(() => group(0, 0), /in entries\[1\], binding index 0 already used by a previous/)
  group(2, 0)
})

test('a buffer maps for copies alone, whole words when mapped at creation', () => {
  const { device } = fakeDevice()
  const read = B().MAP_READ
  assertRefused(() => device.createBuffer({ size: 8, usage: read | B().STORAGE }), /MapRead/)
  assertRefused(
    () => device.createBuffer({ size: 6, usage: B().STORAGE, mappedAtCreation: true }),
    /mappedAtCreation with a size of 6/,
  )
  device.createBuffer({ size: 8, usage: read | B().COPY_DST })
  device.createBuffer({ size: 8, usage: B().STORAGE, mappedAtCreation: true })
})

test('a copy reads COPY_SRC into COPY_DST, rows 256-byte aligned; a write moves whole words', () => {
  const { device } = fakeDevice(BACKEND)
  const source = device.createBuffer({ size: 1024, usage: B().COPY_SRC }),
    target = device.createBuffer({ size: 1024, usage: B().COPY_DST | B().MAP_READ })
  const encoder = device.createCommandEncoder()
  assertRefused(() => encoder.copyBufferToBuffer(target, 0, source, 0, 16), /lacks CopySrc/)
  assertRefused(() => encoder.copyBufferToBuffer(source, 0, target, 0, 6), /size 6 is not/)
  encoder.copyBufferToBuffer(source, 0, target, 0, 16)
  const texture = device.createTexture({
    size: [8, 2],
    format: 'rgba8unorm',
    usage: T().COPY_SRC,
  })
  const copy = (bytesPerRow: number) =>
    encoder.copyTextureToBuffer({ texture }, { buffer: target, bytesPerRow }, [8, 2])
  assertRefused(() => copy(32), /bytesPerRow 32 is not a multiple of 256/)
  copy(256)
  assertRefused(() => device.queue.writeBuffer(target, 2, new Uint8Array(4)), /offset 2 is not/)
  assertRefused(() => device.queue.writeBuffer(target, 0, new Uint8Array(6)), /size 6 is not/)
  device.queue.writeBuffer(target, 0, new Uint8Array(8))
})

test('a copy of a depth texture covers it whole, a colour one the part it names', () => {
  const { device } = fakeDevice(BACKEND)
  const encoder = device.createCommandEncoder()
  const make = (format: GPUTextureFormat, usage: number) =>
    device.createTexture({ size: [8, 6], format, usage })
  const copy = (format: GPUTextureFormat, size: [number, number]) =>
    encoder.copyTextureToTexture(
      { texture: make(format, T().COPY_SRC) },
      { texture: make(format, T().COPY_DST) },
      size,
    )
  assertRefused(() => copy('depth32float', [8, 5]), /does not cover the entire subresource 8×6/)
  copy('depth32float', [8, 6])
  copy('rgba8unorm', [8, 5])
})

test('a resolve reads queries of its set into QUERY_RESOLVE at a multiple of 256 bytes, its bytes within: refused before it is recorded, whatever its set holds', () => {
  const f = fakeDevice()
  const set = f.device.createQuerySet({ type: 'timestamp', count: 4 })
  const destination = f.device.createBuffer({ size: 272, usage: B().QUERY_RESOLVE })
  const encoder = f.device.createCommandEncoder()
  const resolve = (first: number, count: number, offset: number, into = destination) =>
    encoder.resolveQuerySet(set, first, count, into, offset)
  assertRefused(() => resolve(4, 0, 0), /first query 4 exceeds the 4 queries/)
  assertRefused(() => resolve(3, 2, 0), /query range \(first 3, count 2\) exceeds the 4 queries/)
  assertRefused(() => resolve(0, 4, 256), /256\+32 past the buffer's 272 bytes/)
  assertRefused(() => resolve(0, 2, 16), /offset 16 is not a multiple of 256/)
  const plain = f.device.createBuffer({ size: 256, usage: B().COPY_SRC })
  assertRefused(() => resolve(0, 2, 0, plain), /lacks QueryResolve/)
  assert.deepEqual(f.resolves, [], 'none refused is recorded')
  resolve(0, 4, 0)
  resolve(2, 2, 256)
  assert.equal(f.resolves.length, 2)
})

test('a pipeline layout binds no more a stage than the limits: their defaults, or those granted', () => {
  const stage = (kind: object, count: number, visibility: number) => ({
    entries: Array.from({ length: count }, (_, binding) => ({ binding, visibility, ...kind })),
  })
  const layout = (device: GPUDevice, kind: object, count: number, visibility: number) =>
    device.createPipelineLayout({
      bindGroupLayouts: [device.createBindGroupLayout(stage(kind, count, visibility))],
    })
  const storage = { buffer: { type: 'storage' } },
    stored = { storageTexture: { format: 'r32float' } },
    sampled = { texture: {} }
  const { device } = fakeDevice()
  const [compute, fragment] = [GPUShaderStage.COMPUTE, GPUShaderStage.FRAGMENT]
  assertRefused(() => layout(device, storage, 9, compute), /storage buffers in the Compute/)
  assertRefused(() => layout(device, stored, 5, fragment), /storage textures in the Fragment/)
  assertRefused(() => layout(device, sampled, 17, fragment), /sampled textures in the Fragment/)
  layout(device, storage, 8, compute)
  layout(device, stored, 4, fragment)
  layout(device, sampled, 16, fragment)
  const granted = fakeDevice({ limits: { maxStorageBuffersPerShaderStage: 10 } }).device
  layout(granted, storage, 10, compute)
  // Split over two groups, the count is the pipeline layout's.
  const half = device.createBindGroupLayout(stage(storage, 5, compute))
  assertRefused(
    () => device.createPipelineLayout({ bindGroupLayouts: [half, half] }),
    /storage buffers in the Compute stage \(10\)/,
  )
})

// A device lists every limit, as WebGPU's does: a test that grants one limit leaves the others at their
// defaults, never unlisted — a size cut to an unlisted binding was no number (a run-time field's
// kernel asked a buffer of `NaN` bytes on a device granted its storage textures alone).
test('a device lists every limit: those granted, the defaults for the rest, its largest storage binding among them', () => {
  const { limits } = fakeDevice({ limits: { maxStorageTexturesPerShaderStage: 8 } }).device
  assert.equal(limits.maxStorageTexturesPerShaderStage, 8, 'the one granted')
  assert.equal(limits.maxStorageBufferBindingSize, 134_217_728, 'the default beside it')
  assert.equal(limits.maxBufferSize, 268_435_456)
  assert.equal(fakeDevice(BACKEND).device.limits.maxStorageBufferBindingSize, 1 << 20, 'granted')
})
