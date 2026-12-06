/**
 * THE SAMPLED LIGHTING'S VOLUMES, their resources (`volumeWgsl.ts` draws into them, the fog's scatter and the translucent light volume's injection read them). Two domains: the fog's froxel grid (the
 * pixels of a voxel, the depth slices and their law are `sampledLightsVolumeGridPixelSize`, `…GridSizeZ`, `…DepthDistributionScale`), which the translucent light volume shares where
 * `sampledLightsVolumeUnified` holds; and, where it does not, the translucent light volume's own cells (its two cascades stacked, `sampledLightsTranslucentLightVolume*`). Each holds the samples of its
 * downsampled voxels, the sets of the lights each tile of voxels drew in this image and in the one before (the guide of the next draw) and its uniform. A grid is remade when the view or the settings
 * change, and its history is dropped with it, with a camera cut or a skipped image.
 */
import { halton } from '../../../../math/src/sequence/halton.ts'
import { followsLast } from '../../frame/loop/imageNumber.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { writeClipDepth } from '../../gpu/core/selectionProjection.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { sliceParams } from '../../lighting/fog/layout.ts'
import {
  VOLUME_HASH_TILE,
  VOLUME_HASH_WORDS,
  VOLUME_PARAMS_WORDS,
} from '../../lighting/lightSampling/volumeWgsl.ts'
import {
  sampledMinSampleWeightEstimate,
  sampledSamplesPerVoxel3d,
  sampledVolumeDownsampleFactor,
  type SampledLightsSettings,
} from '../../lighting/lightSampling/parameters.ts'
import { directionalRatio } from '../../lighting/lightSampling/paramsWgsl.ts'

/** What the passes bind and the readers read of a volume. */
export interface SampledVolumeBinding {
  params: GPUBuffer
  samplesWrite: GPUTextureView
  samplesRead: GPUTextureView
  /** The marks of the samples whose ray is to be traced, the list of those samples, its length and the arguments of the dispatch over it (`volumeTraceWgsl.ts`). */
  rays: GPUTextureView
  compactData: GPUBuffer
  compactCount: GPUBuffer
  compactArgs: GPUBuffer
  /** The samples' texture size along each axis. */
  sampleSize: readonly [number, number, number]
  hashHistory: GPUBuffer
  hashCurrent: GPUBuffer
  ratios: GPUBuffer
  /** The voxels of the downsampled grid along each axis, and the tiles of the hash. */
  downSize: readonly [number, number, number]
  hashTiles: readonly [number, number, number]
  /** The image this binding was prepared for, and the last image whose pass drew the samples (set by the pass): a reader uses the samples only of the same image. */
  image: number
  drawn: number
}

/** What an image gives the volumes: the settings, the camera the fog's grid is placed by and what the draw is guided by. */
export interface SampledVolumeImage {
  settings: SampledLightsSettings
  /** The pixels of the view, the camera's near plane and the volume's far end, in metres (the fog's grid). */
  width: number
  height: number
  near: number
  far: number
  /** The image's number among the view's own frames (`run.viewFrames`), its frame index for the jitter, whether the camera cut the history, the view-projection of the image before (zeros for none). */
  image: number
  frame: number
  cut: boolean
  previousViewProjection: ArrayLike<number>
  /** The buffer of the lights' power ratios, none while they are not measured. */
  ratios?: GPUBuffer
  /** The camera the grid is placed by (`mlp`): its eye and forward, its view-projection and the inverse, its projection (the depth buffer's map to a view depth), the pre-exposure. */
  camera: {
    eye: ArrayLike<number>
    forward: ArrayLike<number>
    viewProj: ArrayLike<number>
    inverseViewProj: ArrayLike<number>
    projection: ArrayLike<number>
    perspective: boolean
  }
  preExposure: number
  /** The fog's phase function anisotropy, the sun's rank in the light buffer (-1 none) and the columns and rows of the light grid. */
  anisotropy: number
  /** The fog's scale of the inverse square's bias per cell radius (`volumetricFogLampSoftening`). */
  lampSoftening: number
  sunRank: number
  lightCells: readonly [number, number]
}

/** The translucent light volume's own cells (the domain where it does not share the fog's samples): `dim` cells a side, its two cascades' boxes. */
export interface SampledTranslucencyImage extends Omit<
  SampledVolumeImage,
  'width' | 'height' | 'near' | 'far' | 'anisotropy' | 'lampSoftening'
> {
  dim: number
  /** For each cascade, the corner of its box and the size of a cell. */
  cascades: readonly [
    { corner: ArrayLike<number>; cell: number },
    { corner: ArrayLike<number>; cell: number },
  ]
  width: number
  height: number
}

/** The depth buffer's map to a view depth, rewritten each image. */
const depthMap: [number, number] = [0, 0]
/** `v` divided by `by`, rounded up, axis by axis, written into `into`. */
function ceil3(
  v: readonly [number, number, number],
  by: readonly [number, number, number],
  into: [number, number, number],
) {
  into[0] = ceilDiv(v[0], by[0])
  into[1] = ceilDiv(v[1], by[1])
  into[2] = ceilDiv(v[2], by[2])
  return into
}

/** What differs between the two domains once the settings are read: the grid, its downsample, its samples, the weights and the place a voxel's samples are taken at.
 *  One a domain, written again at each image (`fogShape`, `translucencyShape`). */
interface DomainShape {
  readonly grid: [number, number, number]
  pixel: number
  shift: number
  per: readonly [number, number, number]
  readonly law: { b: number; o: number; s: number }
  minWeight: number
  guide: boolean
  worldTraces: boolean
  culled: boolean
  readonly jitter: [number, number, number]
  anisotropy: number
  biasScale: number
}

const createShape = (): DomainShape => ({
  grid: [0, 0, 0],
  pixel: 0,
  shift: 0,
  per: [0, 0, 0],
  law: { b: 0, o: 0, s: 0 },
  minWeight: 0,
  guide: false,
  worldTraces: false,
  culled: false,
  jitter: [0, 0, 0],
  anisotropy: 0,
  biasScale: 0,
})

/** The samples' texture and the two sets of hashes of a grid, with the grid, downsample and samples a voxel it was made for. */
function createGridResources(
  device: GPUDevice,
  shape: DomainShape,
  down: readonly [number, number, number],
  tiles: readonly [number, number, number],
) {
  const sampleSize = [
    down[0] * shape.per[0],
    down[1] * shape.per[1],
    down[2] * shape.per[2],
  ] as const
  const storage3d = (label: string) =>
    device.createTexture({
      label,
      size: [...sampleSize],
      dimension: '3d',
      format: 'r32uint',
      usage: GPUTextureUsage.STORAGE_BINDING,
    })
  const samples = storage3d('Trillion3D sampled volume samples')
  const rays = storage3d('Trillion3D sampled volume rays')
  const storage = (label: string, size: number, usage = 0) =>
    device.createBuffer({ label, size, usage: GPUBufferUsage.STORAGE | usage })
  const hashBytes = tiles[0] * tiles[1] * tiles[2] * VOLUME_HASH_WORDS * 4
  return {
    grid: [shape.grid[0], shape.grid[1], shape.grid[2]] as const,
    shift: shape.shift,
    per: shape.per,
    samples,
    rays,
    sampleSize,
    writeView: samples.createView({ dimension: '3d' }),
    readView: samples.createView({ dimension: '3d' }),
    raysView: rays.createView({ dimension: '3d' }),
    compactData: storage(
      'Trillion3D sampled volume trace list',
      sampleSize[0] * sampleSize[1] * sampleSize[2] * 4,
    ),
    compactCount: storage('Trillion3D sampled volume trace count', 16),
    compactArgs: storage('Trillion3D sampled volume trace args', 16, GPUBufferUsage.INDIRECT),
    hash: [0, 1].map((i) =>
      device.createBuffer({
        label: `Trillion3D sampled volume hash ${i}`,
        size: hashBytes,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      }),
    ),
  }
}
type GridResources = ReturnType<typeof createGridResources>

/** The switches and sizes of the uniform's integer words (`ML_PARAMS_WGSL`): the grid, the samples, the flags, the tiles, the domain. */
function writeWords(
  u: Uint32Array,
  input: SampledVolumeImage | SampledTranslucencyImage,
  shape: DomainShape,
  domain: number,
  down: readonly number[],
  tiles: readonly number[],
  history: boolean,
) {
  const { settings } = input
  u[0] = shape.grid[0]
  u[1] = shape.grid[1]
  u[2] = shape.grid[2]
  u[3] = shape.pixel
  u[4] = down[0]!
  u[5] = down[1]!
  u[6] = down[2]!
  u[7] = shape.shift
  u[8] = shape.per[0]
  u[9] = shape.per[1]
  u[10] = shape.per[2]
  u[11] = shape.per[0] * shape.per[1] * shape.per[2]
  u[12] = shape.guide ? 1 : 0
  u[13] = history ? 1 : 0
  u[14] = shape.worldTraces ? 1 : 0
  u[15] = settings.sampledLightsMergeRays ? 1 : 0
  u[16] = settings.sampledLightsDirectional ? 1 : 0
  u[17] = input.frame >>> 0
  u[18] = input.ratios ? 1 : 0
  u[19] = shape.culled ? 1 : 0
  u[20] = tiles[0]!
  u[21] = tiles[1]!
  u[22] = tiles[2]!
  u[23] = 0
  u[24] =
    settings.sampledLightsVolumeUnified && settings.sampledLightsTranslucentLightVolume ? 1 : 0
  u[25] = domain
  u[26] = input.lightCells[0]
  u[27] = input.lightCells[1]
}

/** The 16 floats of `matrix` written into `f` from `at`. */
function putMatrix(f: Float32Array, at: number, matrix: ArrayLike<number>) {
  for (let k = 0; k < 16; k++) f[at + k] = matrix[k]!
}

/** The weights and the places of the uniform's float words: the depth law, the weights, the jitter, the camera and the cascades. */
function writeFloats(
  f: Float32Array,
  input: SampledVolumeImage | SampledTranslucencyImage,
  shape: DomainShape,
  cascades: SampledTranslucencyImage['cascades'] | undefined,
) {
  const { settings, camera } = input
  f[28] = shape.law.b
  f[29] = shape.law.o
  f[30] = shape.law.s
  f[31] = 1 / shape.grid[2]
  f[32] = shape.minWeight
  f[33] = sampledMinSampleWeightEstimate(settings)
  f[34] = settings.sampledLightsHiddenWeight
  f[35] = settings.sampledLightsHiddenWeightOnHistoryMiss
  f[36] = directionalRatio(settings.sampledLightsDirectionalFraction)
  f[37] = settings.sampledLightsDirectionalMinClampWeight
  f[38] = settings.sampledLightsMaxShadingWeight
  f[39] = settings.sampledLightsMaxShadingWeightHidden
  f[40] = shape.jitter[0]
  f[41] = shape.jitter[1]
  f[42] = shape.jitter[2]
  f[43] = shape.anisotropy
  f[44] = shape.biasScale
  f[45] = 0
  f[46] = 0
  f[47] = input.sunRank
  // A float array rounds each double it is given, as `Math.fround` would.
  putMatrix(f, 48, input.previousViewProjection)
  writeClipDepth(depthMap, camera.projection)
  f[64] = camera.eye[0]!
  f[65] = camera.eye[1]!
  f[66] = camera.eye[2]!
  f[67] = 1
  f[68] = camera.forward[0]!
  f[69] = camera.forward[1]!
  f[70] = camera.forward[2]!
  f[71] = 0
  f[72] = input.width
  f[73] = input.height
  f[74] = camera.perspective ? 0 : 1
  f[75] = input.preExposure
  f[76] = depthMap[0]
  f[77] = depthMap[1]
  f[78] = 0
  f[79] = 0
  putMatrix(f, 80, camera.viewProj)
  putMatrix(f, 96, camera.inverseViewProj)
  if (!cascades) return
  for (let i = 0; i < cascades.length; i++) {
    const { corner, cell } = cascades[i]!
    const at = 112 + i * 8
    f[at] = corner[0]!
    f[at + 1] = corner[1]!
    f[at + 2] = corner[2]!
    f[at + 3] = cell
  }
}

/** A domain's uniform and the stand-in bound where an image gives no ratios. */
function domainBuffers(device: GPUDevice) {
  return {
    params: device.createBuffer({
      label: 'Trillion3D sampled volume params',
      size: VOLUME_PARAMS_WORDS * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
    standIn: device.createBuffer({
      label: 'Trillion3D sampled volume no ratios',
      size: 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    }),
  }
}

/** A grid's resources retired: what the commands of this image already encoded may still name them. */
function retireGrid(device: GPUDevice, made: GridResources) {
  retire(device, made.samples)
  retire(device, made.rays)
  retire(device, made.compactData)
  retire(device, made.compactCount)
  retire(device, made.compactArgs)
  retire(device, made.hash[0]!)
  retire(device, made.hash[1]!)
}

/** Whether `grid` was made for the grid, downsample and samples a voxel of `shape`. */
const gridFits = (grid: GridResources, shape: DomainShape) =>
  grid.grid[0] === shape.grid[0] &&
  grid.grid[1] === shape.grid[1] &&
  grid.grid[2] === shape.grid[2] &&
  grid.shift === shape.shift &&
  grid.per === shape.per

/** The one record a domain's binding is written into while its grid stands: its uniform and the downsampled grid's and hash's sizes, the rest
 *  written by each image (`bindGrid`). */
function newBinding(
  params: GPUBuffer,
  standIn: GPUBuffer,
  made: GridResources,
  down: readonly [number, number, number],
  tiles: readonly [number, number, number],
): SampledVolumeBinding {
  return {
    params,
    samplesWrite: made.writeView,
    samplesRead: made.readView,
    rays: made.raysView,
    compactData: made.compactData,
    compactCount: made.compactCount,
    compactArgs: made.compactArgs,
    sampleSize: made.sampleSize,
    hashHistory: made.hash[0]!,
    hashCurrent: made.hash[0]!,
    ratios: standIn,
    downSize: down,
    hashTiles: tiles,
    image: -1,
    drawn: -1,
  }
}

/** The image's binding: the grid's views and buffers, the hash it reads the history from and the one it writes this turn, the ratios, the image. */
function bindGrid(
  into: SampledVolumeBinding,
  made: GridResources,
  turn: number,
  ratios: GPUBuffer,
  image: number,
) {
  into.samplesWrite = made.writeView
  into.samplesRead = made.readView
  into.rays = made.raysView
  into.compactData = made.compactData
  into.compactCount = made.compactCount
  into.compactArgs = made.compactArgs
  into.sampleSize = made.sampleSize
  into.hashHistory = made.hash[turn ^ 1]!
  into.hashCurrent = made.hash[turn]!
  into.ratios = ratios
  into.image = image
  into.drawn = -1
}

/** One domain's resources. */
function createDomain(device: GPUDevice, domain: 0 | 1) {
  const { params, standIn } = domainBuffers(device)
  let made: GridResources | undefined
  let turn = 0
  let lastImage = -2
  /** The binding of the image, none while the domain holds no grid; `held` is the one record it is
   *  written into while the grid stands, let go with it (`release`): it names the grid's views. */
  let binding: SampledVolumeBinding | undefined
  let held: SampledVolumeBinding | undefined
  // What an image writes, in place: the shape, the downsampled grid, the hash's tiles, the uniform's words.
  const shape = createShape()
  const down: [number, number, number] = [0, 0, 0]
  const tiles: [number, number, number] = [0, 0, 0]
  const by: [number, number, number] = [1, 1, 1]
  const words = new ArrayBuffer(VOLUME_PARAMS_WORDS * 4)
  const u = new Uint32Array(words)
  const f = new Float32Array(words)
  const release = () => {
    binding = held = undefined
    if (!made) return
    retireGrid(device, made)
    made = undefined
  }
  return {
    release,
    current: () => binding,
    /** The shape the next `prepare` reads, written by the caller (`fogShape`, `translucencyShape`). */
    shape,
    prepare(
      input: SampledVolumeImage | SampledTranslucencyImage,
      cascades: SampledTranslucencyImage['cascades'] | undefined,
    ): SampledVolumeBinding {
      by[0] = by[1] = by[2] = 1 << shape.shift
      ceil3(shape.grid, by, down)
      ceil3(shape.grid, VOLUME_HASH_TILE, tiles)
      let history = followsLast(lastImage, input.image) && !input.cut && shape.guide
      if (!made || !gridFits(made, shape)) {
        release()
        made = createGridResources(device, shape, down, tiles)
        history = false
      }
      lastImage = input.image
      turn ^= 1
      writeWords(u, input, shape, domain, down, tiles, history)
      writeFloats(f, input, shape, cascades)
      device.queue.writeBuffer(params, 0, words)
      const into = (held ??= newBinding(params, standIn, made, down, tiles))
      bindGrid(into, made, turn, input.ratios ?? standIn, input.image)
      return (binding = into)
    },
    dispose() {
      // What the commands of this image already encoded may still name is retired, never destroyed at once.
      release()
      retire(device, params)
      retire(device, standIn)
    },
  }
}

/** The fog grid's shape, written into `shape`: a froxel grid on the screen's pixels, its depth law from the view's range. */
function fogShape(input: SampledVolumeImage, shape: DomainShape) {
  const { settings } = input
  const pixel = settings.sampledLightsVolumeGridPixelSize
  shape.grid[0] = ceilDiv(input.width, pixel)
  shape.grid[1] = ceilDiv(input.height, pixel)
  shape.grid[2] = settings.sampledLightsVolumeGridSizeZ
  const near = Math.max(input.near, 1e-3)
  shape.pixel = pixel
  shape.shift = sampledVolumeDownsampleFactor(settings) === 2 ? 1 : 0
  shape.per = sampledSamplesPerVoxel3d(settings.sampledLightsVolumeSamplesPerVoxel)
  sliceParams(
    near,
    Math.max(input.far, near + 1e-3),
    settings.sampledLightsVolumeDepthDistributionScale,
    shape.grid[2],
    shape.law,
  )
  shape.minWeight = settings.sampledLightsVolumeMinSampleWeight
  shape.guide = settings.sampledLightsVolumeGuideByHistory
  shape.worldTraces = settings.sampledLightsVolumeWorldSpaceTraces
  shape.culled = settings.sampledLightsVolumeHzbOcclusionTest
  shape.jitter[0] = halton(input.frame & 1023, 2)
  shape.jitter[1] = halton(input.frame & 1023, 3)
  shape.jitter[2] = halton(input.frame & 1023, 5)
  shape.anisotropy = input.anisotropy
  shape.biasScale = input.lampSoftening
}

/** The translucency grid's shape, written into `shape`: the cascades' cells, no depth law, no jitter. */
function translucencyShape(input: SampledTranslucencyImage, shape: DomainShape) {
  const { settings } = input
  shape.grid[0] = input.dim
  shape.grid[1] = input.dim
  shape.grid[2] = 2 * input.dim
  shape.pixel = 0
  shape.shift = settings.sampledLightsTranslucentLightVolumeDownsample === 2 ? 1 : 0
  shape.per = sampledSamplesPerVoxel3d(settings.sampledLightsTranslucentLightVolumeSamplesPerVoxel)
  shape.law.b = 0
  shape.law.o = 1
  shape.law.s = 1
  shape.minWeight = settings.sampledLightsTranslucentLightVolumeMinSampleWeight
  shape.guide = settings.sampledLightsTranslucentLightVolumeGuideByHistory
  shape.worldTraces = settings.sampledLightsVolumeWorldSpaceTraces
  shape.culled = false
  shape.jitter[0] = shape.jitter[1] = shape.jitter[2] = 0.5
  shape.anisotropy = 0
  shape.biasScale = 0
}

/** The sampled lighting's volumes of a device. */
export function createSampledVolume(device: GPUDevice) {
  const fog = createDomain(device, 0)
  const translucency = createDomain(device, 1)
  return {
    /** The fog's volume of this image, none where the settings leave the lights to the walk of their lists; its uniform is written now. */
    prepare(input: SampledVolumeImage): SampledVolumeBinding | undefined {
      const { settings } = input
      if (!settings.sampledLights || !settings.sampledLightsVolume) {
        fog.release()
        return undefined
      }
      fogShape(input, fog.shape)
      return fog.prepare(input, undefined)
    },
    /** The translucent light volume's own volume of this image (where it does not share the fog's), its cells' centres the samples' places. */
    prepareTranslucency(input: SampledTranslucencyImage): SampledVolumeBinding | undefined {
      const { settings } = input
      if (
        !settings.sampledLights ||
        !settings.sampledLightsTranslucentLightVolume ||
        settings.sampledLightsVolumeUnified
      ) {
        translucency.release()
        return undefined
      }
      translucencyShape(input, translucency.shape)
      return translucency.prepare(input, input.cascades)
    },
    /** The fog's volume released: the settings leave the lights to the walk of their lists. */
    releaseFog: fog.release,
    /** The translucent light volume's own volume released, retired: no cell of its own is sampled this
     *  image — no volume made, or one sharing the fog's samples (`encodeSampledVolume`). */
    releaseTranslucency: translucency.release,
    dispose() {
      fog.dispose()
      translucency.dispose()
    },
  }
}
