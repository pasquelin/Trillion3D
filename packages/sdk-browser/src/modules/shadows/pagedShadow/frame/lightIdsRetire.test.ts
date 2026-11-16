// The marking's light ids buffer, outgrown while an image is encoded, is retired with the image that
// may still name it (`uploadLightIds`, `retire`): red where it was destroyed at once, under the
// encoder of the image that bound it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { destroyRetired, openEncoder } from '../../../../gpu/core/frameRetire.ts'
import { uploadLightIds } from './pagedShadowEncode.ts'

;(globalThis as { GPUBufferUsage?: unknown }).GPUBufferUsage ??= { STORAGE: 128, COPY_DST: 8 }

test('a light ids buffer outgrown is retired, destroyed only once the encoder open at its retire is settled', () => {
  const destroyed: object[] = []
  const device = {
    createBuffer: ({ size }: { size: number }) => {
      const buffer = { size, destroy: () => void destroyed.push(buffer) }
      return buffer
    },
    queue: { writeBuffer() {} },
  } as unknown as GPUDevice
  const old = device.createBuffer({ size: 16, usage: 0 })
  const pagedShadow = {
    directionalIds: device.createBuffer({ size: 16, usage: 0 }),
    lightIds: old,
    lightIdsData: new Uint32Array(8),
  }
  const encoder = openEncoder(device, () => ({}) as GPUCommandEncoder)
  uploadLightIds({ device, pagedShadow, plan: { lights: [] } } as never, new Uint32Array(4))
  assert.notEqual(pagedShadow.lightIds, old, 'a buffer made at the new size')
  assert.equal(pagedShadow.lightIds.size, 32)
  destroyRetired(device)
  assert.deepEqual(destroyed, [], 'the old buffer lives while the image that names it is open')
  destroyRetired(device, encoder)
  assert.deepEqual(destroyed, [old], 'the old buffer destroyed once the image is submitted')
})
