import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import type { ScreenProbeSettings } from '../../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import { IRRADIANCE_PROBE_SIDE } from '../../../../../sdk-core/src/bounce/screenProbeLevels.ts'
import { listBytes } from '../../../gpu/dispatch/listBytes.ts'
import { countingAllocator, type ResourceAllocator } from '../../../gpu/core/resourceAllocator.ts'
import { PROBE_LEVEL_WORDS } from './moverLevelWgsl.ts'
import { MOVER_LIGHT_WORDS, MOVERS_WORDS } from './moversWgsl.ts'
import {
  INTEGRATE_TILE_ARGS_WORDS,
  INTEGRATE_TILE_MODE_COUNT,
  PDF_LOBE_WORDS,
  SCENE_RAY_WORDS,
  SCREEN_PROBE_ARGS,
  SCREEN_PROBE_FORMATS as F,
  SCREEN_PROBE_PARAMS_BYTES,
  type ScreenProbeGeometry,
  gatherMipSide,
  integrateTiles,
  pixelTiles,
} from './screenProbeLayout.ts'

/** `GPUBufferUsage.UNIFORM`, written in the clear: the resources are also counted from Node (`screenProbeBytes`). */
const BUFFER_UNIFORM = 64

/** A pair of views taken in turn, one frame's and the next's. */
type Turn<T> = readonly [T, T]

/** Texels along each axis of the irradiance texture: nine to a probe in a row of harmonics, or the octahedral
 *  map's square with its border, which the harmonics share (their first nine texels) where the probes keep an extra ambient occlusion: its alpha holds the occlusion by normal. */
function irradianceSize(geometry: ScreenProbeGeometry, bordered: boolean): [number, number] {
  const border = IRRADIANCE_PROBE_SIDE + 2
  return bordered
    ? [geometry.tilesX * border, geometry.rows * border]
    : [geometry.tilesX * 9, geometry.rows]
}

/** The settings that shape the probes' textures: the irradiance's format, the texture of the extra ambient occlusion and the levels of detail the gather
 *  holds. */
type ProbeSettings = Pick<ScreenProbeSettings, 'irradianceFormat' | 'extraAo' | 'gatherMips'>

/** The textures of the probes: their records (this image's and the last's, whose depths and light the importance
 *  sampling reads), the rays, the trace's radiance and ends (read and written in place, stage after stage), the
 *  gathered radiance — the filter's passes taking turns, the last image's final one kept —, the levels of the gathered radiance with their border, the irradiance (with the extra ambient occlusion by normal in its alpha where
 *  the probes keep one), the radiance history this image and the last (the temporal filter of the probes: its radiance, with the images it
 *  holds in alpha, and the moving probes' code of the nearest hit beside them), and, where the settings ask it, the extra ambient occlusion
 *  by direction (the filter's passes taking turns). What a setting leaves off is a texel. */
function probeTextures(a: ResourceAllocator, g: ScreenProbeGeometry, settings: ProbeSettings) {
  const probes: [number, number] = [g.tilesX, g.rows]
  const traced: [number, number] = [g.tilesX * g.tracing, g.rows * g.tracing]
  const gathered: [number, number] = [g.tilesX * g.gather, g.rows * g.gather]
  const where = (on: boolean, size: [number, number]): [number, number] => (on ? size : [1, 1])
  const pair = <T>(make: (side: number) => T): Turn<T> => [make(0), make(1)]
  return {
    info: pair((side) => a.texture(`probes ${side}`, probes, F.info)),
    normal: a.texture('normals', probes, F.normal),
    ray: a.texture('rays', traced, F.ray),
    radiance: a.texture('trace radiance', traced, F.trace),
    hit: a.texture('trace ends', traced, F.hit),
    // Every probe's history where the setting asks it, else the moving probes' own (`spMovingHistory`): kept at every image.
    probeHistory: pair((side) => a.texture(`probe radiance history ${side}`, gathered, F.gather)),
    gather: pair((side) => a.texture(`gather ${side}`, gathered, F.gather)),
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
  ScreenProbeSettings,
  | 'occlusionDownsample'
  | 'integrateDownsample'
  | 'bentNormal'
  | 'tileClassification'
  | 'shortRangeGi'
>

/** The history a closure's textures of the pixels are made over, where it is a layer of a texture shared by the closures (`closureTextures`): the words, and the short-range global illumination. */
interface PixelHistory {
  history: Turn<GPUTextureView>
  shortRangeGiHistory: Turn<GPUTextureView>
}

/** The textures of the pixels: the history's words (what the lighting reads, the young history's filter's words laid over them where they are set aside), the
 *  young history's filtered words (`youngWords`, every closure's one texture: written at those pixels alone, and read by the copy that follows, before the next
 *  closure's filter writes it; a stand-in of one texel till the view admits them on their own, `admitYoungWords`) with the list of the tiles it runs over and their marks (`young`, `youngMarks`, a
 *  word a tile of `PIXEL_TILE_SIDE` pixels), the shading, the depth it was found at and its light's short memory (`short`), what the integration leaves for the temporal pass (the light, the
 *  rough specular and the back in one texel, a texel for each pixel the integration runs at: one in `integrateDownsample` along each side), where the temporal pass reads them
 *  from (`offsets`, a pixel each, where the integration is downsampled), the occlusion (with the bent normal where the level keeps it). With `layers`, the history
 *  of the words and of the short-range illumination are those layers (the closure's own), not textures of their own; `tag` names the closure in the labels. */
function pixelTextures(
  a: ResourceAllocator,
  geometry: ScreenProbeGeometry,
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
    short: pair((side) => a.texture(`history short ${side}${tag}`, [width, height], F.short)),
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
    shortRangeGi: a.texture(
      `short-range global illumination${tag}`,
      settings.shortRangeGi ? [ceilDiv(width, downsample), ceilDiv(height, downsample)] : [1, 1],
      F.shortRangeGi,
    ),
    shortRangeGiHistory:
      layers?.shortRangeGiHistory ??
      pair((side) =>
        a.texture(
          `short-range global illumination history ${side}`,
          settings.shortRangeGi ? [width, height] : [1, 1],
          F.shortRangeGi,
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
  geometry: ScreenProbeGeometry,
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
      settings.shortRangeGi ? [width, height] : [1, 1],
      F.shortRangeGi,
      closures,
    ),
  )
  const layersOf = (k: number): PixelHistory => ({
    history: pair((side) => words[side].layers[k]!),
    shortRangeGiHistory: pair((side) => gi[side].layers[k]!),
  })
  return {
    held: closures,
    /** Every closure's layer of the history and of the short-range illumination, to read together. */
    history: pair((side) => words[side].all),
    shortRangeGi: pair((side) => gi[side].all),
    /** The first closure's layers. */
    first: layersOf(0),
    /** The pixels' textures of each closure from the second. */
    sets: Array.from({ length: closures - 1 }, (_, at) =>
      pixelTextures(a, geometry, settings, youngWords, layersOf(at + 1), ` closure ${at + 1}`),
    ),
  }
}

/**
 * What a view's screen probes keep, at the sizes of `capacity` (`screenProbeGeometry`, of the size the view's targets are made at):
 * the probes' records, the rays' words, the trace's radiance and ends, the gathered radiance, the probes' irradiance, the pixels'
 * history (with the shading and depth it was found at), the young history's filtered words with the list and marks of the tiles its filter runs over,
 * what the integration leaves them, and the occlusion; and the buffers: each probe's pixel, its cosine lobes, whether it is disoccluded, its share of
 * rays that move, the records of the mover's level of the uniform probes (this image's and the last's), the placement's mask, counts and lists,
 * the list of the rays the screen left to the scene (and the head that empties it), the movers' clusters the scene traces them through and
 * what the probes' rays found on them, the indirect arguments of the kernels over the probes in use, the tiles of pixels each integration is dispatched over (and their arguments). All written by compute passes, so every texture is a
 * storage texture and a sampled one.
 */
export function createScreenProbeResources(
  a: ResourceAllocator,
  capacity: ScreenProbeGeometry,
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
    params: a.buffer('parameters', SCREEN_PROBE_PARAMS_BYTES / 4, 'uniform'),
    ...probeTextures(a, capacity, settings),
    ...pixelTextures(a, capacity, settings, youngWords, held?.first),
    /** The pixel data of the closures past the first (`closureTextures`): none for a view of one closure, whose resources are the single-closure ones. */
    closures: held,
    pixels: storage('probe pixels', maxProbes),
    brdf: storage('cosine lobes', maxProbes * PDF_LOBE_WORDS),
    disocclusion: storage('disocclusion', maxProbes),
    moving: storage('probe moving', maxProbes),
    // The uniform probes' records of the mover's level (`moverLevelWgsl.ts`), this image's and the last's: the temporal pass carries the
    // pixels' history by this image's level less the last image's.
    levels: [
      storage('probe levels 0', uniform * PROBE_LEVEL_WORDS),
      storage('probe levels 1', uniform * PROBE_LEVEL_WORDS),
    ] as const,
    mask: storage('placement mask', tilesX * tilesY),
    header: storage('tile kept ranks', tilesX * tilesY),
    indices: storage('tile probe numbers', tilesX * tilesY * samplesX * samplesY),
    counts: a.buffer('adaptive count', 1, 'counter'),
    args: a.buffer('arguments', SCREEN_PROBE_ARGS.words, 'args'),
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
    // The movers' clusters the scene stage traces its rays through past their reach (`moversWgsl.ts`): listed as storage, read as a uniform.
    movers: a.buffer('movers', MOVERS_WORDS, 'storage', BUFFER_UNIFORM),
    // What the probes' rays found on each cluster this image, by face (`moverRaysWgsl.ts`): cleared with the list.
    moverLight: storage('mover light', MOVER_LIGHT_WORDS),
  }
}

/** The bytes of the young history's filtered words of a view of `capacity` (`admitYoungWords`). */
export function youngWordsBytes(capacity: Pick<ScreenProbeGeometry, 'width' | 'height'>) {
  const counting = countingAllocator()
  counting.texture('young words', [capacity.width, capacity.height], F.history)
  return counting.bytes()
}

/** The resources of a view, made. */
export type ScreenProbeResources = ReturnType<typeof createScreenProbeResources>

/** Bytes the resources of a view of `capacity` and `settings` would hold. */
export function screenProbeBytes(
  capacity: ScreenProbeGeometry,
  settings: ProbeSettings & PixelSettings,
  closures = 1,
) {
  const counting = countingAllocator()
  createScreenProbeResources(counting, capacity, settings, closures)
  return counting.bytes()
}
