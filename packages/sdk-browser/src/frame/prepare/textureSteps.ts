import { msSince } from '../../diagnostic/time/stopwatch.ts'
import { materialsAndTangentsCount } from '../io/catalogue.ts'
import { tileCatalogue } from '../../materials/virtual/catalogue.ts'
import { followPictureMoved, followPictureSize } from '../io/pictureSizes.ts'
import { forgetDisposedTexture } from '../io/appendTexture.ts'
import {
  createWebgpuTileStreamer,
  type SeatOptions,
} from '../../materials/virtual/streamer/streamer.ts'
import { chooseBlockFormat } from '../../materials/texture/blockFormats.ts'
import { gpuCapsOf } from '../../gpu/core/gpuCaps.ts'
import { sessionEncoding } from './sessionEncoding.ts'
import type { TexturePool } from '../../geometry/residency/memoryBudgets.ts'
import { catalogueReport, pageTablesReport } from './textureCensus.ts'
import {
  PREVIEW_ATLAS_COLOR,
  PREVIEW_ATLAS_DATA,
  PREVIEW_STORED_FORMAT,
} from '../../../../sdk-core/src/texture/previewFormat.ts'
import {
  PREVIEW_BASE,
  TEXTURE_PREVIEW_VERSION,
} from '../../../../sdk-core/src/contracts/writtenFormats.ts'
import type { StreamedFiltering } from '../../materials/virtual/streamer/streamerParts.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import {
  readTextureFilteringSetting,
  streamedAnisotropyCeiling,
} from '../../../../sdk-core/src/contracts/textureFilteringOptions.ts'
import { stackTextures } from './textureStack.ts'
import { type Census } from './textureStack.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { texturesStream } from '../../modules/virtualTextures/session/engine.ts'

/** The textures the render needs, said once. */
export function reportTextureNeeds(rt: WebgpuPagesRuntime, { maps, dataMaps }: Census) {
  const { allPages, blendCopies } = rt.setup
  const compte = materialsAndTangentsCount(allPages, rt.vis.geometryBlocks)
  rt.diag.engineDiagnostic('material-textures', 'Textures needed for the render', {
    colorTextures: maps.length,
    dataTextures: dataMaps.length,
    materials: compte.materials,
    opaquePages: allPages.length,
    forwardMeshes: blendCopies.length,
    geometryWithTangents: compte.geometryWithTangents,
    geometryWithoutTangents: compte.geometryWithoutTangents,
  })
}

/** The block family, the pools' encoding and each atlas's tile catalogue. */
export function textureCatalogues(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  { maps, dataMaps, siblings }: Census,
) {
  const caches = rt.context.textureCaches
  // The family is settled here, the chains in hand: the one the device samples AND the caches
  // hold kept chains in — a device with both features takes the family the cook wrote.
  const { textureCompression } = rt.context
  const choice = chooseBlockFormat(gpuDevice.features, caches.previews, textureCompression)
  // 32-bit float textures are held as such where the device filters them, else in 16 bits, said once.
  const filterable = gpuCapsOf(gpuDevice).float32Filterable
  const encoding = sessionEncoding(choice.block, caches.previews, filterable)
  const exact = caches.previews.filter((preview) =>
    ['float32', 'single-float'].includes(preview.layouts[PREVIEW_STORED_FORMAT]),
  )
  if (exact.length && !filterable)
    rt.diag.engineDiagnostic(
      'material-textures-float32-unfiltered',
      '32-bit float textures held in 16 bits: the device lacks float32-filterable',
      { textures: exact.length },
    )
  // Each record's chain, in the cache whose scene built it, with that cache's reader.
  const chainOf = (atlas: number, list: typeof maps) => (index: number) =>
    caches.chainOf(list[index], atlas)
  const color = tileCatalogue(maps, chainOf(PREVIEW_ATLAS_COLOR, maps), encoding, 'color')
  const data = tileCatalogue(dataMaps, chainOf(PREVIEW_ATLAS_DATA, dataMaps), encoding, 'data')
  stackTextures({ color, data }, siblings)
  return { choice, encoding, color, data }
}

/** How the streamed textures are read, as the settings hold it now: the same object while they
 *  hold the same, so the headers compare it by identity. */
function streamedFiltering(rt: WebgpuPagesRuntime) {
  let held: StreamedFiltering | undefined
  return () => {
    const ceiling = streamedAnisotropyCeiling(
        readTextureFilteringSetting(rt, 'virtualTextureMaxAnisotropy'),
      ),
      taps = readTextureFilteringSetting(rt, 'virtualTextureAnisotropicFiltering')
    if (held?.ceiling !== ceiling || held.taps !== taps) held = { ceiling, taps }
    return held
  }
}

/** What a session's seat on its device's texture pages is opened with (`seatOn`): its handle, its
 *  budgets and clock, and what it answers of what moves under every seat. */
export function seatOptionsFor(rt: WebgpuPagesRuntime, gpuDevice: GPUDevice): SeatOptions {
  return {
    device: gpuDevice,
    budgetBytes: rt.setup.textureBudget,
    budgetMs: rt.setup.textureUploadMs,
    clock: rt.clock,
    onFailure: rt.diag.diagnosticFailure,
    onPictureSize: (texture, kind) => followPictureSize(rt, texture, kind),
    onPictureMoved: (texture, kind) => followPictureMoved(rt, texture, kind),
    // Origin of the resource change: colour tiles have just reached the pool — this world's pass
    // or another's on the same pages —, a texture's sampling moved, or the pool was resized.
    onColorChanged: () => rt.run.gate.resourcesChanged(CAUSE.textureColor),
    // Another world appended a texture: the tables it laid out again are bound anew.
    onTablesMoved: () => rt.run.gate.resourcesChanged(CAUSE.textureAppended),
    onHeldApart: (texture, reason) =>
      rt.diag.engineDiagnostic('texture-held-twice', 'A texture is resident twice on the page', {
        kind: 'warning',
        texture: texture.name || texture.id,
        reason,
      }),
    onDisposed: (kind, texture, slot) => forgetDisposedTexture(rt, kind, texture, slot),
    // How the streamed textures are read, each image: a change writes the headers again.
    filtering: streamedFiltering(rt),
    // Whether this world streams them, its virtual textures module's word, read at each pass.
    streams: () => texturesStream(rt),
  }
}

/** The tile streamer over the lane pools' `layers`: pages of the session's own, which a later
 *  session on the device sits on once granted (`openResidency`). */
export function tileStreamerFor(
  rt: WebgpuPagesRuntime,
  gpuDevice: GPUDevice,
  catalogues: ReturnType<typeof textureCatalogues>,
) {
  const { color, data, encoding } = catalogues
  return (layers: TexturePool['layers']) =>
    createWebgpuTileStreamer({ ...seatOptionsFor(rt, gpuDevice), color, data, layers, encoding })
}

/** The textures and their filtering ready, said once. */
export function reportTexturesReady(
  rt: WebgpuPagesRuntime,
  catalogues: ReturnType<typeof textureCatalogues>,
  pool: TexturePool,
  textureStarted: number,
) {
  const textures = rt.vis.textures!
  rt.diag.engineDiagnostic('material-textures-ready', 'Textures and filtering ready', {
    color: catalogueReport(catalogues.color),
    data: catalogueReport(catalogues.data),
    pool: {
      layers: pool.layers,
      bytes: pool.allocatedBytes,
      clamp: pool.clamp,
      compression: catalogues.choice,
      pools: [...textures.color.pools, ...textures.data.pools].map((pool) => ({
        label: pool.label,
        format: pool.texture.format,
        layers: pool.layers,
        tiles: pool.tiles,
        tileBytes: pool.tileBytes,
        pinnedTails: pool.resident,
      })),
    },
    pageTables: pageTablesReport(textures),
    progressiveLevels: { version: TEXTURE_PREVIEW_VERSION, base: PREVIEW_BASE },
    preparationMs: msSince(textureStarted),
    lighting: 'GGX direct + diffuse hemisphere; no environment map',
    display: 'ACES once, sRGB once',
  })
}
