import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { collectWebgpuMaterialTextures } from '../../materials/classes/materialTextures.ts'
import { prepareHostReductions } from '../../materials/texture/mips.ts'
import { texturePoolFor } from '../../geometry/residency/memoryBudgets.ts'
import { grantedTexturePool, sameLayers } from '../../geometry/residency/poolGrants.ts'
import { grantedLatest } from './grantLatest.ts'
import { stopped } from '../io/lost.ts'
import { laneCounts, type AtlasLanes } from '../../materials/texture/blockFormats.ts'
import { laneDemand, laneTails } from './textureCensus.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import {
  reportTextureNeeds,
  reportTexturesReady,
  textureCatalogues,
  tileStreamerFor,
} from './textureSteps.ts'
import type { TileTexture } from '../../materials/virtual/tileTexture.ts'
import { joinedTextures, sharePages } from './joinTextures.ts'

/** The atlases among `catalogues` holding a host texture: those whose mips the device reduces. */
const hostKinds = (catalogues: Record<'color' | 'data', readonly TileTexture[]>) =>
  (['color', 'data'] as const).filter((kind) =>
    catalogues[kind].some(({ source }) => source.kind === 'host'),
  )

/** What the host textures' mips are reduced with, compiled ahead (`prepareHostReductions`): the
 *  atlases holding one, and the colour atlas's half-float pool where one is of floats. */
const hostReductions = (
  device: GPUDevice,
  { encoding, color, data }: ReturnType<typeof textureCatalogues>,
) =>
  prepareHostReductions(
    device,
    encoding,
    hostKinds({ color, data }),
    color.some(({ source, lane }) => source.kind === 'host' && lane === 'hdr'),
  )

/** The census of the scene's material textures, their slots written in the atlases' layers: taken
 *  before the frame targets, which make a feedback target only for a scene that wears one
 *  (`./feedbackVariant.ts`). */
export function takeMaterialTextures(rt: WebgpuPagesRuntime) {
  const { mapLayer, dataLayer } = rt.vis
  mapLayer.clear()
  dataLayer.clear()
  // The material records name atlas slots: counted again, each is written again
  // (`../../materials/table/materialTable.ts`).
  rt.vis.materialTable.forget()
  return collectWebgpuMaterialTextures(rt.setup.allPages, rt.setup.blendCopies, mapLayer, dataLayer)
}

/**
 * The virtual textures of the census over the geometry prepare concatenated
 * (`prepareWebgpuGeometry`, `takeMaterialTextures`): the pages another world on the device holds,
 * or opens meanwhile, are this one's too — it sits on them (`joinedTextures`) —; none there, it
 * opens its own (`openTextures`), a world preparing beside it waiting for them until they are open
 * or failed.
 */
export async function prepareWebgpuTextures(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  census = takeMaterialTextures(rt),
) {
  reportTextureNeeds(rt, census)
  const textureStarted = cpuNow()
  const catalogues = textureCatalogues(rt, gpuDevice, census)
  const opening = await joinedTextures(rt, gpuDevice, census, catalogues, textureStarted)
  if (!opening) return
  try {
    await openTextures(rt, gpuDevice, catalogues, textureStarted)
  } finally {
    opening.opened()
  }
}

/** What the lane pools of `catalogues` are drawn by: each pool's share of the budget on what its
 *  lane holds, never below the tails it keeps resident whole, one tile each (`texturePoolFor`); and
 *  at their floors, no layer held by any lane. */
function lanePools(
  gpuDevice: GPUDevice,
  { encoding, color, data }: ReturnType<typeof textureCatalogues>,
) {
  const demand = { color: laneDemand(color), data: laneDemand(data) }
  const tails = { color: laneTails(color), data: laneTails(data) }
  const poolFor = (budgetBytes: number, held?: AtlasLanes) =>
    texturePoolFor(budgetBytes, gpuDevice, demand, encoding.texelBytes, tails, held)
  const floors: AtlasLanes = { color: laneCounts(), data: laneCounts() }
  return { demand, tails, poolFor, atFloors: (budgetBytes: number) => poolFor(budgetBytes, floors) }
}

/**
 * Builds the virtual textures of a world that opens its own pages: for each atlas one tile pool per
 * lane its textures take — the block family the session chose for the chains the gate kept in it,
 * RGBA8 for the others and for a host image —, their page tables, each texture's queue pinned from
 * the start, and the sampler the passes read. The pools are made at their floors, the tails and one
 * tile to stream into: the host budget they are sized by is the room they grow into where a lane
 * runs out of places (`../io/memory.ts`, `followTexturePressure`), never bytes taken up front.
 */
async function openTextures(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  catalogues: ReturnType<typeof textureCatalogues>,
  textureStarted: number,
) {
  const { vis, diag } = rt
  const { choice, encoding } = catalogues
  // The previews' RGBA8 tails lying in their own file load beside the reductions below, and are
  // awaited before the grant, whose streamer pins the tails.
  const tailLevels = rt.context.textureCaches.ensureLevels(encoding, rt.signal)
  // Its failure surfaces at the await below; until then it is not an unhandled rejection.
  tailLevels.catch(() => {})
  // What the atlases holding a host texture reduce its mips with — the turn of its raw texels
  // their first step —, compiled off the thread beside the pools' grant, before the tails below
  // are reduced (`../../materials/texture/mips.ts`); a scene of cooked chains alone reduces nothing on
  // the device, and compiles none.
  const reductions = hostReductions(gpuDevice, catalogues)
  // The lanes settle here, where the textures are known.
  const { demand, tails, poolFor, atFloors } = lanePools(gpuDevice, catalogues)
  const streamer = tileStreamerFor(rt, gpuDevice, catalogues)
  // Out of memory absorbed: the lane pools are those the device grants, allocated once, under the
  // out-of-memory scope (`poolGrants.ts`). One refused even at its floor is refused by name, never
  // allocated at the full request outside any scope: the material pipeline then drops. A budget
  // `setMemoryBudgets` records while the device answers is the later word (`grantedLatest`).
  await tailLevels
  const granted = await grantedLatest({
    budget: () => rt.setup.texturePoolBudget,
    draw: (asked) => ({ asked, pool: atFloors(asked) }),
    same: sameLayers,
    grant: ({ asked }) =>
      grantedTexturePool(gpuDevice, asked, { poolFor: atFloors }, diag.engineDiagnostic, (pool) =>
        streamer(pool.layers),
      ),
    stopped: () => stopped(rt),
  })
  if (!granted) throw new Error('WEBGPU_TEXTURE_POOL_REFUSED')
  rt.setup.texturePools = { choice, encoding, pool: granted.pool, poolFor, demand, tails }
  // The budget recorded is the one granted, not the one asked.
  rt.setup.texturePoolBudget = granted.pool.budgetBytes
  const textures = granted.made
  // The pages are the device's, which no session's sweep destroys: a prepare stopped before they
  // are the session's gives them back itself.
  await reductions.catch((error: unknown) => {
    textures.destroy()
    throw error
  })
  textures.prepare()
  vis.textures = textures
  // Granted and pinned: the device's pages, which a later world on it sits on.
  sharePages(textures, rt.setup.texturePools)
  reportTexturesReady(rt, catalogues, granted.pool, textureStarted)
  vis.mapsSampler = gpuDevice.createSampler({
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
  })
}
