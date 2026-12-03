// The fog's cubemap on the kit's device (`./cubemapGpu.ts`): its texture, its sharpest level and
// its smallest written, its texels held within what a half float holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { toHalf } from '../../../../math/src/float/half.ts'
import { resolveFogCubemap } from '../../../../sdk-core/src/scene/core/fogCubemap.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired, openEncoder } from '../../gpu/core/frameRetire.ts'
import { createFogCubemap, fogCubemapView } from './cubemapGpu.ts'

/** The half floats a write of the queue holds. */
const halves = (data: ArrayBufferView) =>
  Array.from(new Uint16Array(data.buffer, data.byteOffset, data.byteLength / 2))

test('the cubemap’s texture: its sharpest level and its smallest written, the smallest the face means', () => {
  const gpu = fakeDevice()
  // Two texels across a face: face f, texel k holds (f + k / 10, 0.5, 2).
  const texels = Float32Array.from({ length: 72 }, (_, i) => {
    const [face, k, c] = [Math.floor(i / 12), Math.floor(i / 3) % 4, i % 3]
    return [face + k / 10, 0.5, 2][c]
  })
  const made = createFogCubemap(gpu.device, resolveFogCubemap({ size: 2, texels }))
  const texture = gpu.textures.find((t) => t.label === 'Trillion3D fog cubemap')!
  assert.deepEqual(
    [texture.format, texture.depthOrArrayLayers, texture.mipLevelCount],
    ['rgba16float', 6, 2],
  )
  const level = (mip: number) =>
    gpu.textureWrites.filter((w) => w.destination.mipLevel === mip).sort((a, b) => a.seq - b.seq)
  /** The face a write lands in: the cubemap names its origin by the dictionary form. */
  const faceOf = ({ destination }: { destination: GPUTexelCopyTextureInfo }) =>
    (destination.origin as GPUOrigin3DDict).z
  const [sharp, smallest] = [level(0), level(1)]
  assert.equal(sharp.length, 6)
  assert.equal(smallest.length, 6)
  const rgba = (r: number, g: number, b: number) => [toHalf(r), toHalf(g), toHalf(b), toHalf(1)]
  sharp.forEach((write, face) => {
    assert.equal(faceOf(write), face)
    assert.deepEqual(
      halves(write.data),
      Array.from({ length: 4 }, (_, k) => rgba(face + k / 10, 0.5, 2)).flat(),
    )
  })
  // The smallest level: the mean of the four texels of a face, face + 0.15, one texel a face.
  smallest.forEach((write, face) => {
    assert.equal(faceOf(write), face)
    assert.deepEqual(halves(write.data), rgba(face + 0.15, 0.5, 2))
  })
  assert.equal(made.texture, texture, 'the texture given back, retired alone (`fogCubemapView`)')
})

test('the cubemap’s texels past what a half float holds are held to it, never an infinity', () => {
  const gpu = fakeDevice()
  const texels = new Float32Array(6 * 3).fill(2e5)
  createFogCubemap(gpu.device, resolveFogCubemap({ size: 1, texels }))
  const [first] = gpu.textureWrites
  assert.deepEqual(halves(first.data).slice(0, 3), Array(3).fill(toHalf(65504)))
})

test("a cubemap the fog no longer holds is retired with its texture's bytes, given back to the budget at once", () => {
  const { device } = fakeDevice()
  const ledger = installGpuDeviceLedger(device, { limit: () => 10_000 })
  const held = {}
  const texels = new Float32Array(6 * 3).fill(1)
  fogCubemapView(device, held, resolveFogCubemap({ size: 1, texels }))
  const live = ledger.bytes
  assert.ok(live > 0, 'its texture counted live')
  const image = openEncoder(device, () => device.createCommandEncoder())
  fogCubemapView(device, held, undefined)
  assert.deepEqual([ledger.bytes, ledger.room], [live, 10_000], 'live, its bytes given back')
  destroyRetired(device, image)
  assert.deepEqual([ledger.bytes, ledger.room], [0, 10_000], 'given back once')
})
