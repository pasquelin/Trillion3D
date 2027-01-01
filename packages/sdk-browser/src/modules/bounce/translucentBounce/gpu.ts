import type { TranslucentBounceValues } from '../../../../../sdk-core/src/contracts/translucentBounceOptions.ts'
import { createWebgpuBindIdentity } from '../../../gpu/bind/bindIdentity.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { PoolMarker } from '../../../lighting/bounce/pool/marks.ts'
import type { CacheRead } from './cache.ts'
import { wordViews } from '../../../gpu/core/wordViews.ts'
import { TAU } from '../../../../../math/src/constants.ts'
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { FILTER_GI_BINDING } from './filterWgsl.ts'
import { INTEGRATE_GI_BINDING } from './integrateWgsl.ts'
import {
  TRANSLUCENT_BOUNCE_FRAME,
  type CellWindow,
  TRANSLUCENT_BOUNCE_GROUP,
  translucentBounceFootprintLevel,
  translucentBounceJitter,
  type TranslucentBounceGrid,
} from '../../../lighting/translucentBounce/layout.ts'
import type { TranslucentBounceKernels } from './kernels.ts'
import { markerOf } from './marker.ts'
import { giSampler, type GiResources } from '../../../lighting/translucentBounce/resources.ts'
import { traceGroupOf, type GiTraceInputs } from './traceGroup.ts'
import type { trianglesBinder, TrianglesStage } from './trianglesStage.ts'
import type { SceneRays } from '../../../lighting/surfaceAtlas/lighting/surfaceLighting.ts'
import { putVec4 } from '../../../gpu/core/fieldLayout.ts'

/** What a view keeps of the volume between two images: its resources at the size of the grid, the turn the two volumes take, whether the
 *  volume of the image before is a history to read and what it was made at, and what the surfaces read of this image's. */
export interface TranslucentBounceState {
  resources?: GiResources
  /** The volume this image writes; the other is the history. */
  turn: 0 | 1
  /** Whether the last image left a volume to blend with, at the grid and the slices' law of `law`. */
  known: boolean
  /** The numbers the last image's history and marks were made at (`frame.ts`, `lawOf`). */
  readonly law: Float64Array
  /** The unjittered view-projection, set at its eye, and the eye of the last image traced (`GiImage`). */
  readonly previous: Float32Array
  readonly previousEye: Float64Array
  /** The cells this image makes, and those of the history (`cellsRead`, `rest.ts`). */
  readonly window: CellWindow
  readonly past: CellWindow
  /** The images traced since the history began over, and the images a still view takes to make the volume whole. */
  frames: number
  horizon: number
  /** The camera cuts seen: the history is none past one. */
  revision?: number
  published: {
    /** The texture the surfaces read, the ambient light and the directional light stacked in its depth. */
    volume?: GPUTextureView
    /** The light before its history and its intensity, which the fog reads (`integrateWgsl.ts`), in the same grid. */
    fogView?: GPUTextureView
    readonly grid: Float32Array
    readonly z: Float32Array
  }
  groups?: { filter: GPUBindGroup[]; integrate: GPUBindGroup[]; filtered: boolean }
  readonly trace: ReturnType<typeof createWebgpuBindIdentity>
  traceGroup?: GPUBindGroup
  /** The binder of the groups of the cones' cast through the scene's triangles (`trianglesStage.ts`), made with the first. */
  triangles?: ReturnType<typeof trianglesBinder>
  readonly bytes: number
  /** Which pool the last image made the volume mark its cells' probes in: the world's (a shared cache), the volume's own, or none (it reads no
   *  probe cache). */
  marks: 'none' | 'shared' | 'own'
  /** The images since the volume was last wanted (`frame.ts`): the textures are given back past a few. */
  idle: number
  /** The images in a row of this view the volume rested in (`volumeRests`), its own cache kept and worked by no view since `since`
   *  images worked it (`TranslucencyCacheHold.worked`). */
  readonly rest: { images: number; since: number }
  /** What the trace reads of the image, filled in place. */
  readonly inputs: GiTraceInputs
  /** The mark of the cells' probes the pool runs, made with the state (`translucentBounceMarkers` hands it over while the volume marks). */
  readonly markers: readonly PoolMarker[]
}

/** A state with nothing made, its mark (`markerOf`) in a list made once. */
export function newGiState(rt: WebgpuPagesRuntime): TranslucentBounceState {
  const markers: PoolMarker[] = []
  const state: TranslucentBounceState = {
    markers,
    rest: { images: 0, since: 0 },
    turn: 0,
    known: false,
    law: new Float64Array(LAW_WORDS),
    previous: new Float32Array(16),
    previousEye: new Float64Array(3),
    window: new Uint32Array(4),
    past: new Uint32Array(4),
    frames: 0,
    horizon: 0,
    marks: 'none',
    idle: 0,
    inputs: {} as GiTraceInputs,
    published: { grid: new Float32Array(4), z: new Float32Array(4) },
    trace: createWebgpuBindIdentity(1),
    get bytes() {
      return this.resources?.bytes ?? 0
    },
  }
  markers.push(markerOf(rt, state))
  return state
}

/** What an image gives the volume beyond its settings: its size, the camera's near plane, the pre-exposure, the rank, whether the history
 *  holds, the camera's eye and its view-projection set at the eye (`viewProjectionRelative`), and the inverse of that, without the
 *  anti-aliasing jitter. */
export interface GiImage {
  width: number
  height: number
  near: number
  preExposure: number
  frame: number
  history: boolean
  eye: ArrayLike<number>
  viewProjection: ArrayLike<number>
  inverse: ArrayLike<number>
  /** The numbers of the scene trace the cones are cast through the scene's triangles with, none where they are marched through the distance field. */
  rays?: Pick<SceneRays, 'depthBias' | 'minHitDistance' | 'selfIntersections'>
}

/** The numbers the history and the marks of an image depend on (`lawOf`, `frame.ts`), in `TranslucentBounceState.law`: the grid's cells
 *  (3) and the shift of its cell's side, the slices' law (3), the near plane and the cones a cell side — the history's — and whether the cones are cast through the scene's triangles, then the
 *  marks' — the cascades the probe cache is read coarser by (none where it is not read, nor in the volume's own cache) and whether the
 *  point of a cell turns. */
export const LAW_WORDS = 12
/** The words of the law the history holds at: the volume's textures and the places of its cells. */
export const LAW_HISTORY_WORDS = 10

const FRAME_IMAGE = new ArrayBuffer(TRANSLUCENT_BOUNCE_FRAME.words * 4)
const FRAME_VIEWS = wordViews(FRAME_IMAGE)

/** How an image reads the probe cache: whether it does, the cascades it reads and marks coarser than the one that covers a cell (none in the
 *  volume's own cache), and the shape of the maps. */
export interface GiCacheRead {
  cached: boolean
  bias: number
  cache: CacheRead
}

type FrameViews = typeof FRAME_VIEWS
type FrameAt = typeof TRANSLUCENT_BOUNCE_FRAME.at

/** The grid, the view, the slices' law, the jitters and the trace's and depth's settings of the frame's uniform. */
function writeGiFrameTrace(
  { u, f }: FrameViews,
  at: FrameAt,
  grid: TranslucentBounceGrid,
  v: TranslucentBounceValues,
  image: GiImage,
) {
  u[at.grid] = grid.x
  u[at.grid + 1] = grid.y
  u[at.grid + 2] = grid.z
  u[at.grid + 3] = grid.shift
  putVec4(f, at.extent, image.width, image.height, 1 / image.width, 1 / image.height)
  putVec4(f, at.zParams, grid.logZScale, grid.logZOffset, grid.zScale, image.near)
  translucentBounceJitter(v, image.frame, f, at.jitter)
  putVec4(
    f,
    at.trace,
    v.translucentBounceTracingResolution,
    v.translucentBounceMaxRayIntensity,
    image.preExposure,
    1 / image.preExposure,
  )
  putVec4(
    f,
    at.depth,
    v.translucentBounceGridCenterOffsetFromDepthBuffer,
    v.translucentBounceOffsetThresholdToAcceptDepthBufferOffset,
    translucentBounceFootprintLevel(grid.shift),
    v.translucentBounceTraceFromVolume && !image.rays ? 1 : 0,
  )
  putVec4(
    f,
    at.rays,
    image.rays?.depthBias ?? 0,
    image.rays?.minHitDistance ?? 0,
    image.rays?.selfIntersections ?? 0,
    0,
  )
}

/** The history's, the filter's and the probe cache's settings of the frame's uniform. */
function writeGiFrameFilter(
  f: Float32Array,
  at: FrameAt,
  v: TranslucentBounceValues,
  image: GiImage,
  read: GiCacheRead,
) {
  putVec4(
    f,
    at.temporal,
    v.translucentBounceTemporalHistoryWeight,
    image.history ? 1 : 0,
    image.frame,
    read.bias,
  )
  const sigma = v.translucentBounceSpatialFilterStandardDeviation
  putVec4(
    f,
    at.spatial,
    v.translucentBounceSpatialFilterSampleCount,
    1 / (2 * sigma * sigma),
    1 / (sigma * Math.sqrt(TAU)),
    read.cached ? 1 : 0,
  )
  putVec4(
    f,
    at.cache,
    read.cache.radiusScale,
    read.cache.resolution,
    read.cache.mipmaps,
    read.cache.sky ? 1 : 0,
  )
}

/** Half a cell, less than the step of the texture units' weights. */
const HALF = 0.499

/** The frame's uniform written for an image: the grid, the view, the slices' law, the jitters, the settings of the trace, the filter and the
 *  history. Nothing is allocated by a call. */
export function writeGiFrame(
  device: GPUDevice,
  state: TranslucentBounceState,
  grid: TranslucentBounceGrid,
  v: TranslucentBounceValues,
  image: GiImage,
  read: GiCacheRead,
) {
  const { f } = FRAME_VIEWS
  const at = TRANSLUCENT_BOUNCE_FRAME.at
  writeGiFrameTrace(FRAME_VIEWS, at, grid, v, image)
  writeGiFrameFilter(f, at, v, image, read)
  f.set(state.previous, at.previous)
  const { window, past } = state
  FRAME_VIEWS.u.set(window, at.window)
  // Half a cell inside each edge the cells stop at within the image: a read past it mixes the cell beside, which was not made. A hair less, so that
  // the last cells find their own history in a still view.
  putVec4(
    f,
    at.past,
    past[0] ? (past[0] + HALF) / grid.x : 0,
    past[1] ? (past[1] + HALF) / grid.y : 0,
    past[2] < grid.x ? (past[2] - HALF) / grid.x : 1,
    past[3] < grid.y ? (past[3] - HALF) / grid.y : 1,
  )
  // The eye's travel since the image before, subtracted in double precision.
  putVec4(
    f,
    at.eyeMoved,
    image.eye[0] - state.previousEye[0],
    image.eye[1] - state.previousEye[1],
    image.eye[2] - state.previousEye[2],
    0,
  )
  f.set(image.inverse as ArrayLike<number>, at.inverse)
  device.queue.writeBuffer(state.resources!.frame, 0, FRAME_IMAGE)
}

/** The filter's three groups (the cones' two textures taking turns) and the integration's two (the volumes taking turns, reading the
 *  filter's last result), made once for the resources and the kernels. */
function fixedGroups(
  device: GPUDevice,
  r: GiResources,
  kernels: TranslucentBounceKernels,
  filtered: boolean,
) {
  const f = FILTER_GI_BINDING,
    n = INTEGRATE_GI_BINDING
  const filter = [0, 1, 2].map((pass) =>
    device.createBindGroup({
      layout: kernels.filter.layout,
      entries: [
        { binding: f.frame, resource: { buffer: r.frame } },
        { binding: f.input, resource: r.cones[pass % 2] },
        { binding: f.output, resource: r.cones[1 - (pass % 2)] },
      ],
    }),
  )
  const cones = r.cones[filtered ? 1 : 0]
  const integrate = [0, 1].map((turn) =>
    device.createBindGroup({
      layout: kernels.integrate.layout,
      entries: [
        { binding: n.frame, resource: { buffer: r.frame } },
        { binding: n.cones, resource: cones },
        { binding: n.history, resource: r.volumes[1 - turn] },
        { binding: n.sampler, resource: giSampler(device) },
        { binding: n.volume, resource: r.volumes[turn] },
        { binding: n.fog, resource: r.fogVolume },
      ],
    }),
  )
  return { filter, integrate, filtered }
}

/** The three axes of the filter, in order. */
const FILTER_AXES = ['filterX', 'filterY', 'filterZ'] as const

/** The passes of an image in `pass`, over the cells it makes (`TranslucentBounceState.window`): the trace of the cells' cones, through the scene's triangles where `triangles` (one dispatch: a cone that meets nothing reads the probe cache),
 *  else through the distance field, the filter's axes where it is on, the integration into the volume of this image's turn; `reflection` is group 1 of the trace and the integration. */
export function encodeGiPasses(
  device: GPUDevice,
  pass: GPUComputePassEncoder,
  state: TranslucentBounceState,
  kernels: TranslucentBounceKernels,
  grid: TranslucentBounceGrid,
  v: TranslucentBounceValues,
  trace: GiTraceInputs,
  reflection: GPUBindGroup,
  triangles?: TrianglesStage,
) {
  const tracing = v.translucentBounceTracingResolution
  const filtered = v.translucentBounceSpatialFilter
  const { window } = state,
    across = window[2] - window[0],
    down = window[3] - window[1]
  const cellsX = ceilDiv(across, TRANSLUCENT_BOUNCE_GROUP)
  const cellsY = ceilDiv(down, TRANSLUCENT_BOUNCE_GROUP)
  const coneX = ceilDiv(across * tracing, TRANSLUCENT_BOUNCE_GROUP)
  const coneY = ceilDiv(down * tracing, TRANSLUCENT_BOUNCE_GROUP)
  pass.setBindGroup(1, reflection)
  if (triangles) {
    pass.setPipeline(triangles.pipeline)
    pass.setBindGroup(0, triangles.groups[0])
    pass.setBindGroup(2, triangles.groups[1])
  } else {
    pass.setPipeline(kernels.trace.pipelines.traceCones)
    pass.setBindGroup(0, traceGroupOf(device, state, kernels, trace))
  }
  pass.dispatchWorkgroups(coneX, coneY, grid.z)
  if (state.groups?.filtered !== filtered)
    state.groups = fixedGroups(device, state.resources!, kernels, filtered)
  const groups = state.groups!
  if (filtered) {
    for (let k = 0; k < FILTER_AXES.length; k++) {
      pass.setPipeline(kernels.filter.pipelines[FILTER_AXES[k]])
      pass.setBindGroup(0, groups.filter[k])
      pass.dispatchWorkgroups(coneX, coneY, grid.z)
    }
  }
  pass.setPipeline(kernels.integrate.pipelines.integrateCells)
  pass.setBindGroup(0, groups.integrate[state.turn])
  pass.dispatchWorkgroups(cellsX, cellsY, grid.z)
}
