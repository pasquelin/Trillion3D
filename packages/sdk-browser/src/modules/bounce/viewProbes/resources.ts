import { alignUp, ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import type { ViewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.ts'
import { IRRADIANCE_PROBE_SIDE } from '../../../../../sdk-core/src/bounce/viewProbeLevels.ts'
import { listBytes } from '../../../gpu/dispatch/listBytes.ts'
import { countingAllocator, type ResourceAllocator } from '../../../gpu/core/resourceAllocator.ts'
import {
  INTEGRATE_TILE_ARGS_WORDS,
  INTEGRATE_TILE_MODE_COUNT,
  PDF_LOBE_WORDS,
  SCENE_RAY_WORDS,
  viewProbeArgsWords,
  VIEW_PROBE_FORMATS as F,
  VIEW_PROBE_PARAMS_BYTES,
  type ViewProbeGeometry,
  gatherMipSide,
  integrateTiles,
  pixelTiles,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'

/** A pair of views taken in turn, one frame's and the next's. */
type Turn<T> = readonly [T, T]

/** Texels along each axis of the irradiance texture: nine to a probe in a row of harmonics, or the octahedral
 *  map's square with its border, which the harmonics share (their first nine texels) where the probes keep an extra ambient occlusion: its alpha holds the occlusion by normal. */
function irradianceSize(geometry: ViewProbeGeometry, bordered: boolean): [number, number] {
  const border = IRRADIANCE_PROBE_SIDE + 2
  return bordered
    ? [geometry.tilesX * border, geometry.rows * border]
    : [geometry.tilesX * 9, geometry.rows]
}

/** The settings that shape the probes' textures: the irradiance's format, the texture of the extra ambient occlusion and the levels of detail the gather
 *  holds. */
type ProbeSettings = Pick<
  ViewProbeSettings,
  'irradianceFormat' | 'extraAo' | 'gatherMips' | 'tracePeriod'
>

/** The textures of the probes: their records (this image's and the last's, whose depths and light the importance
 *  sampling reads), the rays, the trace's radiance and ends (read and written in place, stage after stage), the
 *  gathered radiance — the composite's and the spatial filter's passes taking turns, the last image's final one kept for the importance
 *  sampling —, the levels of the gathered radiance with their border, the irradiance (with the extra ambient occlusion by normal in its alpha
 *  where the probes keep one), and, where the settings ask it, the extra ambient occlusion by direction (the filter's passes taking turns).
 *  What a setting leaves off is a texel, or, the light and the occlusion before the filter that reused probes read, no texture. */
function probeTextures(a: ResourceAllocator, g: ViewProbeGeometry, settings: ProbeSettings) {
  const probes: [number, number] = [g.tilesX, g.rows]
  const traced: [number, number] = [g.tilesX * g.tracing, g.rows * g.tracing]
  const gathered: [number, number] = [g.tilesX * g.gather, g.rows * g.gather]
  const where = (on: boolean, size: [number, number]): [number, number] => (on ? size : [1, 1])
  const pair = <T>(make: (side: number) => T): Turn<T> => [make(0), make(1)]
  return {
    info: pair((side) => a.texture(`probes ${side}`, probes, F.info)),
    normal: a.texture('normals', probes, F.normal),
    // The gather of the probe cache each probe's rays share, written by the rays' pass and read by the far stage the same image (`SP_CACHE_RECORD`).
    cacheRecord: a.texture('cache gathers', [g.tilesX * 2, g.rows], F.cacheRecord),
    ray: a.texture('rays', traced, F.ray),
    radiance: a.texture('trace radiance', traced, F.trace),
    hit: a.texture('trace ends', traced, F.hit),
    gather: pair((side) => a.texture(`gather ${side}`, gathered, F.gather)),
    // The composite's own, before the filter, where probes reuse the last image's light: what they reuse is filtered once an image, never again
    // at each (`gatheredFirst`).
    unfiltered:
      settings.tracePeriod > 1 ? a.texture('gather unfiltered', gathered, F.gather) : undefined,
    unfilteredAo:
      settings.tracePeriod > 1 && settings.extraAo
        ? a.texture('extra ambient occlusion unfiltered', gathered, F.extraAo)
        : undefined,
    extraAo: pair((side) =>
      a.texture(`extra ambient occlusion ${side}`, where(settings.extraAo, gathered), F.extraAo),
    ),
    // The levels of the gathered radiance with their border, one texture of `gatherMips` levels (`gatherMipSide`, the first the gather's own, one where the gather holds one level):
    // a view of all of them to read and a view of each to write.
    mips: a.mipped(
      'gather levels',
      [
        g.tilesX * gatherMipSide(g.gather, settings.gatherMips, 0),
        g.rows * gatherMipSide(g.gather, settings.gatherMips, 0),
      ],
      F.radianceMip,
      settings.gatherMips,
    ),
    irradiance: a.texture(
      'irradiance',
      irradianceSize(g, settings.irradianceFormat === 'octahedral' || settings.extraAo),
      F.irradiance,
    ),
  }
}

/** The settings that shape the textures of the pixels. */
type PixelSettings = Pick<
  ViewProbeSettings,
  'occlusionDownsample' | 'integrateDownsample' | 'bentNormal' | 'tileClassification' | 'nearBounce'
>

/** The history a closure's textures of the pixels are made over, where it is a layer of a texture shared by the closures (`closureTextures`): the words, and the short-range global illumination. */
interface PixelHistory {
  history: Turn<GPUTextureView>
  nearBounceHistory: Turn<GPUTextureView>
}

/** The textures of the pixels: the history's words (what the lighting reads, the young history's filter's words laid over them where they are set aside), the
 *  young history's filtered words (`youngWords`, every closure's one texture: written at those pixels alone, and read by the copy that follows, before the next
 *  closure's filter writes it; a stand-in of one texel till the view admits them on their own, `admitYoungWords`) with the list of the tiles it runs over and their marks (`young`, `youngMarks`, a
 *  word a tile of `PIXEL_TILE_SIDE` pixels), the shading, the depth it was found at, what the integration leaves for the temporal pass (the light, the
 *  rough specular and the back in one texel, a texel for each pixel the integration runs at: one in `integrateDownsample` along each side), where the temporal pass reads them
 *  from (`offsets`, a pixel each, where the integration is downsampled), the occlusion (with the bent normal where the level keeps it). With `layers`, the history
 *  of the words and of the short-range illumination are those layers (the closure's own), not textures of their own; `tag` names the closure in the labels. */
function pixelTextures(
  a: ResourceAllocator,
  geometry: ViewProbeGeometry,
  settings: PixelSettings,
  youngWords: GPUTextureView,
  layers?: PixelHistory,
  tag = '',
) {
  const { width, height } = geometry
  const downsample = settings.occlusionDownsample
  const cells: [number, number] = [
    ceilDiv(width, settings.integrateDownsample),
    ceilDiv(height, settings.integrateDownsample),
  ]
  const pair = <T>(make: (side: number) => T): Turn<T> => [make(0), make(1)]
  return {
    history:
      layers?.history ?? pair((side) => a.texture(`history ${side}`, [width, height], F.history)),
    youngWords,
    young: a.buffer(`young tiles${tag}`, listBytes(pixelTiles(geometry), 1) / 4, 'list'),
    youngMarks: a.buffer(`young tile marks${tag}`, pixelTiles(geometry), 'storage'),
    shading: pair((side) => a.texture(`history shading ${side}${tag}`, [width, height], F.shading)),
    keptDepth: pair((side) =>
      a.texture(`history depth ${side}${tag}`, [width, height], F.keptDepth),
    ),
    integrated: a.texture(`integrated light${tag}`, cells, F.integrated),
    offsets: a.texture(
      `integration offsets${tag}`,
      settings.integrateDownsample > 1 ? [width, height] : [1, 1],
      F.offsets,
    ),
    occlusion: a.texture(
      `occlusion${tag}`,
      [ceilDiv(width, downsample), ceilDiv(height, downsample)],
      settings.bentNormal ? F.bentOcclusion : F.occlusion,
    ),
    nearBounce: a.texture(
      `short-range global illumination${tag}`,
      settings.nearBounce ? [ceilDiv(width, downsample), ceilDiv(height, downsample)] : [1, 1],
      F.nearBounce,
    ),
    nearBounceHistory:
      layers?.nearBounceHistory ??
      pair((side) =>
        a.texture(
          `short-range global illumination history ${side}`,
          settings.nearBounce ? [width, height] : [1, 1],
          F.nearBounce,
        ),
      ),
  }
}

/**
 * THE PIXEL DATA OF THE CLOSURES past the first, for a view whose pixels hold `closures` of them (the integration and the temporal pass run for the
 * overflow tiles with the closure's index and keep the diffuse, rough specular and back light history as layers by closure): the history's words
 * and the short-range illumination are the layers of one texture each — the
 * closure `k`'s in layer `k`, the first closure's in layer 0 (`first`) — read together as an array by the lighting, and each closure past the first has the
 * other textures of the pixels of its own (`sets`, in the order of the closures from the second), the probes being those of the first. The shading and the depth it was found at are
 * kept apart by closure, as the history of a pixel's surface is the closure's.
 */
function closureTextures(
  a: ResourceAllocator,
  geometry: ViewProbeGeometry,
  settings: PixelSettings,
  closures: number,
  youngWords: GPUTextureView,
) {
  const { width, height } = geometry
  const pair = <T>(make: (side: number) => T): Turn<T> => [make(0), make(1)]
  const words = pair((side) => a.layered(`history ${side}`, [width, height], F.history, closures))
  const gi = pair((side) =>
    a.layered(
      `short-range global illumination history ${side}`,
      settings.nearBounce ? [width, height] : [1, 1],
      F.nearBounce,
      closures,
    ),
  )
  const layersOf = (k: number): PixelHistory => ({
    history: pair((side) => words[side].layers[k]!),
    nearBounceHistory: pair((side) => gi[side].layers[k]!),
  })
  return {
    held: closures,
    /** Every closure's layer of the history and of the short-range illumination, to read together. */
    history: pair((side) => words[side].all),
    nearBounce: pair((side) => gi[side].all),
    /** The first closure's layers. */
    first: layersOf(0),
    /** The pixels' textures of each closure from the second. */
    sets: Array.from({ length: closures - 1 }, (_, at) =>
      pixelTextures(a, geometry, settings, youngWords, layersOf(at + 1), ` closure ${at + 1}`),
    ),
  }
}

/** The words of each half of the placement's mask for `tiles` tiles (`spHeaderAt`): a multiple of 64, so that the second half starts where a
 *  storage binding may (256 bytes, WebGPU's alignment of a binding's offset). */
const headerWords = (tiles: number) => alignUp(tiles, 64)

/** The lists the placement fills from the depth pyramid, which the kernels past it run over. */
function placedLists(a: ResourceAllocator, capacity: ViewProbeGeometry, settings: PixelSettings) {
  return {
    // The tiles whose adaptive samples may stand on a surface, which the adaptive placement runs over (`spTileHasContent`).
    tiles: a.buffer('content tiles', listBytes(capacity.tilesX * capacity.tilesY, 1) / 4, 'list'),
    // The tiles of pixels that showed a surface in this image or the two before, which the pixels' passes run over, then each one's memory
    // of its surfaces in the second half of the entries (`spListPixelTiles`), which the head's reset leaves be.
    pixelList: a.buffer('pixel tiles', listBytes(2 * pixelTiles(capacity), 1) / 4, 'list'),
    // The tiles of the near occlusion that hold a surface or have one within a texel of their edge (`spListOcclusionTiles`).
    occlusionList: a.buffer(
      'occlusion tiles',
      listBytes(pixelTiles(capacity, settings.occlusionDownsample), 1) / 4,
      'list',
    ),
  }
}

/**
 * What a view's view probes keep, at the sizes of `capacity` (`viewProbeGeometry`, of the size the view's targets are made at):
 * the probes' records, the rays' words, the trace's radiance and ends, the gathered radiance, the probes' irradiance, the pixels'
 * history (with the shading and depth it was found at), the young history's filtered words with the list and marks of the tiles its filter runs over,
 * what the integration leaves them, and the occlusion; and the buffers: each probe's pixel, its cosine lobes, whether it is disoccluded (and whether a pixel of it is young, `YOUNG_PIXELS_BIT`), its share of
 * rays that move, the placement's mask, counts and lists, the list of the rays the screen left to the scene (and the head that empties it),
 * the indirect arguments of the kernels over the probes in use and the tiles of pixels each integration is dispatched over (and their
 * arguments). All written by compute passes, so every texture is a storage texture and a sampled one.
 */
export function createViewProbeResources(
  a: ResourceAllocator,
  capacity: ViewProbeGeometry,
  settings: ProbeSettings & PixelSettings,
  closures = 1,
) {
  const { tilesX, tilesY, uniform, maxAdaptive, samplesX, samplesY, tracing } = capacity
  const maxProbes = uniform + maxAdaptive
  const rays = maxProbes * tracing * tracing
  const storage = (label: string, words: number) => a.buffer(label, words, 'storage')
  // The young history's filtered words are admitted on their own, after the probes (`admitYoungWords`): a texel stands for them till then.
  const youngWords = a.texture('young words stand-in', [1, 1], F.history)
  const held =
    closures > 1 ? closureTextures(a, capacity, settings, closures, youngWords) : undefined
  return {
    geometry: capacity,
    params: a.buffer('parameters', VIEW_PROBE_PARAMS_BYTES / 4, 'uniform'),
    ...probeTextures(a, capacity, settings),
    ...pixelTextures(a, capacity, settings, youngWords, held?.first),
    /** The pixel data of the closures past the first (`closureTextures`): none for a view of one closure, whose resources are the single-closure ones. */
    closures: held,
    pixels: storage('probe pixels', maxProbes),
    brdf: storage('cosine lobes', maxProbes * PDF_LOBE_WORDS),
    disocclusion: storage('disocclusion', maxProbes),
    moving: storage('probe moving', maxProbes),
    // Each tile's marks, then from a multiple of 64 words its kept ranks (`spHeaderAt`), which the integration binds alone (`headerBinding`).
    mask: storage('placement mask and kept ranks', 2 * headerWords(tilesX * tilesY)),
    indices: storage('tile probe numbers', tilesX * tilesY * samplesX * samplesY),
    // The adaptive probes placed, the probes on a lit surface listed, then their list (`spWriteProbe`).
    counts: a.buffer('probe counts and list', 2 + maxProbes, 'counter'),
    args: a.buffer('arguments', viewProbeArgsWords(settings.gatherMips), 'args'),
    ...placedLists(a, capacity, settings),
    // The lists of the integration's tiles, one for each mode, and their arguments: a word each where the tiles are not classified. The closures past the first list the tiles of
    // their pixels by the closure tiles' side (`integrateTiles` at no reduction), which is what their lists hold at most, whatever the integration's reduction.
    tileList: storage(
      'integrate tiles',
      settings.tileClassification
        ? INTEGRATE_TILE_MODE_COUNT *
            Math.max(
              integrateTiles(capacity, settings.integrateDownsample),
              closures > 1 ? integrateTiles(capacity, 1) : 0,
            )
        : 1,
    ),
    tileArgs: a.buffer(
      'integrate tile arguments',
      settings.tileClassification ? INTEGRATE_TILE_ARGS_WORDS : 1,
      'args',
    ),
    sceneRays: a.buffer('scene rays', listBytes(rays, SCENE_RAY_WORDS) / 4, 'list'),
    meshRays: a.buffer('mesh rays', listBytes(rays, SCENE_RAY_WORDS) / 4, 'list'),
    listHead: a.buffer('scene rays head', 4, 'head'),
  }
}

/** The bytes of the young history's filtered words of a view of `capacity` (`admitYoungWords`). */
export function youngWordsBytes(capacity: Pick<ViewProbeGeometry, 'width' | 'height'>) {
  const counting = countingAllocator()
  counting.texture('young words', [capacity.width, capacity.height], F.history)
  return counting.bytes()
}

/** The resources of a view, made. */
export type ViewProbeResources = ReturnType<typeof createViewProbeResources>

/** Bytes the resources of a view of `capacity` and `settings` would hold. */
export function viewProbeBytes(
  capacity: ViewProbeGeometry,
  settings: ProbeSettings & PixelSettings,
  closures = 1,
) {
  const counting = countingAllocator()
  createViewProbeResources(counting, capacity, settings, closures)
  return counting.bytes()
}
