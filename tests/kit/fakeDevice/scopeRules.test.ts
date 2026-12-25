// The kit refuses what the device refuses (`scopeRules.ts`): a dispatch reading its arguments from
// a buffer a group set binds writable, a render pass drawing from one any of its groups binds
// writable — the encoder the shadow chunks once finished, which lost the device on every page.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BACKEND } from './fakeRecords.ts'
import { fakeDevice } from './fakeDevice.ts'
import { createUsageScope, writableBuffers } from './scopeRules.ts'
import { assertRefused } from '../gpuErrors.ts'

const args = { label: 'args' },
  other = { label: 'other' }
const layout = {
  entries: [
    { binding: 0, buffer: { type: 'uniform' } },
    { binding: 1, buffer: { type: 'read-only-storage' } },
    { binding: 2, buffer: { type: 'storage' } },
  ],
}
/** A group binding `read` read-only at 1 and `write` writable at 2. */
const group = (read: object, write: object) => ({
  layout,
  entries: [
    { binding: 0, resource: { buffer: other } },
    { binding: 1, resource: { buffer: read } },
    { binding: 2, resource: { buffer: write } },
  ],
})
const REFUSED = /usage \(Indirect\|Storage\(read-write\)\) includes writable usage/

test('only the storage entries of a group bind writable', () => {
  assert.deepEqual(writableBuffers(group(args, other)), [other])
  assert.deepEqual(writableBuffers(group(other, args)), [args])
})

test('a dispatch may not read its arguments from a buffer it binds writable', () => {
  const ok = createUsageScope('compute')
  ok.setBindGroup(0, group(args, other))
  ok.indirect(args, 'reads it read-only')
  const scope = createUsageScope('compute')
  scope.setBindGroup(0, group(other, args))
  assertRefused(() => scope.indirect(args, 'writes it'), REFUSED)
  // Another group set in its place frees the next dispatch.
  scope.setBindGroup(0, group(args, other))
  scope.indirect(args, 'after')
})

test('a render pass may not draw from a buffer any of its groups binds writable', () => {
  const scope = createUsageScope('render')
  scope.setBindGroup(0, group(other, args))
  scope.setBindGroup(0, group(args, other))
  scope.indirect(args, 'draw')
  assertRefused(() => scope.end(), REFUSED, 'the pass is one scope: the first group counts')
})

test("the kit's passes refuse it where they encode", () => {
  const pass = fakeDevice().device.createCommandEncoder().beginComputePass()
  pass.setPipeline({ entryPoint: 'k' } as unknown as GPUComputePipeline)
  pass.setBindGroup(0, group(other, args) as unknown as GPUBindGroup)
  assertRefused(() => pass.dispatchWorkgroupsIndirect(args as GPUBuffer, 0), REFUSED)
  const { device } = fakeDevice(BACKEND)
  const buffer = device.createBuffer({ label: 'args', size: 64, usage: 0x180 })
  const bound = { layout, entries: [{ binding: 2, resource: { buffer } }] }
  const mock = device.createCommandEncoder().beginComputePass()
  mock.setBindGroup(0, bound as unknown as GPUBindGroup)
  assertRefused(() => mock.dispatchWorkgroupsIndirect(buffer, 0), REFUSED)
  const render = device.createCommandEncoder().beginRenderPass({ colorAttachments: [] })
  render.setBindGroup(0, bound as unknown as GPUBindGroup)
  render.drawIndirect(buffer, 0)
  assertRefused(() => render.end(), REFUSED)
})

test('a group set with other dynamic offsets than its layout’s dynamic buffers is refused', () => {
  const dynamic = {
    label: 'dyn',
    entries: [{ binding: 0, buffer: { type: 'uniform', hasDynamicOffset: true } }],
  }
  const scope = createUsageScope('compute')
  scope.setBindGroup(0, { layout: dynamic, entries: [] }, [256])
  assertRefused(
    () => scope.setBindGroup(0, { layout: dynamic, entries: [] }),
    /dynamic offsets \(0\) does not match the number of dynamic buffers \(1\)/,
  )
  assertRefused(
    () => scope.setBindGroup(0, { layout, entries: [] }, [0]),
    /dynamic offsets \(1\) does not match the number of dynamic buffers \(0\)/,
  )
  // The kit's passes check it where they encode.
  const pass = fakeDevice(BACKEND).device.createCommandEncoder().beginComputePass()
  assertRefused(
    () => pass.setBindGroup(0, { layout } as unknown as GPUBindGroup, [0]),
    /does not match the number of dynamic buffers/,
  )
})

// Dawn reads a list of dynamic offsets from an array, or from a typed array with its start and
// length; a typed array alone matched no overload, and lost every image that drew the translucent
// object shadows (#1679).
test('a typed array of dynamic offsets is refused without its start and length, as Dawn refuses it', () => {
  const pass = fakeDevice(BACKEND).device.createCommandEncoder().beginComputePass()
  const bound = { layout } as unknown as GPUBindGroup
  assertRefused(
    () => pass.setBindGroup(0, bound, new Uint32Array(0)),
    /no overload matched for setBindGroup/,
  )
  pass.setBindGroup(0, bound, new Uint32Array(1), 0, 0)
  pass.setBindGroup(0, bound, [])
})

test('an indirect buffer without the INDIRECT usage, an unset or other group are refused', () => {
  const scope = createUsageScope('compute')
  const plain = { label: 'plain', usage: 0x80 }
  assertRefused(() => scope.indirect(plain, 'k'), /doesn't include BufferUsage::Indirect/)
  scope.indirect({ label: 'ok', usage: 0x100 }, 'k')
  const other = { label: 'other', entries: [{ binding: 0, buffer: { type: 'storage' } }] }
  scope.pipeline({ layout: { bindGroupLayouts: [layout, other] } })
  scope.setBindGroup(0, group(args, args))
  assertRefused(() => scope.dispatch('k'), /bind group 1 is not set/)
  scope.setBindGroup(1, group(args, args))
  assertRefused(() => scope.dispatch('k'), /layout of bind group 1 does not match/)
  scope.setBindGroup(1, { layout: other, entries: [] })
  scope.dispatch('k')
})

// A texture a dispatch writes as storage and reads in the same dispatch: the depth of field's last
// minimum-maximum dilation read the tiles it wrote, and lost the device on the first frame.
test('a dispatch may not write a texture level it binds again, another level of it it may', () => {
  const texture = fakeDevice(BACKEND).device.createTexture({
    label: 'tiles',
    size: [4, 4],
    mipLevelCount: 2,
    format: 'rgba16float',
    usage: 0x04 | 0x08,
  })
  const views = {
    whole: texture.createView(),
    top: texture.createView({ baseMipLevel: 0, mipLevelCount: 1 }),
    next: texture.createView({ baseMipLevel: 1, mipLevelCount: 1 }),
  }
  const both = {
    entries: [
      { binding: 0, texture: {} },
      { binding: 1, storageTexture: { format: 'rgba16float' } },
    ],
  }
  const dispatched = (read: object, written: object, layout = both) => {
    const scope = createUsageScope('compute')
    scope.setBindGroup(0, {
      layout,
      entries: [
        { binding: 0, resource: read },
        { binding: 1, resource: written },
      ],
    })
    scope.dispatch('k')
  }
  const TEXTURE_REFUSED = /\[Texture "tiles"\] usage \(TextureBinding\|Storage\(write-only\)\)/
  assertRefused(() => dispatched(views.top, views.top), TEXTURE_REFUSED)
  assertRefused(() => dispatched(views.whole, views.top), TEXTURE_REFUSED, 'the whole names it')
  dispatched(views.next, views.top)
  const readOnly = {
    entries: [
      { binding: 0, texture: {} },
      { binding: 1, storageTexture: { format: 'rgba16float', access: 'read-only' } },
    ],
  }
  dispatched(views.top, views.top, readOnly)
})
