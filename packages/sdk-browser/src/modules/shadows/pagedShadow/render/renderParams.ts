/**
 * THE SHADOW RASTER'S PARAMETERS (`renderPass.ts`): what the casters take of the main view, the map
 * views, and each view pass's slot (`PagedShadowRenderParams`), sent where they changed alone; the table of
 * the frame's lights; the candidates' bind group layouts.
 */
import { packDoubles, writeSplitDouble } from '../../../../../../math/src/float/splitDouble.ts'
import { grownLength } from '../../../../../../math/src/sequence/resized.ts'
import {
  COMPUTE,
  computeBufferEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../../../gpu/core/computeBindings.ts'
import { writeChanged, writeChangedSlots } from '../../../../gpu/core/writeChanged.ts'
import type { UniformSlots } from '../../../../session/memory/pools.ts'
import { DEFAULT_LIGHT_GROUPS_MASK } from '../../../../../../sdk-core/src/contracts/lightGroupsAbi.ts'
import type { PagedShadowBoundLight } from '../../../../lighting/shadows/pagedShadow/mapViews.ts'
import { PAGED_SHADOW_RENDER_PARAMS } from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import type { PagedShadowRenderScene } from './renderPass.ts'
import type { PagedShadowViewPass } from '../../../../lighting/shadows/pagedShadow/render/renderViewPasses.ts'
import { PAGED_SHADOW_RENDER_COPIES_BINDING } from './renderCandidatesWgsl.ts'

/** What the casters take of the main view: its eye and its rotation, for a sun's far-shadow test,
 *  the draw distances and the size of an object on it; and the error in a map's pixels a cluster
 *  drawn in it may show (`threshold`). */
export interface PagedShadowRenderCamera {
  /** World eye position (double precision; split high/low on upload). */
  eye: ArrayLike<number>
  /** World-to-view matrix, column-major, engine convention (−Z forward): its third row is read. */
  view: ArrayLike<number>
  /** The cut's pixel error threshold scaled by the shadows' level-of-detail bias
   *  (`shadowGeometryLodBias`): each map view selects its clusters against it (`pagedShadowRenderLodAt`). */
  threshold: number
}

/** Bytes of the parameters a kernel binds from its view pass's slot (`PagedShadowRenderParams`). */
export const PAGED_SHADOW_RENDER_PARAMS_BYTES = PAGED_SHADOW_RENDER_PARAMS.words * 4

/** The dynamic offset of the parameters' first slot, held: a kernel that binds it every frame takes
 *  no new array. */
export const PAGED_SHADOW_RENDER_FIRST_SLOT: readonly number[] = [0]

/** The parameters' binding: the view pass's slot, by dynamic offset. */
export const pagedShadowRenderParamsEntry = (binding: number) =>
  computeUniformEntry(binding, {
    hasDynamicOffset: true,
    minBindingSize: PAGED_SHADOW_RENDER_PARAMS_BYTES,
  })

/** Group 0 of a candidates kernel (`pagedShadowRenderCandidatesWgsl`): the parameters, the three tables it
 *  reads — the clusters' records, the placements' words and boxes —, the list of casters, the
 *  candidates and the counters it writes, and the clusters' edges; with `copies`, the placements'
 *  records of a session that draws copies (`PAGED_SHADOW_RENDER_COPIES_BINDING`). */
export const pagedShadowCandidatesEntries = (copies = false) => [
  pagedShadowRenderParamsEntry(0),
  ...[1, 2, 3].map((b) => computeBufferEntry(b, 'read-only-storage', COMPUTE)),
  ...[4, 5, 6].map((b) => computeBufferEntry(b, 'storage', COMPUTE)),
  computeBufferEntry(7, 'read-only-storage', COMPUTE),
  ...(copies
    ? [computeBufferEntry(PAGED_SHADOW_RENDER_COPIES_BINDING, 'read-only-storage', COMPUTE)]
    : []),
]

/** Group 0 of the casters' closing kernels (`pagedShadowRenderCastersDoneWgsl`): the parameters, the list of
 *  casters, the counters and the stats. */
export const pagedShadowCastersDoneEntries = () => [
  pagedShadowRenderParamsEntry(0),
  ...[1, 2, 3].map((b) => computeBufferEntry(b, 'storage', COMPUTE)),
]

/** Group 1 of a candidates kernel (`PAGED_SHADOW_RENDER_WORLD_WGSL`): the camera cut's cold words, its frame
 *  words, its clusters' hot records and its placements' worlds, record tables read as the cut reads
 *  them (`../../../../geometry/dag/shader/bindings.ts`), the words its `work` holds the main
 *  view's filter in, the previous poses, and the shadow views' descent's flags, which hold the pages
 *  it listed (`../traversal/`). */
export const pagedShadowCandidatesWorldEntries = () => [
  computeTextureEntry(0, 'uint', '2d-array'),
  computeTextureEntry(1, 'uint', '2d-array'),
  computeBufferEntry(2, 'read-only-storage', COMPUTE),
  computeTextureEntry(3, 'uint', '2d-array'),
  computeTextureEntry(4, 'uint', '2d-array'),
  computeTextureEntry(5, 'uint', '2d-array'),
  computeTextureEntry(6, 'uint', '2d-array'),
]

/** What a frame's raster is laid out for: `casterCap` candidates, `lights` lights of the frame
 *  (`pagedShadowWriteLights`), `recordCapacity` records a view pass holds, and its view passes, the first
 *  `passCount` of `passes` (`renderViewPasses.ts`: the maps each lists, at most those the GPU then
 *  lists as having pages to draw; a list never shortened). */
export interface PagedShadowRenderLayout {
  casterCap: number
  /** The word of the shadow views' descent's flags its listed pages start at (`../traversal/`). */
  listedBase: number
  /** The views the shadow views' descent lists at most, a map and a mip of it (`../traversal/`). */
  viewCap: number
  lights: number
  recordCapacity: number
  passes: readonly Pick<PagedShadowViewPass, 'first' | 'maps'>[]
  passCount: number
}

/** What the parameters take of a raster's scene: its camera, its cut's world switch, the draw
 *  distances its casters take and the size
 *  under which an uncached map leaves a caster out. */
type PagedShadowParamsScene = Pick<
  PagedShadowRenderScene,
  | 'camera'
  | 'world'
  | 'drawDistance'
  | 'tessellation'
  | 'pageCount'
  | 'hardwareEdge'
  | 'pageCompute'
>

/** An image of parameter slots, its words seen as floats and as integers. */
interface PagedShadowRenderParamsImage {
  f: Float32Array<ArrayBuffer>
  u: Uint32Array<ArrayBuffer>
}
const eye = new Float32Array(8)

/** The parameter slots of `frame`'s view passes (`PagedShadowRenderParams`), `slots` apart: the frame's
 *  values in every slot — the scene's camera and where its cut's world links start —, and
 *  the maps of the slot's view pass — into `image` (its words past the struct's left as they are:
 *  zero, as nothing else writes them). */
function pagedShadowRenderParams(
  {
    camera,
    world,
    drawDistance,
    tessellation,
    pageCount,
    hardwareEdge,
    pageCompute,
  }: PagedShadowParamsScene,
  frame: PagedShadowRenderLayout,
  image: PagedShadowRenderParamsImage,
  slots: UniformSlots,
) {
  const slotWords = slots.strideWords
  const { f, u } = image
  const { at } = PAGED_SHADOW_RENDER_PARAMS
  for (let a = 0; a < 3; a++) writeSplitDouble(eye, a, 4 + a, camera.eye[a])
  for (let p = 0; p < frame.passCount; p++) {
    const pass = frame.passes[p]!
    const o = p * slotWords
    for (let a = 0; a < 3; a++) {
      f[o + at.eyeHigh + a] = eye[a]
      f[o + at.eyeLow + a] = eye[4 + a]
    }
    f[o + at.threshold] = camera.threshold
    u[o + at.casterCap] = frame.casterCap
    u[o + at.listedBase] = frame.listedBase
    u[o + at.viewCap] = frame.viewCap
    u[o + at.pageCount] = pageCount
    packDoubles(u, o + at.eye0, camera.eye, 0, 3)
    u[o + at.viewCount] = pass.maps
    u[o + at.viewFirst] = pass.first
    u[o + at.lightCount] = frame.lights
    u[o + at.recordCapacity] = frame.recordCapacity
    u[o + at.worldLinks] = world.links ?? 0
    u[o + at.filterBase] = world.filter?.base ?? 0
    u[o + at.drawDistances] = drawDistance ? (drawDistance.instances ? 3 : 1) : 0
    f[o + at.viewDistanceScale] = drawDistance?.scale ?? 1
    u[o + at.tessellated] = tessellation?.kinds ?? 0
    // No software half without its page rows: every cluster the hardware raster's.
    f[o + at.hardwareEdge] = pageCompute ? (hardwareEdge ?? 0) : 0
  }
}

// The frame's scratch of the raster's parameters, rewritten each frame (what reaches a buffer is
// what `writeChanged` holds for it, per buffer).
const paramsImage: PagedShadowRenderParamsImage = {
  f: new Float32Array(0),
  u: new Uint32Array(0),
}

/** The parameter slots of `frame` over `scene`, laid in `slots`, up to their buffer: each slot's
 *  words where they changed alone (`writeChangedSlots`). The views are the GPU's
 *  (`renderViewsWgsl.ts`). */
export function pagedShadowWriteRenderParams(
  device: GPUDevice,
  scene: PagedShadowParamsScene,
  frame: PagedShadowRenderLayout,
  paramsBuffer: GPUBuffer,
  slots: UniformSlots,
) {
  const total = frame.passCount
  const words = total * slots.strideWords
  if (paramsImage.u.length < words) {
    const raw = new ArrayBuffer(grownLength(paramsImage.u.length, words) * 4)
    paramsImage.f = new Float32Array(raw)
    paramsImage.u = new Uint32Array(raw)
  }
  pagedShadowRenderParams(scene, frame, paramsImage, slots)
  writeChangedSlots(device, paramsBuffer, paramsImage.u, slots, 0, total)
}

/** The table of the frame's lights, rewritten by each frame. */
let lightImage = new Uint32Array(0)

/**
 * The frame's first `count` `lights` (every one by default) laid in `buffer` for the views' kernel
 * (`renderViewsWgsl.ts`): a `vec4u` a light — its first map's id, its map count, its light
 * groups as a mask (the default's for a light that names none), a pad word —, only the words that
 * changed going up (`writeChanged`): a still frame sends none.
 */
export function pagedShadowWriteLights(
  device: GPUDevice,
  buffer: GPUBuffer,
  lights: readonly Pick<PagedShadowBoundLight, 'firstId' | 'count' | 'channels'>[],
  count = lights.length,
) {
  const words = count * 4
  if (lightImage.length < words)
    lightImage = new Uint32Array(new ArrayBuffer(grownLength(lightImage.length, words) * 4))
  for (let k = 0; k < count; k++) {
    const { firstId, count: maps, channels } = lights[k]!
    lightImage[4 * k] = firstId
    lightImage[4 * k + 1] = maps
    lightImage[4 * k + 2] = channels ?? DEFAULT_LIGHT_GROUPS_MASK
  }
  writeChanged(device, buffer, lightImage, 0, words)
}
