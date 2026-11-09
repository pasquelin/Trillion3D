import { errorText } from '../../../../sdk-core/src/runtime/errorText.ts'
import { sharedGpuDevice } from '../../gpu/core/sessionHandle.ts'
import type { TexturePools } from '../../geometry/residency/memoryBudgets.ts'
import { openResidency, residencyOn } from '../../materials/virtual/streamer/devicePages.ts'
import type { TileResidency } from '../../materials/virtual/streamer/residency.ts'
import { seatOn, type WebgpuTileStreamer } from '../../materials/virtual/streamer/streamer.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { takeWebgpuTexture } from '../io/appendTexture.ts'
import { restackMaterial } from '../io/restack.ts'
import type { Census } from './textureStack.ts'
import { reportTexturesReady, seatOptionsFor, type textureCatalogues } from './textureSteps.ts'

/** The pools each open residency was granted with, by the session that opened it: what a session
 *  sitting on it draws from, and grows (`../io/memory.ts`). */
const poolsOf = new WeakMap<TileResidency, TexturePools>()

/** The pages of `streamer`, granted as `pools`, are the device's: a later session on it sits on
 *  them (`joinedTextures`). */
export function sharePages(streamer: WebgpuTileStreamer, pools: TexturePools) {
  poolsOf.set(streamer.residency, pools)
  openResidency(streamer.residency)
}

/** Whether every texture of a catalogue is a host picture: laid in the lossless lane, which every
 *  encoding has, so the session may sample any residency's pools. */
const hostOnly = ({ color, data }: Pick<ReturnType<typeof textureCatalogues>, 'color' | 'data'>) =>
  [...color, ...data].every((entry) => !entry.texture || entry.source.kind === 'host')

/** Each surface the census read its textures from, once. */
function censusSurfaces({ setup }: WebgpuPagesRuntime) {
  const surfaces = new Set<PageSurface>()
  for (const rec of setup.allPages) surfaces.add(rec.material)
  for (const copy of setup.blendCopies) surfaces.add(copy.surface)
  return surfaces
}

/**
 * A session sits on the texture pages its device already holds (`residencyOn`): those of the
 * encoding it chose, or any where all its textures are host pictures. Its seat is opened on them
 * (`seatOn`), the pools are theirs, and each texture of its census takes the slot that already
 * gives its tiles — one texture worn in two worlds: one slot, one tail, one copy of each tile — or
 * is appended by the path a texture created after open takes (`takeWebgpuTexture`); a texture the
 * pages refuse is said by name and drawn without its map, the others go on. The stacks of its
 * surfaces are listed on the shared tables. False when no pages are open on the device: the session
 * opens its own.
 */
export async function joinedTextures(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  census: Census,
  catalogues: ReturnType<typeof textureCatalogues>,
  started: number,
) {
  const residency = residencyOn<TileResidency>(
    sharedGpuDevice(gpuDevice),
    catalogues.encoding,
    hostOnly(catalogues),
  )
  const pools = residency && poolsOf.get(residency)
  if (!residency || !pools) return false
  const { vis, setup } = rt
  setup.texturePools = pools
  vis.textures = seatOn(residency, seatOptionsFor(rt, gpuDevice))
  vis.mapLayer.clear()
  vis.dataLayer.clear()
  const taken = [
    ...census.maps.map((texture) => [texture, 'color'] as const),
    ...census.dataMaps.map((texture) => [texture, 'data'] as const),
  ]
  try {
    for (const [texture, kind] of taken)
      await takeWebgpuTexture(rt, texture, kind).catch((error: unknown) => {
        rt.signal.throwIfAborted()
        rt.context.onContentRefused?.('a texture', `drawn without it: ${errorText(error)}`)
      })
  } catch (error) {
    // Closed while it took them: its seat leaves, whether or not its teardown already ran.
    vis.textures.destroy()
    vis.textures = undefined
    throw error
  }
  for (const surface of censusSurfaces(rt)) restackMaterial(rt, surface)
  // What the pages hold and sample, which the session reads: theirs, not what it chose alone.
  const report = {
    ...catalogues,
    choice: pools.choice,
    color: [...residency.color.textures],
    data: [...residency.data.textures],
  }
  reportTexturesReady(rt, report, pools.pool, started)
  vis.mapsSampler = gpuDevice.createSampler({
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
  })
  return true
}
