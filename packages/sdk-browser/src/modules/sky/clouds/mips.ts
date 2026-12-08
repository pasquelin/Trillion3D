import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import {
  computeStorageTextureEntry,
  computeTextureEntry,
  sequentialEntries,
} from '../../../gpu/core/computeBindings.ts'
import { compileKernels } from './kernels.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import type { GeneratorPass } from './generation.ts'
import { MIP_CODE, MIP_ENTRY_POINTS, MIP_GROUP, type MipFilter } from './mipsWgsl.ts'

/**
 * THE MIP CHAIN OF A GENERATED 2D TEXTURE (`mipsWgsl.ts` says the two filters): the passes that
 * make each level from the one above it, after the level 0 is written. A texture made with
 * `mipLevelCount` levels and `STORAGE_BINDING | TEXTURE_BINDING` is given its chain by running them
 * after the pass that writes its level 0, in the same submission.
 */

/** The one layout of both filters (the finer level read, the level written) and their pipelines. */
const mipKernels = (device: GPUDevice) =>
  compileKernels(
    device,
    'Trillion3D cloud mips',
    MIP_CODE,
    [computeTextureEntry(0, 'unfilterable-float'), computeStorageTextureEntry(1, 'rgba16float')],
    MIP_ENTRY_POINTS,
  )

/** The mip kernels of `device`, compiled once (`oncePerDevice`): a refused compile is not kept as
 *  the device's answer but made again at the next call, where the old map kept the rejection for
 *  good — the engine's rule for every build of a device. */
export const cloudMipKernels = oncePerDevice(mipKernels)

/** The levels of a square texture `side` texels a side, power of two, down to one texel. */
export const mipLevelsOf = (side: number) => 1 + Math.log2(side)

/** The passes that make levels 1 to the last of `texture` with `filter`, one pass a level, in
 *  order, over `kernels` (`cloudMipKernels`). */
export function mipPasses(
  device: GPUDevice,
  kernels: Awaited<ReturnType<typeof cloudMipKernels>>,
  texture: GPUTexture,
  filter: MipFilter,
): GeneratorPass[] {
  const pipeline = kernels.pipelines[filter === 'blur1' ? 'blurMain' : 'averageMain']
  const level = (mip: number) =>
    texture.createView({ dimension: '2d', baseMipLevel: mip, mipLevelCount: 1 })
  return Array.from({ length: texture.mipLevelCount - 1 }, (_, from) => {
    const side = Math.max(1, texture.width >> (from + 1))
    const groups = ceilDiv(side, MIP_GROUP)
    return {
      pipeline,
      group: device.createBindGroup({
        label: 'Trillion3D cloud mips',
        layout: kernels.layout,
        entries: sequentialEntries([level(from), level(from + 1)]),
      }),
      workgroups: [groups, groups, 1] as const,
    }
  })
}
