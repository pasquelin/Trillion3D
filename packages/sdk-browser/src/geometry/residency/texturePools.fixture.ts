// The texture pools the pools' grant tests ask and a device that refuses past a size, for the
// grants' tests (`poolGrants.test.ts`) and the budget recorded mid-session
// (`../../frame/prepare/poolRefused.test.ts`).
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { texturePoolFor } from './memoryBudgets.ts'
import { laneCounts, poolEncoding } from '../../materials/texture/blockFormats.ts'
import { noTails } from '../../materials/texture/noTails.fixture.ts'

/** The default encoding (`encoding`) and its texture pool for a budget of `bytes` (`poolFor`),
 *  every atlas asking 20,000 lossless lanes, no tail. */
export function lanedTexturePools() {
  const encoding = poolEncoding(undefined)
  const lanes = { ...laneCounts(), lossless: 20_000 }
  const poolFor = (bytes: number) =>
    texturePoolFor(bytes, undefined, { color: lanes, data: lanes }, encoding.texelBytes, noTails)
  return { encoding, poolFor }
}

/** A device that refuses, as out of memory, every buffer or texture past `limit` bytes; `made`, what
 *  it made, by its bytes and whether it was destroyed. */
export function refusingDevice(limit: number) {
  const bytes = ({ size }: GPUBufferDescriptor | GPUTextureDescriptor) => {
    if (typeof size === 'number') return size
    const { width, height = 1, depthOrArrayLayers = 1 } = size as GPUExtent3DDict
    return width * height * depthOrArrayLayers * 4
  }
  const gpu = fakeDevice({
    limits: {},
    refuse: (descriptor) => (bytes(descriptor) > limit ? 'oom' : undefined),
  })
  const made = () =>
    [...gpu.buffers, ...gpu.textures].map((resource) => ({
      bytes: bytes(resource as GPUBufferDescriptor | GPUTextureDescriptor),
      destroyed: gpu.destroyed.includes(resource),
    }))
  return { ...gpu, made }
}
