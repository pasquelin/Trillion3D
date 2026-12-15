import { clamp } from '../../../../../../math/src/scalar/reals.ts'
import { multiplyMatrix4 } from '../../../../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../../../../math/src/matrix/matrix4Inverse.ts'
import { contextReader } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import { WIND_RULES } from '../../../../../../sdk-core/src/contracts/windOptions.ts'
import { FOLIAGE_RULES } from '../../../../../../sdk-core/src/contracts/foliageOptions.ts'
import { readHizSetting } from '../../../../../../sdk-core/src/contracts/hizOptions.ts'
import type { FamilyValues } from '../../../../../../sdk-core/src/runtime/settingFamilies.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import { cameraForward } from '../../../../camera/forward.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { viewState } from '../../../../frame/backend/state/viewState.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { LazyComputePass } from '../../../../gpu/core/lazyComputePass.ts'
import { createCachedGroup } from '../../../../gpu/bind/cachedGroup.ts'
import { uniformBlock, uniformBuffer } from '../../../../gpu/core/uniformBlock.ts'
import { layerView } from '../../../../gpu/core/textureViews.ts'
import type { SurfaceBuffer } from '../../../../materials/surface/surfaceBuffer.ts'
import {
  SURFACE_COLOUR_LAYERS,
  SURFACE_WORDS,
} from '../../../../materials/surface/surfaceOutputs.ts'
import { taaRenderProjection } from '../../../../post/taa/frame.ts'
import { WorldWind } from '../../../../scene/wind/gusts.ts'
import { WIND } from '../../../../scene/wind/windWgsl.ts'
import { families } from '../../../../session/host/families.ts'
import { drawsLit } from '../../../../visibility/shader/shadeMode.ts'
import type { TerrainSamples } from '../../samples.ts'
import type { GrassBladesEntry, GrassBladesStore, GrassPusherReads } from '../bladesStore.ts'
import { drawnGrassBlades } from '../wanted.ts'
import { bladeSeedValuesOf, ensureBladeLists } from './bladeLists.ts'
import {
  ensureGroundClipmap,
  followEye,
  followWrites,
  releaseGroundClipmap,
  type GroundClipmap,
} from './groundClipmap.ts'
import { createPusherList, gatherPushers, type PusherSources } from './pusherList.ts'
import { encodePushField } from './pushPass.ts'
import { ensurePushField, stepPushField } from './pushers.ts'
import type { MeadowPushers } from './pushersApi.ts'
import { bladeSeedOf, bladeSeedValues } from './seed.ts'
import { encodeBladeSeed } from './seedPass.ts'
import { BLADE_MIN_PIXELS } from './seedWgsl.ts'
import {
  bladeSpace,
  createBladeSpace,
  localBlades,
  writeBladeDraw,
  type BladeSpace,
} from './blade.ts'
import {
  bladeDrawPass,
  bladeDrawPipelines,
  bladeDrawPrograms,
  encodeBladeDraws,
  GRASS_BLADES_SEAL_PASS,
  type BladeDraw,
  type BladeDrawTargets,
} from './bladePass.ts'
import { BLADE_DRAW } from './bladeWgsl.ts'
import type { CheckedBlades } from '../grassOptions.ts'

/**
 * THE BLADES OF AN IMAGE, at the `writtenSurfaces` point (`bladesCode.ts`): for the view drawn,
 * the world's wind advanced by the world's clock and written, the push field stepped by the
 * frame's pushers and drawn, each variety sown over this image's depth pyramid and base colour
 * (`encodeBladeSeed`), then every variety's three ranges drawn into the surfaces, nearest first,
 * and the depth pyramid built again over their depth, which they wrote into its level 0: every
 * pass after reads the blades as the surface they are. Nothing is drawn of a variety whose
 * seeding did not run this image, nor while a program compiles.
 */

const readWind = contextReader(WIND_RULES)
const readFoliage = contextReader(FOLIAGE_RULES)

/** A world's wind (`WorldWind`), one for its blades: advanced once an image of the world
 *  (`timing.mainImage`, stamped before any of its views is drawn) whichever views draw it, its
 *  words sent to each device that reads them when they moved. */
interface BladesWind {
  readonly wind: WorldWind
  readonly words: Float32Array<ArrayBuffer>
  /** The world's time it was advanced to, the image of the world it was advanced at, and the
   *  world's seconds that image moved on by: every view of the image reads the same. */
  time: number
  image: number
  seconds: number
  /** The world's time moved at its last advance: the next still image advances it by none, so its
   *  image before stands as its image now. */
  moved: boolean
  /** The wind blew at its last advance: still air moves no blade. */
  blows: boolean
  /** Its advances, and each device's buffer with the advance it holds. */
  stamp: number
  readonly buffers: WeakMap<GPUDevice, { buffer: GPUBuffer; stamp: number }>
}

const winds = new WeakMap<GrassBladesStore, BladesWind>()

/** The wind's settings, read again at each image into this record. */
const windValues = {
  windDirection: 0,
  windSpeed: 0,
  windGustStrength: 0,
  windGustFrequency: 0,
  windScale: 1,
} as FamilyValues<'wind'>

/**
 * The world's wind of `store` at this image of the world, its buffer on `device`: advanced once an
 * image of the world (`timing.mainImage`) by the world's seconds since the one before
 * (`worldClock`), none while paused — so a still image's image before stands as this one and
 * nothing moves —, every view drawn in the image reading the same; written where it moved.
 * Allocates nothing after its first image on a device.
 */
export function bladesWind(rt: WebgpuPagesRuntime, device: GPUDevice, store: GrassBladesStore) {
  let held = winds.get(store)
  const now = rt.context.worldClock?.[0] ?? 0
  if (!held)
    winds.set(
      store,
      (held = {
        wind: new WorldWind(),
        words: new Float32Array(WIND.words),
        time: now,
        image: -1,
        seconds: 0,
        moved: true,
        blows: false,
        stamp: 0,
        buffers: new WeakMap(),
      }),
    )
  const image = rt.timing.mainImage
  if (held.image !== image) {
    const seconds = (held.seconds = Math.max(0, now - held.time))
    windValues.windDirection = readWind(rt, 'windDirection')
    windValues.windSpeed = readWind(rt, 'windSpeed')
    windValues.windGustStrength = readWind(rt, 'windGustStrength')
    windValues.windGustFrequency = readWind(rt, 'windGustFrequency')
    windValues.windScale = readWind(rt, 'windScale')
    held.wind.advance(windValues, seconds)
    held.wind.write(held.words)
    held.moved = seconds > 0
    held.blows = windValues.windSpeed > 0
    held.time = now
    held.image = image
    held.stamp++
  }
  let buffer = held.buffers.get(device)
  if (!buffer)
    held.buffers.set(
      device,
      (buffer = {
        buffer: uniformBuffer(device, 'Trillion3D grass wind', 4 * WIND.words),
        stamp: -1,
      }),
    )
  if (buffer.stamp !== held.stamp) {
    device.queue.writeBuffer(buffer.buffer, 0, held.words)
    buffer.stamp = held.stamp
  }
  return held
}

/** The buffer of the world's wind `wind` on `device`. */
export const bladesWindBuffer = (wind: BladesWind, device: GPUDevice) =>
  wind.buffers.get(device)!.buffer

/** Whether the world's wind of `store` moves the blades: it blows and the world's clock runs. */
export function bladesWindMoving(store: GrassBladesStore) {
  const held = winds.get(store)
  return !!held && held.moved && held.blows
}

/** A variety's state in a view: its drawing (`BladeDraw`), its terrain's frame, and the variety
 *  in the terrain's local metres the seeding reads (`localBlades`), made again where its variety
 *  or the terrain's stretch changed. */
interface VarietyView extends BladeDraw {
  readonly space: BladeSpace
  local: CheckedBlades | undefined
  localOf: CheckedBlades | undefined
  readonly stretch: Float64Array
}

/** A view's blades: its varieties', its pushers', its raster's pass and what it drew. */
interface BladesView {
  readonly device: GPUDevice
  readonly varieties: Map<GrassBladesEntry, VarietyView>
  /** The terrains whose clipmaps the view holds. */
  readonly terrains: Set<TerrainSamples>
  /** The world's blades' revision the view last read. */
  revision: number
  readonly pushers: { list: ReturnType<typeof createPusherList>; sources: PusherSources }
  readonly reads: GrassPusherReads
  readonly pass: ReturnType<typeof bladeDrawPass>
  readonly drawn: VarietyView[]
  readonly pipelines: GPURenderPipeline[]
  /** The push field moves: drawn, or relaxing. */
  pushing: boolean
}

const views = viewState<BladesView>(
  (view) => {
    for (const variety of view.varieties.values()) retire(view.device, variety.uniform.buffer)
    view.varieties.clear()
  },
  (view) => view.varieties.size * 4 * BLADE_DRAW.words,
)

function createView(device: GPUDevice): BladesView {
  const pages: MeadowPushers[] = []
  return {
    device,
    varieties: new Map(),
    terrains: new Set(),
    revision: -1,
    pushers: {
      list: createPusherList(),
      sources: { pages, bodiesNear: null, character: null, groundAt: null, reachUp: 0 },
    },
    reads: { bodiesNear: null, character: null },
    pass: bladeDrawPass(),
    drawn: [],
    pipelines: [],
    pushing: false,
  }
}

/** `view` follows the world's blades `store` where they changed: its pushers' pages and the
 *  tallest blade, the varieties let go forgotten — their uniforms retired —, the clipmaps of the
 *  terrains no variety grows on let go. */
function followStore(gpu: { viewKey?: object }, view: BladesView, store: GrassBladesStore) {
  if (view.revision === store.revision) return
  view.revision = store.revision
  const sources = view.pushers.sources as { -readonly [K in keyof PusherSources]: PusherSources[K] }
  const pages = sources.pages as MeadowPushers[]
  pages.length = 0
  let reach = 0
  for (const entry of store.entries) {
    if (!pages.includes(entry.pushers)) pages.push(entry.pushers)
    reach = Math.max(reach, entry.variety.blades.height[1])
  }
  sources.reachUp = reach
  for (const [entry, variety] of view.varieties)
    if (!store.entries.includes(entry)) {
      retire(view.device, variety.uniform.buffer)
      view.varieties.delete(entry)
    }
  for (const data of view.terrains)
    if (!store.entries.some((entry) => entry.samples === data)) {
      releaseGroundClipmap(data, gpu)
      view.terrains.delete(data)
    }
}

/** `entry`'s state in `view`, made at its first image. */
function varietyView(view: BladesView, entry: GrassBladesEntry) {
  let variety = view.varieties.get(entry)
  if (!variety)
    view.varieties.set(
      entry,
      (variety = {
        uniform: uniformBlock(view.device, 'Trillion3D grass blades draw', 4 * BLADE_DRAW.words),
        group: createCachedGroup(),
        lists: undefined,
        ground: undefined,
        space: createBladeSpace(),
        local: undefined,
        localOf: undefined,
        stretch: new Float64Array(3),
      }),
    )
  return variety
}

/** The variety `variety` sows, in its terrain's local metres (`localBlades`), made again where
 *  the variety or the terrain's stretch changed. */
function localOf(variety: VarietyView, blades: CheckedBlades) {
  const s = variety.space.scale,
    t = variety.stretch
  if (variety.localOf !== blades || t[0] !== s[0] || t[1] !== s[1] || t[2] !== s[2]) {
    variety.local = localBlades(blades, variety.space)
    variety.localOf = blades
    t.set(s)
  }
  return variety.local!
}

/** A terrain's lowest and highest local heights, kept by its samples and made again by the
 *  components its writes reached alone (`TerrainSamples.revisions`). */
interface HeightRange {
  revision: number
  readonly seen: Uint32Array
  readonly low: Float32Array
  readonly high: Float32Array
  readonly range: [number, number]
}
const ranges = new WeakMap<TerrainSamples, HeightRange>()

/** `data`'s lowest and highest heights: O(1) while unwritten, the written components' samples
 *  read again else. */
export function groundRange(data: TerrainSamples) {
  const { grid, heights } = data,
    count = grid.componentsX * grid.componentsZ
  let held = ranges.get(data)
  if (!held)
    ranges.set(
      data,
      (held = {
        revision: -1,
        seen: new Uint32Array(count).fill(0xffffffff),
        low: new Float32Array(count),
        high: new Float32Array(count),
        range: [0, 0],
      }),
    )
  if (held.revision === data.revision) return held.range
  held.revision = data.revision
  for (let k = 0; k < count; k++) {
    if (held.seen[k] === data.revisions[k]) continue
    held.seen[k] = data.revisions[k]!
    const cx = k % grid.componentsX,
      cz = (k - cx) / grid.componentsX
    let low = Infinity,
      high = -Infinity
    for (let j = cz * grid.grain; j <= (cz + 1) * grid.grain; j++)
      for (let i = cx * grid.grain; i <= (cx + 1) * grid.grain; i++) {
        const h = heights[j * grid.samplesX + i]!
        low = Math.min(low, h)
        high = Math.max(high, h)
      }
    held.low[k] = low
    held.high[k] = high
  }
  let low = Infinity,
    high = -Infinity
  for (let k = 0; k < count; k++) {
    low = Math.min(low, held.low[k]!)
    high = Math.max(high, held.high[k]!)
  }
  held.range[0] = low
  held.range[1] = high
  return held.range
}

/** The height of `data` at local `(x, z)`, bilinear between its four samples about it, the
 *  nearest edge's past its edge. */
export function groundHeightAt(data: TerrainSamples, x: number, z: number) {
  const { grid, heights } = data,
    q = grid.quad,
    fx = clamp(x / q, 0, grid.samplesX - 1),
    fz = clamp(z / q, 0, grid.samplesZ - 1),
    i = Math.min(Math.floor(fx), grid.samplesX - 2),
    j = Math.min(Math.floor(fz), grid.samplesZ - 2),
    u = fx - i,
    v = fz - j,
    at = j * grid.samplesX + i
  const a = heights[at]!,
    b = heights[at + 1]!,
    c = heights[at + grid.samplesX]!,
    d = heights[at + grid.samplesX + 1]!
  return (a + (b - a) * u) * (1 - v) + (c + (d - c) * u) * v
}

/** Scratch of an image: the jittered projection, the eye-relative world to clip, the terrain's
 *  matrix and its inverse, its frame's matrix, its local to clip, and the eye. */
const projection = new Float64Array(16),
  worldToClip = new Float64Array(16),
  inverse = new Float64Array(16),
  frameMatrix = new Float64Array(16),
  localToClip = new Float64Array(16),
  forward = new Float64Array(3),
  eyeLocal = new Float64Array(3),
  seedForward: [number, number, number] = [0, 0, 0],
  seedEye: [number, number, number] = [0, 0, 0]
frameMatrix[15] = 1

/** What the raster's uniform is written from at an image (`BladeDrawFrame`), written in place. */
const drawFrame = {
  worldToClip,
  space: createBladeSpace() as BladeSpace,
  eyeLocal,
  eyeWorld: new Float64Array(3),
  forward,
  focal: 1,
  near: 0.1,
  ranges: [0, 0, 0, 0] as ArrayLike<number>,
  minPixels: BLADE_MIN_PIXELS,
}

/** The surfaces' views the raster draws into, by the surfaces they were made from. */
const surfaceViews = new WeakMap<
  SurfaceBuffer,
  { base: GPUTextureView; normal: GPUTextureView; flags: GPUTextureView; thin: GPUTextureView }
>()

function surfaceViewsOf(surfaces: SurfaceBuffer) {
  let held = surfaceViews.get(surfaces)
  if (!held)
    surfaceViews.set(
      surfaces,
      (held = {
        base: layerView(surfaces.colours, SURFACE_COLOUR_LAYERS.base),
        normal: layerView(surfaces.colours, SURFACE_COLOUR_LAYERS.normal),
        flags: layerView(surfaces.words, SURFACE_WORDS.flags),
        // The thin transmission's layer: the second byte of the layers word.
        thin: layerView(surfaces.colours, (surfaces.layers >> 8) & 255),
      }),
    )
  return held
}

const targets: GPUTextureView[] = []
const sealPass = new LazyComputePass(GRASS_BLADES_SEAL_PASS)

/** The world's terrain under world `(x, z)`, among the varieties' of `store`, its ground's height
 *  there in the world (`PusherSources.groundAt`); `Infinity` below — off every terrain no blade
 *  stands, so no pusher meets one. */
function groundAtOf(store: GrassBladesStore) {
  return (x: number, z: number) => {
    for (const entry of store.entries) {
      const m = entry.land.matrixWorld.elements
      invertMatrix4(inverse, m)
      const lx = inverse[0]! * x + inverse[8]! * z + inverse[12]!,
        lz = inverse[2]! * x + inverse[10]! * z + inverse[14]!
      const { grid } = entry.samples
      if (lx < 0 || lz < 0 || lx > (grid.samplesX - 1) * grid.quad) continue
      if (lz > (grid.samplesZ - 1) * grid.quad) continue
      const h = groundHeightAt(entry.samples, lx, lz)
      return m[1]! * lx + m[5]! * h + m[9]! * lz + m[13]!
    }
    return Infinity
  }
}
const groundReaders = new WeakMap<GrassBladesStore, (x: number, z: number) => number>()

/**
 * The blades of the view `cam` draws, at the `writtenSurfaces` point (above). The draws it
 * encoded: none where no blade is drawn — no world's blades, a view the resolve paints, the
 * surfaces not made for them yet (`wantsSubsurface`), a program still compiling.
 */
export function encodeBlades(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const store = drawnGrassBlades(rt)
  const { gpu, vis } = rt,
    surfaces = gpu.surfaces,
    hiz = vis.gpuHiz,
    depth = hiz?.depth()
  if (!store || !drawsLit(rt.run.diagnostic) || !surfaces?.hasSubsurface) return 0
  if (!gpu.depthView || !hiz || !depth) return 0
  // Every target of a render pass is one size: the pyramid's level 0 is the surfaces'.
  if (hiz.level0.width !== surfaces.width || hiz.level0.height !== surfaces.height) return 0
  let view = views.get(gpu)
  if (view && view.device !== device) {
    views.release(gpu)
    view = undefined
  }
  if (!view) views.set(gpu, (view = createView(device)))
  followStore(gpu, view, store)
  // The image of the world and its seconds, the same for every view drawn in it.
  const world = bladesWind(rt, device, store),
    seconds = world.seconds,
    wind = bladesWindBuffer(world, device)
  // The push field about the eye, stepped by the frame's pushers before the blades read it.
  const programs = bladeDrawPrograms(device)
  const pushPipeline = programs.push.get()
  const field = ensurePushField(device, gpu)
  const sources = view.pushers.sources as { -readonly [K in keyof PusherSources]: PusherSources[K] }
  store.pushers?.(view.reads)
  sources.bodiesNear = view.reads.bodiesNear
  sources.character = view.reads.character
  let groundAt = groundReaders.get(store)
  if (!groundAt) groundReaders.set(store, (groundAt = groundAtOf(store)))
  sources.groundAt = groundAt
  const eye = cam.eye
  const count = gatherPushers(view.pushers.list, eye[0]!, eye[2]!, world.image, seconds, sources)
  const list = view.pushers.list.floats
  view.pushing = stepPushField(field, eye[0]!, eye[2]!, seconds, list, count, !!pushPipeline)
  encodePushField(field, encoder, pushPipeline)
  // The view's projection with its jitter, the eye at the origin: the opaque raster's own.
  taaRenderProjection(rt, cam, projection)
  multiplyMatrix4(worldToClip, projection, cam.viewRelative)
  cameraForward(forward, cam.world)
  const [width, height] = gpu.targetSize
  drawFrame.focal = (projection[5]! * height) / 2
  drawFrame.near = cam.near
  drawFrame.eyeWorld.set(eye)
  const density = readFoliage(rt, 'grassDensityScale')
  const albedo = surfaceViewsOf(surfaces).base
  const drawn = view.drawn
  let sown = 0
  for (const entry of store.entries) {
    const variety = varietyView(view, entry)
    if (!sowVariety(rt, device, encoder, view, variety, entry, density, albedo, width, height))
      continue
    drawn[sown++] = variety
  }
  drawn.length = sown
  if (!sown || !bladeDrawPipelines(device, view.pipelines)) return 0
  const own = surfaceViewsOf(surfaces)
  targets[0] = own.base
  targets[1] = own.normal
  targets[2] = own.flags
  targets[3] = own.thin
  targets[4] = hiz.level0View
  targets[5] = gpu.depthView
  const draws = encodeBladeDraws(
    device,
    encoder,
    view.pass,
    targets as unknown as BladeDrawTargets,
    gpu.targetSize,
    view.pipelines,
    drawn,
    sown,
    wind,
    field,
  )
  // The pyramid built again over level 0, which holds the blades now: every reader of the depth
  // after — the shadows' projection, the occlusion, the contact shadows, the traces — meets them,
  // and so does the next image's culling.
  const full = !!gpu.reflection && !readHizSetting(rt, 'hizFoldTransparents')
  const open = sealPass.begin(encoder)
  if (full) hiz.encodeFull(open)
  else hiz.encodePyramid(open)
  sealPass.end()
  return draws
}

/** `entry` sown into its lists for the view at this image, its uniform written: whether it is
 *  drawn — its seeding ran (`encodeBladeSeed`), its values some (`bladeSeedValues`), its terrain a
 *  frame blades can stand in. */
function sowVariety(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  view: BladesView,
  variety: VarietyView,
  entry: GrassBladesEntry,
  density: number,
  albedo: GPUTextureView,
  width: number,
  height: number,
) {
  const { gpu, vis } = rt
  const blades = entry.variety
  entry.land.updateWorldMatrix(true, false)
  const m = entry.land.matrixWorld.elements
  if (!bladeSpace(variety.space, m)) return false
  const space = variety.space
  // The eye in the terrain's local metres.
  invertMatrix4(inverse, m)
  const e = drawFrame.eyeWorld
  for (let r = 0; r < 3; r++)
    eyeLocal[r] =
      inverse[r]! * e[0]! + inverse[4 + r]! * e[1]! + inverse[8 + r]! * e[2]! + inverse[12 + r]!
  // The terrain's local metres relative to the eye, to clip: the world's, through its axes.
  for (let c = 0; c < 3; c++)
    for (let r = 0; r < 3; r++) frameMatrix[4 * c + r] = space.axes[3 * c + r]!
  multiplyMatrix4(localToClip, worldToClip, frameMatrix)
  // Its forward in local metres, so that a local offset's depth along it is the world's, then
  // over the least scale, as the local sizes are (`localBlades`).
  for (let c = 0; c < 3; c++)
    seedForward[c] =
      (space.axes[3 * c]! * forward[0]! +
        space.axes[3 * c + 1]! * forward[1]! +
        space.axes[3 * c + 2]! * forward[2]!) /
      space.least
  seedEye[0] = eyeLocal[0]!
  seedEye[1] = eyeLocal[1]!
  seedEye[2] = eyeLocal[2]!
  const data = entry.samples
  const lift =
    ((eyeLocal[1]! - groundHeightAt(data, eyeLocal[0]!, eyeLocal[2]!)) * space.scale[1]!) /
    space.across
  const values = bladeSeedValues(
    localOf(variety, blades),
    blades.enableDensityScaling ? density : 1,
    bladeSeedOf(entry.grass, blades.rank),
    {
      eye: seedEye,
      lift,
      localToClip,
      forward: seedForward,
      focal: drawFrame.focal,
      near: drawFrame.near,
      width,
      height,
      pyramid: rt.run.hizPyramidFresh,
      albedo: true,
    },
    groundRange(data),
    bladeSeedValuesOf(gpu, entry),
  )
  if (!values) return false
  const held = families.terrain.get()?.heldStateOf(entry.land)?.held
  const ground: GroundClipmap = ensureGroundClipmap(
    device,
    data,
    entry.layer,
    gpu,
    blades.blades.heightLayer,
    held,
  )
  view.terrains.add(data)
  followWrites(ground)
  followEye(ground, eyeLocal[0]!, eyeLocal[2]!)
  const lists = ensureBladeLists(device, gpu, entry)
  const depth = vis.gpuHiz!.depth()!
  if (!encodeBladeSeed(device, encoder, lists, values, { ground, depth, albedo })) return false
  variety.lists = lists
  variety.ground = ground
  drawFrame.ranges = values.ranges
  drawFrame.space = space
  writeBladeDraw(variety.uniform.words.f, variety.uniform.words.u, blades, drawFrame)
  variety.uniform.send()
  return true
}

/** Whether a quiet view is drawn again for the blades (`PassSlotCode.drawsAgain`): the world's wind
 *  moved them at its last image, or its push field moves — both on the world's clock. */
export function bladesMoving(rt: WebgpuPagesRuntime) {
  const store = drawnGrassBlades(rt)
  if (!store) return false
  return bladesWindMoving(store) || !!views.get(rt.gpu)?.pushing
}

/** What the view of `gpu` holds of the blades let go (`PassSlotCode.releaseView`). */
export function releaseBladesView(gpu: { viewKey?: object }) {
  const held = views.get(gpu)
  if (held) for (const data of held.terrains) releaseGroundClipmap(data, gpu)
  return views.release(gpu)
}
