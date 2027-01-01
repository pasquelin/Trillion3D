import type { SparseVolumeEntry } from './file/sparseVolumeFile.ts'
import {
  advanceDensityVolumeFrame,
  playsOn,
} from '../../../../sdk-core/src/scene/densityVolume/playback.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { VECTOR_FORMAT } from '../../post/taa/velocityWgsl.ts'
import {
  densityVolumeBounds,
  type ResolvedDensityVolume,
} from '../../../../sdk-core/src/scene/densityVolume/contracts.ts'
import { type WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { idleTooLong } from '../../gpu/core/idleKeep.ts'
import type { CompiledGraph } from '../../materials/graph/compile.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import { compileHeld } from '../../materials/graph/graphCompiler.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import { compileKept, isRefusal } from '../../materials/graph/kept.ts'
import { SHADOW_COLOR_SAMPLE_WGSL } from '../../materials/virtual/wgsl.ts'
import { createVolumeImage } from './liveShadingGpu.ts'
import { newBounds, worldBoundsOf, type HeldBounds } from './volumeLod.ts'
import {
  DENSITY_VOLUME_FORMAT,
  DENSITY_VOLUME_MAX_SPARSE,
  compositeBeerLayoutEntries,
  compositeLayoutEntries,
  compositeProgram,
  type DensityVolumeVariant,
  holdoutLayoutEntries,
  liveShadingLayoutEntries,
  liveShadingProgram,
  sparseAllowed,
  sparseSlotsOf,
} from './liveShadingProgram.ts'
import { type DensityVolumeShadowMap } from './beerShadowMapGpu.ts'
import type { PackResources } from './beerShadowMapPack.ts'
import { type SparseVolumeFrameGpu, uploadSparseVolumeFrame } from './sparseVolumeGpu.ts'
import type { FileVolumes, FollowedVolumes, SparseVolumes } from './file/sparseVolumeLoad.ts'
import type { VoxelGrids } from './voxelGridShadows.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { viewKey } from '../../frame/backend/state/viewKey.ts'
import { releaseEveryView } from '../../frame/backend/state/view.ts'
import { publishDensityVolumeCamera } from './cameraMap.ts'
import { publishDensityVolumeShadowBuffer } from './volumeShadowRead.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { WORLD_TIME, clockMoves } from '../../materials/graph/clocks.ts'
import {
  pipelineLayoutOf,
  preparedFullscreen,
  type PreparedPipeline,
} from '../../lighting/deferred/fullscreen.ts'
import { preparedComputeStage } from '../../gpu/core/computeStages.ts'

/** The pipelines of a program, by the slot they fill. */
type PipelineSlot =
  'cache' | 'march' | 'beer' | 'ao' | 'existence' | 'dilate' | 'bake' | 'adaptiveVolumeShadow'

export interface Program {
  readonly compiled: CompiledGraph
  readonly layout: GPUBindGroupLayout
  /** What else decides the program (`programOf`): the beer map's format, whether it binds the
   *  holdout, and its variant. */
  readonly beerFormat: GPUTextureFormat
  readonly holdout: boolean
  readonly variant: DensityVolumeVariant
  cache?: GPUComputePipeline
  march?: GPUComputePipeline
  beer?: GPUComputePipeline
  ao?: GPUComputePipeline
  existence?: GPUComputePipeline
  dilate?: GPUComputePipeline
  bake?: GPUComputePipeline
  adaptiveVolumeShadow?: GPUComputePipeline
  /** The module the pipelines are of, and the pass that samples the material at the voxels of a grid (made when a grid is built, `voxelGrid/gridVolume.ts`). */
  module?: GPUShaderModule
  raster?: GPUComputePipeline
}

/** A frame uploaded: frame `index` of the sparse volume of `entry`, on the GPU. */
interface Upload {
  readonly entry: SparseVolumeEntry
  readonly index: number
  readonly gpu: SparseVolumeFrameGpu
}

export interface Targets {
  readonly size: readonly [number, number]
  readonly factor: number
  readonly images: [GPUTexture, GPUTexture]
}

/** What the volumes keep for the whole scene, read and made once whatever the number of views: the sparse volumes' file and the frames uploaded
 *  from it, the programs compiled for the graphs, the composition's pipelines, the sampler and the one-texel stand-ins. */
export interface SceneState {
  /** The runtime the part belongs to (`scenes`) and the views that hold it: it is freed when the last lets go. */
  readonly owner: WebgpuPagesRuntime
  /** The device the scene's resources are made on. */
  readonly device: GPUDevice
  readonly holders: Set<object>
  /** The image the last view let go in, for the keeping delay of the part that stays (`dropIdleScene`). */
  idleSince?: number
  /** The programs of each compiled graph, held weakly — kept while its graph is, an edit's going
   *  with the graph it was compiled of —, each told by what else decides it (`Program.beerFormat`,
   *  `holdout`, `variant`). */
  programs: WeakMap<CompiledGraph, Program[]>
  /** The volumes read, and the files their read was asked for last (`SparseVolumesReader.revision`), refused or not. */
  sparse?: SparseVolumes
  filesRead?: number
  /** What each file followed brought, by its record. */
  readonly landed: Map<FollowedVolumes, FileVolumes>
  /** Set once the part is replaced or dropped: a read of the sparse volumes' file still running lands nowhere. */
  closed: boolean
  /** The frame uploaded of each volume slot (`uploadOf`'s `owner`): the one it shows. */
  uploads: Map<string, Upload>
  /** The frame each playing volume shows and the world's time of its last advance (`playbackSeconds`), NaN before the first: one animation for the whole
   *  scene, whatever the number of views. */
  frames: Map<string, number>
  lastClock: number
  sampler?: GPUSampler
  stand?: GPUTexture
  /** A texture no pass reads, bound where a pass reads the cache it does not write. */
  standOut?: GPUTexture
  /** A one-cell page table, bound for a sparse volume slot with no volume. */
  standPages?: GPUTexture
  /** What the beer map and the velocity bindings hold where a pass does not use them. */
  standBeer?: GPUTexture
  /** The beer map's write stand-in of each storage format a view asked: views of a scene may differ, none destroys another's. */
  standBeerOut: Map<GPUTextureFormat, GPUTexture>
  standVelocity?: GPUTexture
  compose?: {
    layout: GPUBindGroupLayout
    pipeline?: GPURenderPipeline
    upsample?: GPURenderPipeline
    /** The pass that adds the holdout to the alpha, with its layout. */
    holdout?: GPURenderPipeline
    holdoutLayout: GPUBindGroupLayout
    /** The composition with the translucency, which reads the beer map of the camera and the depth. */
    beer?: GPURenderPipeline
    beerLayout: GPUBindGroupLayout
    format: GPUTextureFormat
  }
}

/** What a view keeps of the volumes: the images its size and its camera decide, the buffers and caches its frame writes, the maps of its lights, and the scene's part
 *  (`scene`) it shares with the other views. */
export interface State {
  /** The device the view's resources are made on: the release retires them there. */
  readonly device: GPUDevice
  readonly scene: SceneState
  targets?: Targets
  caches: Map<string, GPUTexture>
  /** The buffers and images the frame writes, kept by role: a destroyed resource cannot be submitted, and one a frame writes
   *  twice would keep the last write. */
  buffers: Map<string, GPUBuffer>
  steps: Map<string, GPUTexture>
  /** The camera's beer map and the volumes' radiance in two layers (`cameraMap.ts`), at the volumes' size. */
  camera?: { texture: GPUTexture; view: GPUTextureView; size: readonly [number, number] }
  /** The voxel grids the last shadows phase built (`voxelGridShadows.ts`), for the passes that read them. */
  voxelGrids?: VoxelGrids
  /** The maps of the lights the last image built (packed by `packShadowMaps`). */
  maps: DensityVolumeShadowMap[]
  /** The maps of the lights packed in one buffer for the passes that apply the lights (`beerShadowMapPack.ts`), none where there is none. */
  packedMaps?: GPUBuffer
  pack?: PackResources
  /** The volumes the view's last image placed, a record each written in place (`placeVolumes`). */
  placed: Placement[]
  /** The clocks the volumes the view's last image placed read (`timeReadOf`): the world's time where one plays on (`placementOf`'s
   *  `moving`), 0 for none; the hold draws the view again where it moved since (`densityVolumesPlaying`). */
  animated: number
  /** The options whose held resources the view let go of, a bit each, as its last image found them off (`releaseSwitchedOff`):
   *  walked again only where one more turned off since. */
  released: number
}

/** The views' states, by the view's key (`viewKey`), and the scenes', by the runtime. */
export const states = new WeakMap<object, State>()
const scenes = new WeakMap<WebgpuPagesRuntime, SceneState>()

/** The scene's part of the volumes' state, made at the first ask and again where the device changed (the old one destroyed at once). */
export const sceneOf = (rt: WebgpuPagesRuntime, device: GPUDevice) => {
  let scene = scenes.get(rt)
  if (scene && scene.device !== device) {
    const old = scene
    old.closed = true
    // The device was replaced: no command naming the old part will be submitted, so it goes at once.
    retireSceneGpu(old, true)
    scene = undefined
  }
  if (!scene)
    scenes.set(
      rt,
      (scene = {
        owner: rt,
        device,
        holders: new Set(),
        programs: new WeakMap(),
        closed: false,
        uploads: new Map(),
        landed: new Map(),
        standBeerOut: new Map(),
        frames: new Map(),
        lastClock: NaN,
      }),
    )
  return scene
}

/** The buffer of the role `key`, `size` bytes, made at the first ask and again if its size changed. */
export function bufferOf(
  held: State,
  device: GPUDevice,
  key: string,
  size: number,
  usage: GPUBufferUsageFlags,
) {
  let buffer = held.buffers.get(key)
  if (buffer?.size !== size) {
    // The image being encoded may still name the one it replaces.
    if (buffer) retire(held.device, buffer)
    buffer = device.createBuffer({ label: `Trillion3D density volume ${key}`, size, usage })
    held.buffers.set(key, buffer)
  }
  return buffer
}

/** The image of the role `key` at `size`, made at the first ask and again if its size changed. */
export function stepImage(
  held: State,
  device: GPUDevice,
  key: string,
  size: readonly [number, number],
  format: GPUTextureFormat = 'rgba16float',
) {
  let image = held.steps.get(key)
  if (image?.width !== size[0] || image.height !== size[1] || image.format !== format) {
    if (image) retire(held.device, image)
    image = createVolumeImage(device, size, `Trillion3D density volume ${key}`, format)
    held.steps.set(key, image)
  }
  return image
}

/** Lets go of what a view held of the volumes, each buffer and texture retired on its device with
 *  the image that may still name it, the bytes the budget knows of it given back at once; at once
 *  where the device was `replaced`. */
function release(held: State, replaced: boolean) {
  const { device } = held
  for (const buffer of held.buffers.values()) retire(device, buffer, replaced)
  for (const image of held.steps.values()) retire(device, image, replaced)
  held.buffers.clear()
  held.steps.clear()
  for (const cache of held.caches.values()) retire(device, cache, replaced)
  if (held.targets) for (const image of held.targets.images) retire(device, image, replaced)
  if (held.camera) retire(device, held.camera.texture, replaced)
  held.camera = undefined
  held.maps = []
  held.packedMaps = undefined
  held.voxelGrids = undefined
  held.caches.clear()
  held.targets = undefined
}

/** A frame uploaded given back, its page table and atlases retired on `device` one texture at a time,
 *  the bytes the budget knows of each given back at once; at once where the device was `replaced`. */
function retireUpload(device: GPUDevice, gpu: SparseVolumeFrameGpu, replaced: boolean) {
  retire(device, gpu.pageTable, replaced)
  for (const texture of gpu.tiles) if (texture) retire(device, texture, replaced)
}

/** Takes what the scene's part holds on the GPU (the frames uploaded and the stand-ins) out of it at
 *  once, each texture retired on the scene's device with the image that may still name it, the bytes
 *  the budget knows of it given back at once — at once where the device was `replaced` —: the scene
 *  made again meanwhile uploads its own. */
function retireSceneGpu(scene: SceneState, replaced: boolean) {
  const gone = (texture: GPUTexture | undefined) => {
    if (texture) retire(scene.device, texture, replaced)
  }
  for (const { gpu } of scene.uploads.values()) retireUpload(scene.device, gpu, replaced)
  gone(scene.stand)
  gone(scene.standOut)
  gone(scene.standPages)
  gone(scene.standBeer)
  gone(scene.standVelocity)
  for (const texture of scene.standBeerOut.values()) gone(texture)
  scene.uploads.clear()
  scene.stand = scene.standOut = scene.standPages = undefined
  scene.standBeerOut.clear()
  scene.standBeer = scene.standVelocity = undefined
}

/** Lets go of the scene's part a runtime kept past its last view, after `IDLE_KEEP_IMAGES` images without one (a short off period re-reads and recompiles nothing),
 *  the session's read of the sparse volumes file with it (`SparseVolumesReader.forget`): the file and its frames read are held no more while the volumes stay off. */
export function dropIdleScene(rt: WebgpuPagesRuntime) {
  const scene = scenes.get(rt)
  if (scene && !scene.holders.size && idleTooLong(rt.run.frame, scene.idleSince ?? 0)) {
    scene.closed = true
    scenes.delete(rt)
    rt.context.sparseVolumesFile?.forget()
  }
}

/** A view's volumes released with the view, retired with the frame that may still name them: the state it held and the maps its lights published (the scene's part stays for the other views; with the last, its GPU part goes, retired, and the rest stays `IDLE_KEEP_IMAGES` images).
 *  `replaced`: the view's device was replaced, so nothing can still be in flight on it and everything goes at once. Whether it held any. */
export function releaseViewVolumes(gpu: { viewKey?: object }, replaced = false) {
  const key = viewKey(gpu)
  const found = states.get(key)
  states.delete(key)
  if (found) {
    const { scene } = found
    release(found, replaced)
    scene.holders.delete(key)
    if (!scene.holders.size) {
      // The GPU part is taken out at once and retired (the commands that may name it are done after the submit); the parsed file and the programs stay for a short off period (`dropIdleScene`).
      scene.idleSince = scene.owner.run.frame
      retireSceneGpu(scene, replaced)
    }
  }
  publishDensityVolumeCamera(gpu, undefined)
  publishDensityVolumeShadowBuffer(gpu, undefined)
  return !!found
}

/** The volumes module stopped (`passSlot.release`, `./volumesCode.ts`): every view's volumes of the
 *  session `rt` released as a view's release does (`releaseEveryView`), retired with the image
 *  that may still name them; then the scene's part dropped at once — its GPU part retired though a
 *  view the walk does not reach still holds it —, its programs with it, and the
 *  session's read of the sparse volumes file let go (`SparseVolumesReader.forget`): a start reads
 *  and compiles all again, as if made then. Whether it held any. */
export function releaseSessionVolumes(rt: WebgpuPagesRuntime) {
  let held = releaseEveryView(rt, releaseViewVolumes)
  const scene = scenes.get(rt)
  if (scene) {
    // A view the walk does not reach — a capture drawn aside, neither drawn nor kept — still holds
    // it: its GPU part goes now all the same, retired with the image that may name it, that view's
    // own state let go at its next image or its release (`heldStateOf`).
    if (scene.holders.size) retireSceneGpu(scene, false)
    scene.closed = true
    scenes.delete(rt)
    held = true
  }
  rt.context.sparseVolumesFile?.forget()
  return held
}

/** Lets go of the held resources whose role (their key) `drops` names: the buffers, the images and the cache textures a switched-off option left. */
export function dropHeld(held: State, drops: (key: string) => boolean) {
  for (const group of [held.buffers, held.steps, held.caches] as Map<
    string,
    GPUBuffer | GPUTexture
  >[])
    for (const [key, resource] of group)
      if (drops(key)) {
        // The image being encoded may still name it.
        retire(held.device, resource)
        group.delete(key)
      }
}

/** Lets go of the frames uploaded whose owner (`uploadOf`'s `owner`) `drops` names, each texture retired with the image that may still name it, the
 *  bytes the budget knows of it given back at once. */
export function dropUploads(scene: SceneState, drops: (owner: string, upload: Upload) => boolean) {
  for (const [owner, upload] of scene.uploads)
    if (drops(owner, upload)) {
      retireUpload(scene.device, upload.gpu, false)
      scene.uploads.delete(owner)
    }
}

/** A volume's graph compiled for the volumes' passes (`compiledOf`), refused where it reads no
 *  sparse volume or more than the passes bind. */
function compileVolumeGraph(graph: MaterialGraph) {
  const compiled = compileHeld(graph, {
    sample: SHADOW_COLOR_SAMPLE_WGSL,
    derivatives: 'neighbours',
    named: true,
  })
  if (!compiled.uses.sparseVolumes) throw new Error('a density volume graph reads a sparse volume')
  if (sparseSlotsOf(compiled).length > DENSITY_VOLUME_MAX_SPARSE)
    throw new Error(
      `a density volume graph reads at most ${DENSITY_VOLUME_MAX_SPARSE} sparse volumes`,
    )
  return compiled
}

/** The volume's graph compiled for this pass, kept: none where it does not compile or reads what the pass cannot bind, nor while
 *  the material graph's compiler is absent (`compileKept`): the volume is drawn once it arrived. Asked at each image, it makes
 *  nothing once compiled. */
export function compiledOf(volume: ResolvedDensityVolume): CompiledGraph | undefined {
  if (!volume.graph) return undefined
  const made = compileKept(volume.graph, 'densityVolume', compileVolumeGraph)
  return isRefusal(made) ? undefined : made
}

const newPrograms = (): Program[] => []

/** The program of a graph, its pipelines asked off the frame the first time: found again among the
 *  graph's by what else decides it, making nothing. */
export function programOf(
  held: State,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  compiled: CompiledGraph,
  beer: GPUTextureFormat,
  holdout: boolean,
  variant: DensityVolumeVariant = 'plain',
): Program {
  const programs = entryOf(held.scene.programs, compiled, newPrograms)
  for (let at = 0; at < programs.length; at++) {
    const made = programs[at]
    if (made.beerFormat === beer && made.holdout === holdout && made.variant === variant)
      return made
  }
  const sparse = sparseSlotsOf(compiled).length
  // A graph that reads more sparse volumes than the stage may sample textures for gets a program with no pipeline: nothing is drawn.
  const allowed = sparseAllowed(
    device.limits.maxSampledTexturesPerShaderStage,
    compiled.uses.textures,
  )
  if (sparse > allowed) {
    rt.diag.diagnosticFailure(
      'density-volume-program-failed',
      new Error(
        `a density volume graph reads ${sparse} sparse volumes, the device lets it read ${allowed}`,
      ),
    )
    const empty = device.createBindGroupLayout({ entries: [] })
    const refused: Program = { compiled, beerFormat: beer, holdout, variant, layout: empty }
    programs.push(refused)
    return refused
  }
  const layout = device.createBindGroupLayout({
    entries: liveShadingLayoutEntries(sparse, compiled.uses.textures, beer, holdout, variant),
  })
  const program: Program = { compiled, beerFormat: beer, holdout, variant, layout }
  programs.push(program)
  const module = device.createShaderModule({
    label: 'Trillion3D density volume',
    code: liveShadingProgram(compiled, beer, holdout, variant),
  })
  program.module = module
  askKernels(rt, device, held.scene, program, module)
  return program
}

/** The kernels of a program and their entry points: the program that builds the adaptive map has
 *  that one kernel to run; the others, all but that one. */
const kernelsOf = (variant: DensityVolumeVariant): readonly (readonly [PipelineSlot, string])[] =>
  variant === 'adaptiveVolumeShadow'
    ? [['adaptiveVolumeShadow', 'dvAdaptiveVolumeShadowMain']]
    : [
        ['cache', 'dvLightingCacheMain'],
        ['march', 'dvLiveShadingMain'],
        ['ao', 'dvAmbientOcclusionMain'],
        ['beer', 'dvBeerShadowMain'],
        ['existence', 'dvExistenceMain'],
        ['dilate', 'dvDilateMain'],
        ['bake', 'dvBakeMain'],
      ]

/** A volume pipeline `stage`, compiled off the frame by the engine's one way (`PreparedPipeline`'s
 *  `prepare`: the compile ledger, its refusals said, those that may pass tried again): handed to
 *  `into` as it lands, on a retry too, the image drawn again, a held one included; none once
 *  `scene`, the part holding it, was dropped (a stop, a device replaced), and a refusal heard then
 *  is tried no more. Only its first refusal is said (`density-volume-program-failed`). */
export function landedInto<P>(
  rt: WebgpuPagesRuntime,
  scene: Pick<SceneState, 'closed'> | undefined,
  stage: PreparedPipeline<P>,
  into: (pipeline: P) => void,
) {
  const attempt = (told: boolean): void =>
    void stage.prepare().then(
      () => {
        if (scene?.closed) return
        into(stage.get()!)
        rt.run.gate.resourcesChanged(CAUSE.volumePrograms)
      },
      (error: unknown) => {
        if (!told) rt.diag.diagnosticFailure('density-volume-program-failed', error)
        // Within the wait of a refusal that may pass, `prepare` holds the retry the stage
        // scheduled; none for a dropped scene.
        if (!stage.unavailable && !scene?.closed) attempt(true)
      },
    )
  attempt(false)
}

/** Asks the compute pipelines of `made`'s kernels, of `module`, off the frame, each written into
 *  its slot as it lands (`landedInto`). */
function askKernels(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  scene: SceneState,
  made: Program,
  module: GPUShaderModule,
) {
  const pipelineLayout = pipelineLayoutOf(device, [made.layout])
  for (const [slot, entryPoint] of kernelsOf(made.variant))
    landedInto(
      rt,
      scene,
      preparedComputeStage(
        device,
        pipelineLayout,
        module,
        entryPoint,
        undefined,
        `Trillion3D density volume ${slot}`,
      ),
      (pipeline) => (made[slot] = pipeline),
    )
}

/** The volumes laid over the image: their radiance added, the image times their transmittance. */
const OVER: GPUBlendState = {
  color: { srcFactor: 'one', dstFactor: 'src-alpha' },
  alpha: { srcFactor: 'zero', dstFactor: 'src-alpha' },
}

/** The composition's pipelines, each under the slot of `State.compose` it fills, the layout it binds and the fragment it runs: the iteration of the upsampling,
 *  written into an image of the volumes' format; the last, which blends over the lit image, with the translucency (the camera's beer map read) or without; and the
 *  holdout, which adds to the alpha alone. */
const composePipelines = (format: GPUTextureFormat) =>
  [
    {
      slot: 'upsample',
      label: 'upsample',
      layout: 'layout',
      fragment: 'dvComposeFragment',
      target: { format: DENSITY_VOLUME_FORMAT },
    },
    {
      slot: 'pipeline',
      label: 'compose',
      layout: 'layout',
      fragment: 'dvComposeFragment',
      target: { format, blend: OVER },
    },
    {
      slot: 'beer',
      label: 'compose with the translucency',
      layout: 'beerLayout',
      fragment: 'dvComposeBeerFragment',
      target: { format, blend: OVER },
    },
    {
      slot: 'holdout',
      label: 'holdout',
      layout: 'holdoutLayout',
      fragment: 'dvHoldoutFragment',
      target: {
        format,
        writeMask: GPUColorWrite.ALPHA,
        blend: {
          color: { srcFactor: 'zero', dstFactor: 'one' },
          alpha: { srcFactor: 'one', dstFactor: 'one' },
        },
      },
    },
  ] as const

/** The composition's pipelines over one module (`composePipelines`), asked off the frame, each
 *  written into its slot as it lands (`landedInto`). */
export function composeOf(
  held: State,
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  format: GPUTextureFormat,
) {
  if (held.scene.compose?.format === format) return held.scene.compose
  const layouts = {
    layout: device.createBindGroupLayout({ entries: compositeLayoutEntries() }),
    holdoutLayout: device.createBindGroupLayout({ entries: holdoutLayoutEntries() }),
    beerLayout: device.createBindGroupLayout({ entries: compositeBeerLayoutEntries() }),
  }
  const compose: NonNullable<SceneState['compose']> = { ...layouts, format }
  const { scene } = held
  scene.compose = compose
  const module = device.createShaderModule({
    label: 'Trillion3D density volume compose',
    code: compositeProgram(),
  })
  for (const { slot, label, layout, fragment, target } of composePipelines(format))
    landedInto(
      rt,
      scene,
      preparedFullscreen(
        device,
        `Trillion3D density volume ${label}`,
        module,
        layouts[layout],
        fragment,
        [target],
      ),
      (pipeline) => (compose[slot] = pipeline),
    )
  return compose
}

/** The upload of frame `index` of the sparse volume of `entry`, held under `owner`: made at the first ask, the one before it retired (commands of this image may still name it).
 *  Asked again for the frame it holds, it makes nothing. */
export function uploadOf(
  held: State,
  device: GPUDevice,
  sparse: SparseVolumes,
  owner: string,
  entry: SparseVolumeEntry,
  index: number,
) {
  const { uploads } = held.scene
  const found = uploads.get(owner)
  if (found?.entry === entry && found.index === index) return found
  if (found) retireUpload(device, found.gpu, false)
  const gpu = uploadSparseVolumeFrame(device, sparse.frame(entry, index), `${owner}:${index}`)
  const upload: Upload = { entry, index, gpu }
  uploads.set(owner, upload)
  return upload
}
/** The one-texel stand-ins bound where a pass does not use a resource: the sampler, the cache, the page table, the beer map and the velocity. */
export function ensureStandIns(held: State, device: GPUDevice, beerFormat: GPUTextureFormat) {
  held.scene.sampler ??= device.createSampler({ magFilter: 'linear', minFilter: 'linear' })
  held.scene.stand ??= device.createTexture({
    label: 'Trillion3D density volume stand-in',
    dimension: '3d',
    size: [1, 1, 1],
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  held.scene.standPages ??= device.createTexture({
    label: 'Trillion3D density volume stand-in pages',
    dimension: '3d',
    size: [1, 1, 1],
    format: 'r32uint',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  held.scene.standOut ??= device.createTexture({
    label: 'Trillion3D density volume stand-in out',
    dimension: '3d',
    size: [1, 1, 1],
    format: DENSITY_VOLUME_FORMAT,
    usage: GPUTextureUsage.STORAGE_BINDING,
  })
  held.scene.standBeer ??= device.createTexture({
    label: 'Trillion3D density volume stand-in beer map',
    size: [1, 1],
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  })
  if (!held.scene.standBeerOut.has(beerFormat))
    held.scene.standBeerOut.set(
      beerFormat,
      device.createTexture({
        label: 'Trillion3D density volume stand-in beer map out',
        size: [1, 1],
        format: beerFormat,
        usage: GPUTextureUsage.STORAGE_BINDING,
      }),
    )
  held.scene.standVelocity ??= device.createTexture({
    label: 'Trillion3D density volume stand-in velocity',
    size: [1, 1],
    format: VECTOR_FORMAT,
    usage: GPUTextureUsage.STORAGE_BINDING,
  })
}

/** The world's seconds the playing volumes advance at an image of `clocks`, the world's time its own
 *  (`GraphClocks.time`, never the real one): since the last image that placed one (`lastClock`, set
 *  to it where this one `places` one), none at the first, never back. A paused
 *  world's volume stands, a dilated one plays slower, and a sleep of the page leaps nothing. */
export function playbackSeconds(
  scene: { lastClock: number },
  clocks: { time: number },
  places: boolean,
) {
  const last = scene.lastClock
  if (places) scene.lastClock = clocks.time
  return Number.isNaN(last) ? 0 : Math.max(clocks.time - last, 0)
}

/** Where a volume is this image (`placementOf`): the volume and the frame of its sparse volume it shows (`entry`, `index`), its voxels' way to the
 *  world and back, its bounds in its own space (`centre`, `extent`) and in the world (`world`), whether it plays on (`moving`), and its level of
 *  detail in the image (`lod`, written by the frame once its downsampling is known, `beginFrame`). A record its view holds, rewritten at each image. */
export interface Placement {
  volume: ResolvedDensityVolume
  entry: SparseVolumeEntry
  index: number
  readonly toWorld: Float64Array
  readonly toLocal: Float64Array
  readonly centre: [number, number, number]
  readonly extent: [number, number, number]
  readonly world: HeldBounds
  moving: boolean
  readonly lod: { lod: number; bias: number }
}

/** A placement of nothing yet, to be written (`placementOf`). */
const newPlacement = (): Placement => ({
  volume: undefined as unknown as ResolvedDensityVolume,
  entry: undefined as unknown as SparseVolumeEntry,
  index: 0,
  toWorld: new Float64Array(16),
  toLocal: new Float64Array(16),
  centre: [0, 0, 0],
  extent: [0, 0, 0],
  world: newBounds(),
  moving: false,
  lod: { lod: 0, bias: 0 },
})

/** The volume's matrix and its frame's, as the product reads them, and the bounds of its voxels: written at each placement. */
const volumeMatrix = new Float64Array(16),
  frameMatrix = new Float64Array(16),
  voxelBounds: { min: [number, number, number]; max: [number, number, number] } = {
    min: [0, 0, 0],
    max: [0, 0, 0],
  }

/** Where a volume is this image, written into `into`, which its view holds (`Placement`): the frame it shows (a playing volume carries on from the one
 *  it showed), its voxels' way to the world and back, its bounds, and whether it plays on (`moving`, `playsOn`): playing at a pace, looping or short of
 *  its end. Makes nothing once its record stands, the volume never copied. */
export function placementOf(
  held: State,
  sparse: SparseVolumes,
  volume: ResolvedDensityVolume,
  dt: number,
  into: Placement = newPlacement(),
) {
  const entry = sparse.volumeOfNode(volume.source, volume.cache)!
  const frameCount = entry.frames.length
  const from = volume.playing ? (held.scene.frames.get(volume.id) ?? volume.frame) : volume.frame
  const shown = advanceDensityVolumeFrame(volume, frameCount, dt, from)
  held.scene.frames.set(volume.id, shown)
  const index = Math.min(Math.floor(shown), frameCount - 1)
  // The volume's voxels to the world: the frame's own transform, then the object's.
  volumeMatrix.set(volume.matrix)
  frameMatrix.set(entry.frames[index].matrix)
  multiplyMatrix4(into.toWorld, volumeMatrix, frameMatrix)
  invertMatrix4(into.toLocal, into.toWorld)
  const bounds = densityVolumeBounds(entry.resolution, volume.pivotAtCentroid, voxelBounds)
  for (let k = 0; k < 3; k++) {
    into.centre[k] = (bounds.min[k] + bounds.max[k]) / 2
    into.extent[k] = (bounds.max[k] - bounds.min[k]) / 2
  }
  worldBoundsOf(into.toWorld, into.centre, into.extent, into.world)
  into.volume = volume
  into.entry = entry
  into.index = index
  into.moving = playsOn(volume, frameCount, shown)
  return into
}

/** `volumes` placed for this image (`placementOf`) into the records `held.placed` holds, written by index and cut to their count only where it
 *  changed; the clocks they read written in `held` (`State.animated`): the world's time where one plays on, 0 for none — what the hold asks whether it
 *  moved since the view's last image (`densityVolumesPlaying`). */
export function placeVolumes(
  held: State,
  sparse: SparseVolumes,
  volumes: readonly ResolvedDensityVolume[],
  dt: number,
) {
  const { placed } = held
  let moving = false
  for (let k = 0; k < volumes.length; k++) {
    const item = placementOf(held, sparse, volumes[k], dt, placed[k] ?? newPlacement())
    placed[k] = item
    moving ||= item.moving
  }
  if (placed.length !== volumes.length) placed.length = volumes.length
  held.animated = moving ? WORLD_TIME : 0
  return placed
}

/** Whether a volume the view's last image placed plays on and the world's time moved since (`clockMoves`): its frame steps by the world's
 * time; a paused world's stands, and a view that draws no volume asks nothing. */
export const densityVolumesPlaying = (rt: WebgpuPagesRuntime) =>
  clockMoves(rt, states.get(viewKey(rt.gpu))?.animated ?? 0)
