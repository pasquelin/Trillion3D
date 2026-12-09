// The page-texture chain on Dawn: the engine's compute chain (`generateMaterialMips`) beside
// `develop`'s render chain (`pageMipsReference.ts`) on the same level 0, each level of the engine's
// copied into a texture of the pool format — as tiles are — and both read back, every view the
// engine makes of its working texture checked against WebGPU's view rule (`checkView`).
import { generateMaterialMips } from '../../../packages/sdk-browser/src/materials/texture/mipBatch.ts'
import {
  materialMipTexture,
  prepareHostReductions,
} from '../../../packages/sdk-browser/src/materials/texture/mips.ts'
import { poolEncoding } from '../../../packages/sdk-browser/src/materials/texture/blockFormats.ts'
import { previewLevelSize } from '../../../packages/sdk-core/src/texture/previewLevels.ts'
import { mipLevelCountFor } from '../../../packages/sdk-browser/src/materials/texture/tiles.ts'
import { lcgRandom } from '../../../packages/math/src/sequence/random.ts'
import { readGpuImage } from '../../../packages/sdk-browser/src/gpu/core/readback.ts'
import { openGpuDevice } from '../../kit/device/webgpuDevice.ts'
import { checkView } from '../../kit/fakeDevice/textureRules.ts'
import { encodeReferenceChain, type ChainCase } from './pageMipsReference.ts'

/** Colour and data chains; even, odd, wide and tall sizes. Alphas mix the foliage's two ends with
 *  random ones, so the mean of the four texels acts on every channel. */
export function chainCases(): ChainCase[] {
  const next = lcgRandom(1469)
  const texels = (width: number, height: number) =>
    Uint8Array.from({ length: width * height * 4 }, (_, i) => {
      if (i % 4 < 3) return Math.floor(next() * 256)
      const pick = next()
      return pick < 0.35 ? 0 : pick < 0.7 ? 255 : Math.floor(next() * 256)
    })
  // prettier-ignore
  const shapes: Array<[ChainCase['format'], number, number]> = [
    ['rgba8unorm-srgb', 37, 23], ['rgba8unorm-srgb', 64, 64], ['rgba8unorm-srgb', 45, 30],
    ['rgba8unorm-srgb', 1, 9], ['rgba8unorm-srgb', 129, 2], ['rgba8unorm', 33, 17],
    ['rgba8unorm', 256, 3],
  ]
  return shapes.map(([format, width, height]) => ({
    name: `${format} ${width}×${height}`,
    format,
    width,
    height,
    texels: texels(width, height),
  }))
}

/** Every level of `texture` read back as RGBA8 rows, packed, the top first. */
export async function readLevels(device: GPUDevice, texture: GPUTexture) {
  const levels: Uint8Array[] = []
  for (let mipLevel = 0; mipLevel < texture.mipLevelCount; mipLevel++) {
    const [w, h] = previewLevelSize(texture.width, texture.height, mipLevel)
    levels.push(await readGpuImage(device, texture, w, h, undefined, { mipLevel, topDown: true }))
  }
  return levels
}

/** A device as the engine holds one before a texture reduces: the pipelines compiled, none skipped
 *  for a first use. */
export async function mipDevice() {
  const gpu = await openGpuDevice()
  if (!gpu) throw new Error('no WebGPU adapter')
  await prepareHostReductions(gpu.device, poolEncoding(undefined), ['color', 'data'])
  return gpu
}

/** A texture of `chain`'s size, format and whole chain of levels as `descriptor` says, level 0 its
 *  texels. */
export function chainTexture(
  device: GPUDevice,
  chain: ChainCase,
  descriptor: Partial<GPUTextureDescriptor> & { usage: number },
) {
  const { width, height, format } = chain
  const texture = device.createTexture({
    size: [width, height],
    format,
    mipLevelCount: mipLevelCountFor(width, height),
    ...descriptor,
  })
  device.queue.writeTexture({ texture }, chain.texels, { bytesPerRow: width * 4 }, [width, height])
  return texture
}

/** Each case's levels, the engine's (through the pool format) then the reference's. */
export async function run(cases: ChainCase[]) {
  const gpu = await mipDevice()
  const { device, errors } = gpu
  const results: Array<{ engine: Uint8Array[]; reference: Uint8Array[] }> = []
  for (const chain of cases) {
    const { width, height, format } = chain
    const mipLevelCount = mipLevelCountFor(width, height)
    const usage =
      GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC
    const engine = chainTexture(device, chain, {
      ...materialMipTexture(format),
      usage: usage | GPUTextureUsage.STORAGE_BINDING,
    })
    // Every view of it held to WebGPU's view rule, whatever Dawn build checks it: an sRGB read
    // whose usage kept storage binding loses the device in Chrome.
    const view = engine.createView.bind(engine)
    engine.createView = (descriptor) => (checkView(engine, descriptor), view(descriptor))
    const reference = chainTexture(device, chain, {
      usage: usage | GPUTextureUsage.RENDER_ATTACHMENT,
    })
    const pool = device.createTexture({ size: [width, height], format, mipLevelCount, usage })
    generateMaterialMips(device, [{ texture: engine, ...chain }])
    const encoder = device.createCommandEncoder()
    const held = encodeReferenceChain(device, encoder, reference, chain)
    // As a tile is copied: from the `rgba8unorm` level into the pool's format.
    for (let level = 0; level < mipLevelCount; level++)
      encoder.copyTextureToTexture(
        { texture: engine, mipLevel: level },
        { texture: pool, mipLevel: level },
        [...previewLevelSize(width, height, level), 1],
      )
    device.queue.submit([encoder.finish()])
    results.push({
      engine: await readLevels(device, pool),
      reference: await readLevels(device, reference),
    })
    for (const object of [engine, reference, pool, ...held]) object.destroy()
  }
  const { court: adapter } = await gpu.fermer()
  return { adapter, results, errors }
}
