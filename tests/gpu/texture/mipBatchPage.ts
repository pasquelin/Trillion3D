// Material chains on Dawn reduced together in one batch — level by level across the chains — and
// each alone, twice (the second reduction on the groups the first made): every level read back.
import { generateMaterialMips } from '../../../packages/sdk-browser/src/materials/texture/mipBatch.ts'
import { materialMipTexture } from '../../../packages/sdk-browser/src/materials/texture/mips.ts'
import { chainTexture, mipDevice, readLevels } from './pageMipsPage.ts'
import type { ChainCase } from './pageMipsReference.ts'
import { inTurn } from '../../kit/turns.ts'

/** Each case's levels reduced in one batch with all the others, then alone, then alone again. */
export async function run(cases: ChainCase[]) {
  const gpu = await mipDevice()
  const { device, errors } = gpu
  const make = (chain: ChainCase) => {
    const texture = chainTexture(device, chain, {
      ...materialMipTexture(chain.format),
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.STORAGE_BINDING |
        GPUTextureUsage.COPY_DST |
        GPUTextureUsage.COPY_SRC,
    })
    return { texture, ...chain }
  }
  const batched = cases.map(make),
    alone = cases.map(make)
  generateMaterialMips(device, batched)
  for (const chain of alone) generateMaterialMips(device, [chain])
  const once = await inTurn(alone, ({ texture }) => readLevels(device, texture))
  for (const chain of alone) generateMaterialMips(device, [chain])
  const results = []
  for (let n = 0; n < cases.length; n++)
    results.push({
      batched: await readLevels(device, batched[n].texture),
      alone: once[n],
      again: await readLevels(device, alone[n].texture),
    })
  for (const { texture } of [...batched, ...alone]) texture.destroy()
  const { court: adapter } = await gpu.fermer()
  return { adapter, results, errors }
}
