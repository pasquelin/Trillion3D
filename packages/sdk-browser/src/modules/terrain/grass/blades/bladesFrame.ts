import { frameRecord } from '../../../../frame/frameRecord.ts'
import { clamp } from '../../../../../../math/src/scalar/reals.ts'
import { multiplyMatrix4 } from '../../../../../../math/src/matrix/matrix4.ts'
import { matrixAtRenderOrigin } from '../../../../../../math/src/projection/renderOrigin.ts'
import { invertMatrix4 } from '../../../../../../math/src/matrix/matrix4Inverse.ts'
import { boxTransform } from '../../../../../../math/src/geometry/box.ts'
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { contextReader } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import { WIND_RULES } from '../../../../../../sdk-core/src/contracts/windOptions.ts'
import { FOLIAGE_RULES } from '../../../../../../sdk-core/src/contracts/foliageOptions.ts'
import type { FamilyValues } from '../../../../../../sdk-core/src/runtime/settingFamilies.ts'
import type { EngineCamera } from '../../../../camera/engineCamera.ts'
import { cameraForward } from '../../../../camera/forward.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { viewState } from '../../../../frame/backend/state/viewState.ts'
import { releaseEveryView } from '../../../../frame/backend/state/view.ts'
import {
  cameraSeen,
  NEVER_SEEN,
  previousCameraOf,
} from '../../../../frame/backend/state/previousCamera.ts'
import { createLayer } from '../../../../post/filters/sizedImage.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../../../../gpu/core/oncePerDevice.ts'
import { LazyComputePass } from '../../../../gpu/core/lazyComputePass.ts'
import { createCachedGroup } from '../../../../gpu/bind/cachedGroup.ts'
import { uniformBlock, uniformBuffer } from '../../../../gpu/core/uniformBlock.ts'
import { FLAGS_VIEW, viewOf } from '../../../../materials/surface/surfaceOutputs.ts'
import { taaRenderProjection } from '../../../../post/taa/frame.ts'
import { WorldWind } from '../../../../scene/wind/gusts.ts'
import { WIND, WIND_STATE } from '../../../../scene/wind/windWgsl.ts'
import { families } from '../../../../session/host/families.ts'
import { drawsLit } from '../../../../visibility/shader/shadeMode.ts'
import { buildsTraceLayers } from '../../../../visibility/passes/passes.ts'
import { hizSceneDepthPipelines } from '../../../../visibility/hiz/gpu/pipelines.ts'
import type { HizDepth } from '../../../../visibility/hiz/gpu/types.ts'
import type { TerrainSamples } from '../../samples.ts'
import type { Terrain } from '../../terrain.ts'
import { groundUnder, localHeightInto } from '../../ground.ts'
import type { GrassBladesEntry, GrassBladesStore } from '../bladesStore.ts'
import { drawnGrassBlades } from '../wanted.ts'
import {
  bladeSeedValuesOf,
  ensureBladeLists,
  releaseBladeListsView,
  sweepBladeLists,
} from './bladeLists.ts'
import {
  ensureGroundClipmap,
  followEyeAt,
  followWrites,
  releaseGroundClipmap,
  releaseGroundClipmapsUnasked,
  releaseGroundClipmapView,
  type GroundClipmap,
  type GroundClipmapAsk,
} from './groundClipmap.ts'
import {
  createPusherList,
  gatherPushers,
  pushersMovedSince,
  type PusherSources,
} from './pusherList.ts'
import { encodePushField } from './pushPass.ts'
import { groundRangeOfBlocks } from './groundBlocks.ts'
import { ensurePushField, releasePushFieldView, stepPushField } from './pushers.ts'
import type { MeadowPushers } from './pushersApi.ts'
import { bladeSeedOf, bladeSeedValues, type BladeSeedView } from './seed.ts'
import { encodeBladeSeed, type BladeSeedTargets } from './seedPass.ts'
import {
  ensureUndersideMap,
  followUnderside,
  releaseUndersideMap,
  releaseUndersideMapsUnread,
  undersidePending,
  releaseUndersideView,
  UNDERSIDE_BUDGET_MS,
} from './underside.ts'
import { createUndersideObjects, type UndersideObjects } from './undersideObjects.ts'
import { BLADE_CARDS, BLADE_MIN_PIXELS } from './seedWgsl.ts'
import {
  noteBladeShadows,
  releaseBladeShadowFrameView,
  type BladeShadowSown,
} from './shadowFrame.ts'
import { releaseBladeShadowDispatch } from './shadowPass.ts'
import {
  bladeSpace,
  createBladeSpace,
  localBlades,
  trampleEnd,
  writeBladeDraw,
  type BladeDrawFrame,
  type BladeSpace,
} from './blade.ts'
import {
  bladeDrawPass,
  bladeDrawPipelines,
  bladeStillPipelines,
  bladeDrawPrograms,
  type BladePipelines,
  encodeBladeDraws,
  GRASS_BLADES_SEAL_PASS,
  type BladeDraw,
} from './bladePass.ts'
import { BLADE_DRAW, BLADE_VECTOR_FORMAT } from './bladeWgsl.ts'
import {
  encodeGrassLay,
  grassLayProgram,
  laysGrass,
  layReach,
  writeGrassLay,
  type GrassLayDraw,
  type GrassLayTargets,
} from './layPass.ts'
import { GRASS_LAY } from './layWgsl.ts'
import type { CheckedBlades } from '../grassOptions.ts'

/**
 * THE BLADES OF AN IMAGE, at the `writtenSurfaces` point (`bladesCode.ts`): for the view drawn,
 * the world's wind advanced by the world's clock and written, the push field stepped by the
 * frame's pushers and drawn, each variety sown over this image's depth pyramid and base colour
 * (`encodeBladeSeed`), then every variety's six draws into the surfaces in `BLADE_DRAW_ORDER` —
 * the nearest range and its room's top, the middle, the farthest, the one-triangle range or,
 * where the variety is sown with tufts, their cards, then the fifth, the near blades coming or
 * going, the cards' and the fifth's pixels cut —, their own reprojection vectors beside them, handed to the velocity stage (`Velocity.drawGrass`),
 * and the depth pyramid built again over the depth they drew, level 0 with it
 * (`encodeFromDepth`): every pass after reads the blades as the surface they are. Nothing is drawn of a variety whose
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
  /** The wind blew at its last advance: still air moves no blade. */
  blows: boolean
  /** Its advances: each device's buffer holds one (`windBuffers`). */
  stamp: number
  /** The buffer of the device it was last asked on (`bladesWind`). */
  buffer: GPUBuffer | undefined
}

/** The clock the view's push field is stepped by (`FieldClock`), written in place each image. */
const fieldClock = { time: 0, image: 0 }

const winds = new WeakMap<GrassBladesStore, BladesWind>()

/** Each device's buffers of the worlds' winds, with the advance each holds: the session's own,
 *  written at each image it draws, given back with it (`releaseBladesOfSession`) — the world, which
 *  outlives the session, keeps its wind, never the buffer on the session's handle. */
type WindBuffer = { buffer: GPUBuffer; stamp: number }
const windBuffers = oncePerDevice(() => new Map<BladesWind, WindBuffer>())

/** The wind's settings, read again at each image into this record. */
const windValues = {
  windDirection: 0,
  windSpeed: 0,
  windGustStrength: 0,
  windGustFrequency: 0,
  windScale: 1,
} as FamilyValues<'wind'>

/**
 * The world's wind of `store` at this image of the world, its buffer on `device` (`buffer`): advanced once an
 * image of the world (`timing.mainImage`) by the world's seconds since the one before
 * (`worldClock`), none while paused — so a still image's image before stands as this one and
 * nothing moves —, every view drawn in the image reading the same; written where it moved.
 * Allocates nothing after its first image on a device.
 */
function bladesWind(rt: WebgpuPagesRuntime, device: GPUDevice, store: GrassBladesStore) {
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
        blows: false,
        stamp: 0,
        buffer: undefined,
      }),
    )
  const image = rt.timing.mainImage
  if (held.image !== image) {
    held.seconds = Math.max(0, now - held.time)
    windValues.windDirection = readWind(rt, 'windDirection')
    windValues.windSpeed = readWind(rt, 'windSpeed')
    windValues.windGustStrength = readWind(rt, 'windGustStrength')
    windValues.windGustFrequency = readWind(rt, 'windGustFrequency')
    windValues.windScale = readWind(rt, 'windScale')
    // The seconds read in place (`held`): a number handed to a call is boxed by it.
    held.wind.advance(windValues, held)
    held.wind.write(held.words)
    // The air moved the blades if it blows now or blew at the image before: the image the wind
    // falls to nothing still carries their way back.
    held.blows = windValues.windSpeed > 0 || held.words[WIND.at.prev + WIND_STATE.at.speed]! > 0
    held.time = now
    held.image = image
    held.stamp++
  }
  const buffers = windBuffers(device)
  let buffer = buffers.get(held)
  if (!buffer)
    buffers.set(
      held,
      (buffer = {
        buffer: uniformBuffer(device, 'Trillion3D grass wind', 4 * WIND.words),
        stamp: -1,
      }),
    )
  if (buffer.stamp !== held.stamp) {
    device.queue.writeBuffer(buffer.buffer, 0, held.words)
    buffer.stamp = held.stamp
  }
  held.buffer = buffer.buffer
  return held
}

/** Whether a view of the session `rt` draws the world whose wind is `held`: each view asked once,
 *  as a stop gives them back (`releaseEveryView`). */
function drawsWind(rt: WebgpuPagesRuntime, held: BladesWind) {
  return releaseEveryView(rt, (gpu) => {
    const store = views.get(gpu)?.store
    return !!store && winds.get(store) === held
  })
}

/** The wind buffers of the worlds no view of the session `rt` draws any more retired: a session
 *  that leaves a world keeps no buffer of it, the world its wind. Where a view's world changed. */
function forgetWindsLeft(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const buffers = windBuffers.known(device)
  if (!buffers) return
  for (const [held, { buffer }] of buffers)
    if (!drawsWind(rt, held)) {
      retireWind(device, held, buffer)
      buffers.delete(held)
    }
}

/** The wind buffer `buffer` of the world's wind `held` retired, and forgotten by the world when it
 *  still names it: a world never hands on a retired buffer. Destroyed at once where its device was
 *  `replaced` (`retire`). */
function retireWind(device: GPUDevice, held: BladesWind, buffer: GPUBuffer, replaced = false) {
  retire(device, buffer, replaced)
  if (held.buffer === buffer) held.buffer = undefined
}

/** The worlds' wind buffers written on `device`, a device replaced, destroyed at once and
 *  forgotten: it runs nothing more. */
function forgetWindsOf(device: GPUDevice) {
  const buffers = windBuffers.known(device)
  if (!buffers) return
  windBuffers.forget(device)
  for (const [held, { buffer }] of buffers) retireWind(device, held, buffer, true)
}

/** @internal The worlds' wind buffers the session on `device` holds (`windBuffers`): what a test
 *  counts. */
export const bladesWindBuffersOf = (device: GPUDevice) => windBuffers.known(device)?.size ?? 0

/** Whether the world's wind of `store` moves the blades: it blows, or blew at the image before, and
 *  the world's clock ran at its last advance — a still image after advances it by none, its image
 *  before standing as this one. */
function bladesWindMoving(store: GrassBladesStore) {
  const held = winds.get(store)
  return !!held && held.seconds > 0 && held.blows
}

/** The wind's state at `b` of `to` moves the blades from its state at `a` of `from` (`WIND_STATE`):
 *  the two differ and the air blows in either — still air bends none, whatever its gusts. */
function windDiffers(from: Float32Array, a: number, to: Float32Array, b: number) {
  const speed = WIND_STATE.at.speed
  if (!(from[a + speed]! > 0) && !(to[b + speed]! > 0)) return false
  for (let k = 0; k < WIND_STATE.words; k++) if (from[a + k] !== to[b + k]) return true
  return false
}

/** The state now of `words` (a `Wind`'s) moves the blades from the state before (`windDiffers`). */
const windMoves = (words: Float32Array) => windDiffers(words, WIND.at.prev, words, WIND.at.now)

/**
 * The view's wind (`BladesView.wind`) at this image of the world `world`, the view's counted image
 * `image` (`run.images`): its state now kept as the one before only where a new counted image
 * begins — a view drawn one image in several measures its blades from its own last image, and one
 * redone at its number (judged not drawn) keeps the one before the image last shown, as its camera
 * does (`beginCamera`) —, the world's now taken. Written where it moved; whether it moves the
 * blades. Allocates nothing.
 */
function followViewWind(view: BladesView, world: BladesWind, image: number) {
  const own = view.wind,
    words = own.words
  const now = WIND.at.now,
    prev = WIND.at.prev,
    n = WIND_STATE.words
  // The view's first image: no image before it, the world's now stands for it.
  const first = own.stamp < 0,
    fresh = first || own.image !== image
  let changed = first
  for (let k = 0; k < n; k++) {
    const before = first ? world.words[now + k]! : fresh ? words[now + k]! : words[prev + k]!,
      after = world.words[now + k]!
    changed ||= words[prev + k] !== before || words[now + k] !== after
    words[prev + k] = before
    words[now + k] = after
  }
  own.stamp = world.stamp
  own.image = image
  if (changed) view.device.queue.writeBuffer(own.buffer, 0, words)
  return windMoves(words)
}

/** A world's objects that clear its blades under them (`UndersideObjects`), one for its blades:
 *  brought level with the world's models once an image of the world (`timing.mainImage`),
 *  whichever views draw it. */
interface BladesUndersides {
  readonly objects: UndersideObjects
  image: number
}

const undersides = new WeakMap<GrassBladesStore, BladesUndersides>()
/** The models or meshes of a world that installs none (`GrassBladesStore.models`, `meshes`). */
const NO_MODELS: readonly never[] = []

/** The objects that clear the blades of `store` at this image of the world, brought level with
 *  its models at its first view. */
function bladesUndersides(rt: WebgpuPagesRuntime, store: GrassBladesStore) {
  let held = undersides.get(store)
  if (!held) undersides.set(store, (held = { objects: createUndersideObjects(), image: -1 }))
  const image = rt.timing.mainImage
  if (held.image !== image) {
    held.image = image
    held.objects.update(store.models?.() ?? NO_MODELS, store.meshes?.() ?? NO_MODELS)
  }
  return held.objects
}

/** A variety's state in a view: its drawing (`BladeDraw`), and the variety in the terrain's local
 *  metres the seeding reads (`localBlades`) with its seed (`bladeSeedOf`), made again where its
 *  variety or the terrain's stretch changed. */
interface VarietyView extends BladeDraw, GrassLayDraw {
  local: CheckedBlades | undefined
  seed: number
  localOf: CheckedBlades | undefined
  readonly stretch: Float64Array
}

/** A terrain's frame at an image of a view, worked once for every variety and pusher on it: its
 *  world matrix brought up to date, the blades' frame (`bladeSpace`) and whether they can stand in
 *  it, the matrix's inverse, its world's version and its row of the world's heights; and the
 *  highest height of its ground in the world (`groundTopOf`), with what it was worked from. */
interface TerrainFrame {
  /** The view's image it was worked at (`BladesView.stamp`). */
  stamp: number
  readonly space: BladeSpace
  holds: boolean
  readonly inverse: Float64Array
  /** The terrain's `_worldVersion` at that image. */
  version: number
  /** The world's height of a local point `p`: `up · (p, 1)`. */
  readonly up: Float64Array
  top: number
  /** The samples, their revision and the world's version `top` was worked from. */
  topOf: TerrainSamples | undefined
  topRevision: number
  topVersion: number
}

/** Which maps of a terrain's objects' undersides the varieties on it read at an image of a view
 *  (`BladesView.stamp`): the one of the objects that clear in auto too, the one of the `clear` ones
 *  alone; and the image the terrain's maps were last swept at (`sweepUndersides`). */
interface UndersideReads {
  stamp: number
  auto: boolean
  clear: boolean
  swept: number
}

/** What the pushers are read from at an image, written in place: its pages the view's own list,
 *  followed from the world's blades (`followStore`). */
type Sources = { -readonly [K in Exclude<keyof PusherSources, 'pages'>]: PusherSources[K] } & {
  readonly pages: MeadowPushers[]
}

/** A view's blades: its varieties', its terrains', its pushers', its raster's pass and what it
 *  drew. */
interface BladesView {
  readonly device: GPUDevice
  readonly varieties: Map<GrassBladesEntry, VarietyView>
  /** The terrains whose clipmaps the view holds. */
  readonly terrains: Set<TerrainSamples>
  /** The frames of the terrains the world's blades grow on, by terrain. */
  readonly frames: Map<Terrain, TerrainFrame>
  /** The view's images drawn, the frames' stamp. */
  stamp: number
  /** The maps of the objects' undersides the varieties read, by terrain (`UndersideReads`). */
  readonly undersides: Map<TerrainSamples, UndersideReads>
  /** The world's blades it draws at this image, which its ground reader reads. */
  store: GrassBladesStore | undefined
  /** The world's blades' revision the view last read. */
  revision: number
  /** Its pushers: the list its last image gathered, `count` of them, about the eye it stood at
   *  (`eye`), and what they are read from. */
  readonly pushers: {
    list: ReturnType<typeof createPusherList>
    count: number
    readonly eye: Float64Array
    sources: Sources
  }
  readonly pass: ReturnType<typeof bladeDrawPass>
  readonly drawn: VarietyView[]
  readonly pipelines: BladePipelines
  /** The seconds after a step by which the blades of the world's varieties that lie down all stand
   *  again (`trampleEnd`), 0 where none lies down: the life of a wake in the view's field. */
  wake: number
  /** The push field moves: drawn, or living — sinking, its seconds gathered (`PushField.live`). */
  pushing: boolean
  /** The wind the view's blades are bent by (`Wind`): the world's now, and as it stood at the
   *  view's last image — not the world's last, which a view drawn one image in several skipped —,
   *  its buffer written where it moved; the world's advances it last took (`BladesWind.stamp`). */
  readonly wind: {
    readonly words: Float32Array<ArrayBuffer>
    readonly buffer: GPUBuffer
    stamp: number
    /** The view's counted image it was last followed at (`run.images`). */
    image: number
  }
  /** What the view sowed at its last image moved by itself: its wind or its push field moved it
   *  (`bladesMoveBySelf`). None where it sowed nothing. */
  movesBySelf: boolean
  /** It sowed blades at its last image: a wind risen since bends them (`bladesMoving`). */
  sown: boolean
  /** A map of the objects' undersides it read at its last image still holds texels to draw
   *  (`undersidePending`): drawn a budget an image, a still view goes on drawing until it is whole. */
  undersidesPending: boolean
  /** The blades' own reprojection vectors (`bladeVector`), the surfaces' size, read by the velocity
   *  stage's patch (`grassVelocity`). */
  readonly vectors: ReturnType<typeof createLayer>
}

const views = viewState<BladesView>(
  (view) => disposeView(view),
  (view) =>
    view.varieties.size * 4 * (BLADE_DRAW.words + GRASS_LAY.words) +
    4 * WIND.words +
    view.vectors.bytes,
)

/** What `view` holds of its own given back: its varieties' uniforms and its wind's buffer retired
 *  with the image that may still read them — destroyed at once where its device was `replaced`,
 *  which runs nothing more (`retire`) —, its vectors' texture likewise. */
function disposeView(view: BladesView, replaced = false) {
  for (const variety of view.varieties.values()) retireVariety(view.device, variety, replaced)
  view.varieties.clear()
  view.vectors.release(replaced)
  retire(view.device, view.wind.buffer, replaced)
}

/** A variety's uniforms retired with the image that may still read them; destroyed at once where
 *  its device was `replaced`. */
function retireVariety(device: GPUDevice, variety: VarietyView, replaced = false) {
  retire(device, variety.uniform.buffer, replaced)
  retire(device, variety.layUniform.buffer, replaced)
}

/** The vectors' texture of a size: drawn into, read by the velocity stage. */
const vectorsTexture = (width: number, height: number): GPUTextureDescriptor => ({
  label: 'Trillion3D grass blades vectors',
  size: [width, height],
  format: BLADE_VECTOR_FORMAT,
  usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
})

function createView(device: GPUDevice): BladesView {
  const pages: MeadowPushers[] = []
  const view: BladesView = {
    device,
    varieties: new Map(),
    terrains: new Set(),
    frames: new Map(),
    stamp: 0,
    undersides: new Map(),
    store: undefined,
    revision: -1,
    pushers: {
      list: createPusherList(),
      count: 0,
      eye: new Float64Array(3),
      sources: {
        pages,
        bodiesNear: null,
        character: null,
        groundAt: (x, z) => groundAtOf(view, x, z),
        groundTop: Infinity,
        reachUp: 0,
      },
    },
    pass: bladeDrawPass(),
    drawn: [],
    pipelines: [],
    pushing: false,
    wake: 0,
    undersidesPending: false,
    vectors: createLayer(device, vectorsTexture),
    wind: {
      words: new Float32Array(WIND.words),
      buffer: uniformBuffer(device, 'Trillion3D grass view wind', 4 * WIND.words),
      stamp: -1,
      image: -1,
    },
    movesBySelf: false,
    sown: false,
  }
  return view
}

/** `view` follows the world's blades `store` where they changed: its pushers' pages, the tallest
 *  blade and the longest wake (`BladesView.wake`), the varieties let go forgotten — their uniforms
 *  retired —, the clipmaps, the undersides' reads and the frames of the terrains no variety grows
 *  on let go, and a terrain's clipmaps of a layer or a height layer none of its varieties asks
 *  any more. */
function followStore(gpu: { viewKey?: object }, view: BladesView, store: GrassBladesStore) {
  // Every world is born at revision 0: a view that changed worlds follows the new one whatever its number.
  if (view.store === store && view.revision === store.revision) return
  view.revision = store.revision
  const sources = view.pushers.sources
  const pages = sources.pages
  pages.length = 0
  let reach = 0,
    wake = 0
  for (const entry of store.entries) {
    if (!pages.includes(entry.pushers)) pages.push(entry.pushers)
    const blades = entry.variety.blades
    reach = Math.max(reach, blades.height[1])
    if (blades.trampleDepth > 0) wake = Math.max(wake, trampleEnd(blades))
  }
  sources.reachUp = reach
  view.wake = wake
  for (const [entry, variety] of view.varieties)
    if (!store.entries.includes(entry)) {
      retireVariety(view.device, variety)
      view.varieties.delete(entry)
    }
  for (const data of view.terrains) {
    const asks: GroundClipmapAsk[] = []
    for (const entry of store.entries)
      if (entry.samples === data)
        asks.push({ layer: entry.layer, heightLayer: entry.variety.blades.heightLayer })
    if (asks.length) releaseGroundClipmapsUnasked(data, gpu, asks)
    else {
      releaseGroundClipmap(data, gpu)
      releaseUndersideMap(data, gpu)
      view.terrains.delete(data)
    }
  }
  // A terrain's undersides' reads are made before its variety is known to sow (`sowVariety`): one
  // that sowed nothing is not among the view's terrains, its reads let go here all the same.
  for (const data of view.undersides.keys())
    if (!store.entries.some((entry) => entry.samples === data)) view.undersides.delete(data)
  for (const land of view.frames.keys())
    if (!store.entries.some((entry) => entry.land === land)) view.frames.delete(land)
}

/** The frame of `land` at this image of `view`, worked at its first ask of the image. */
function terrainFrame(view: BladesView, land: Terrain) {
  let frame = view.frames.get(land)
  if (!frame)
    view.frames.set(
      land,
      (frame = {
        stamp: -1,
        space: createBladeSpace(),
        holds: false,
        inverse: new Float64Array(16),
        version: -1,
        up: new Float64Array(4),
        top: Infinity,
        topOf: undefined,
        topRevision: -1,
        topVersion: -1,
      }),
    )
  if (frame.stamp !== view.stamp) {
    frame.stamp = view.stamp
    land.updateWorldMatrix(true, false)
    const m = land.matrixWorld.elements
    frame.holds = bladeSpace(frame.space, m)
    invertMatrix4(frame.inverse, m)
    frame.version = land._worldVersion
    for (let c = 0; c < 4; c++) frame.up[c] = m[4 * c + 1]!
  }
  return frame
}

/** Into `frame.top`, the highest height in the world of the ground of `data` on its terrain's
 *  `frame`, which every height met under a pusher (`groundAtOf`) is not above: its local box — its
 *  extent, its heights between their least and most (`groundRange`) — at its highest corner,
 *  raised by a share of its size that covers the search's tolerance on a turned terrain
 *  (`groundUnder`) and the sums' rounding; `Infinity` where its blades cannot stand. Worked again
 *  only where its heights or its world changed. */
function groundTopOf(frame: TerrainFrame, data: TerrainSamples) {
  if (
    frame.topOf === data &&
    frame.topRevision === data.revision &&
    frame.topVersion === frame.version
  )
    return
  frame.topOf = data
  frame.topRevision = data.revision
  frame.topVersion = frame.version
  if (!frame.holds) {
    frame.top = Infinity
    return
  }
  const { grid } = data,
    range = groundRange(data),
    low = range[0],
    high = range[1],
    u = frame.up
  const x = (grid.samplesX - 1) * grid.quad,
    z = (grid.samplesZ - 1) * grid.quad
  const top =
    u[3]! + Math.max(0, u[0]! * x) + Math.max(u[1]! * low, u[1]! * high) + Math.max(0, u[2]! * z)
  const size =
    Math.abs(u[3]!) +
    Math.abs(u[0]! * x) +
    Math.abs(u[1]!) * Math.max(Math.abs(low), Math.abs(high)) +
    Math.abs(u[2]! * z)
  frame.top = top + GROUND_TOP_SHARE * (1 + grid.quad) * (1 + size)
}

/** The share of a terrain's size its ground's highest height is raised by (`groundTopOf`): a
 *  thousand times the tolerance its ground is sought to on a turned terrain. */
const GROUND_TOP_SHARE = 1e-6

/** The highest height in the world of the ground under the terrains of the world's blades `view`
 *  draws (`PusherSources.groundTop`), on their frames of this image: a pusher whose sphere passes
 *  over the tallest blades on it meets none, the ground under it not read. Allocates nothing. */
function followGroundTop(view: BladesView) {
  const entries = view.store!.entries
  let top = -Infinity
  for (let k = 0; k < entries.length; k++) {
    const entry = entries[k]!,
      frame = terrainFrame(view, entry.land)
    // Written in the frame, not handed back: a height handed back would be boxed.
    groundTopOf(frame, entry.samples)
    top = Math.max(top, frame.top)
  }
  view.pushers.sources.groundTop = top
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
        layUniform: uniformBlock(view.device, 'Trillion3D grass lay', 4 * GRASS_LAY.words),
        layGroup: createCachedGroup(),
        layRect: new Float64Array(4),
        layRoughness: 0,
        lists: undefined,
        ground: undefined,
        tufts: false,
        local: undefined,
        seed: 0,
        localOf: undefined,
        stretch: new Float64Array(3),
      }),
    )
  return variety
}

/** The variety of `entry` sows, in the local metres of its terrain framed as `space`
 *  (`localBlades`), and its seed, made again where the variety or the terrain's stretch changed. */
function localOf(variety: VarietyView, entry: GrassBladesEntry, space: BladeSpace) {
  const s = space.scale,
    t = variety.stretch,
    blades = entry.variety
  if (variety.localOf !== blades || t[0] !== s[0] || t[1] !== s[1] || t[2] !== s[2]) {
    variety.local = localBlades(blades, space)
    variety.seed = bladeSeedOf(entry.grass, blades.rank)
    variety.localOf = blades
    t.set(s)
  }
  return variety.local!
}

/** A terrain's lowest and highest local heights at its samples' revision `revision`. */
interface HeightRange {
  revision: number
  readonly range: [number, number]
}
const ranges = new WeakMap<TerrainSamples, HeightRange>()

/** `data`'s lowest and highest heights: O(1) while unwritten, its blocks read again else — the
 *  written components' alone made again (`groundRangeOfBlocks`).
 *  @internal */
export function groundRange(data: TerrainSamples) {
  let held = ranges.get(data)
  if (!held) ranges.set(data, (held = { revision: -1, range: [0, 0] }))
  if (held.revision === data.revision) return held.range
  held.revision = data.revision
  const { grid } = data
  groundRangeOfBlocks(data, 0, grid.samplesX - 1, 0, grid.samplesZ - 1, heightRange)
  held.range[0] = heightRange[0]!
  held.range[1] = heightRange[1]!
  return held.range
}

/** Into `box` (six bounds in the terrain's metres), its least and most heights the lowest and
 *  highest of `data`'s samples over its x and z — the quads it meets whole, so the ground drawn
 *  over them lies within —, as a scan of each sample answers them: its whole blocks of samples
 *  read once each, its edges sample by sample (`groundRangeOfBlocks`). Allocates nothing. */
function groundRangeOver(data: TerrainSamples, box: Float64Array) {
  const { grid } = data,
    q = grid.quad
  const i0 = clamp(Math.floor(box[0]! / q), 0, grid.samplesX - 1),
    i1 = clamp(ceilDiv(box[3]!, q), 0, grid.samplesX - 1),
    j0 = clamp(Math.floor(box[2]! / q), 0, grid.samplesZ - 1),
    j1 = clamp(ceilDiv(box[5]!, q), 0, grid.samplesZ - 1)
  groundRangeOfBlocks(data, i0, i1, j0, j1, heightRange)
  box[1] = heightRange[0]!
  box[4] = heightRange[1]!
}
/** The least and the most heights `groundRangeOver` reads, in place. */
const heightRange = new Float64Array(2)

/** The ground under a pusher (`groundAtOf`) or the eye (`sowVariety`): the height, then the local
 *  point met. */
const groundMet = new Float64Array(3)

/** Scratch of an image: the jittered projection, the eye-relative world to clip, the terrain's
 *  frame's matrix, its local to clip, and the eye in the world and in its local metres. */
const projection = new Float64Array(16),
  worldToClip = new Float64Array(16),
  viewToClip = new Float64Array(16),
  beforeToClip = new Float64Array(16),
  frameMatrix = new Float64Array(16),
  localToClip = new Float64Array(16),
  forward = new Float64Array(3),
  eyeWorld = new Float64Array(3),
  eyeLocal: [number, number, number] = [0, 0, 0],
  seedForward: [number, number, number] = [0, 0, 0]
frameMatrix[15] = 1

/** What the raster's uniform is written from at an image, written in place: the terrain's frame
 *  set by each variety before its uniform is written (`sowVariety`). */
const drawFrame: { -readonly [K in keyof BladeDrawFrame]: BladeDrawFrame[K] } = frameRecord({
  worldToClip,
  viewToClip,
  beforeToClip,
  space: undefined as unknown as BladeSpace,
  eyeLocal,
  eyeWorld,
  forward,
  focal: 1,
  near: 0.1,
  ranges: [0, 0, 0, 0] as ArrayLike<number>,
  minPixels: BLADE_MIN_PIXELS,
  swaying: true,
})

/** What a variety's seeding is given at an image (`bladeSeedValues`, `encodeBladeSeed`), written
 *  in place. */
const seedView: { -readonly [K in keyof BladeSeedView]: BladeSeedView[K] } = {
  eye: eyeLocal,
  lift: 0,
  localToClip,
  forward: seedForward,
  focal: 1,
  near: 0.1,
  width: 1,
  height: 1,
  pyramid: false,
  albedo: true,
}
const seedTargets: { -readonly [K in keyof BladeSeedTargets]: BladeSeedTargets[K] } = frameRecord({
  ground: undefined as unknown as GroundClipmap,
  depth: undefined as unknown as HizDepth,
  albedo: undefined as unknown as GPUTextureView,
})

/** The surfaces' views of a view's image, by their rank (`viewOf`). */
type SurfaceViews = ReturnType<NonNullable<WebgpuPagesRuntime['gpu']['surfaces']>['views']>

/** The surfaces' views the raster draws into, in the order of `BladeDrawTargets`. */
const targets: (GPUTextureView | undefined)[] = frameRecord([])
const BASE_VIEW = viewOf('baseMetal'),
  NORMAL_VIEW = viewOf('normalRough')
const sealPass = new LazyComputePass(GRASS_BLADES_SEAL_PASS)

/** The world's terrain under world `(x, z)`, among the varieties' of the world's blades `view`
 *  draws, its ground's height there in the world (`PusherSources.groundAt`): where the world's
 *  vertical meets the ground its meshes draw (`groundUnder`), a terrain turned about x or z
 *  included; `Infinity` below — off every terrain no blade stands, so no pusher meets one. Each
 *  terrain's frame read at this image's (`terrainFrame`). Allocates nothing. */
function groundAtOf(view: BladesView, x: number, z: number) {
  const entries = view.store!.entries
  for (let k = 0; k < entries.length; k++) {
    const entry = entries[k]!
    // A terrain of several varieties sought once.
    let j = 0
    while (j < k && entries[j]!.land !== entry.land) j++
    if (j < k) continue
    const inverse = terrainFrame(view, entry.land).inverse
    if (groundUnder(groundMet, entry.samples, inverse, x, z)) return groundMet[0]!
  }
  return Infinity
}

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
  const held = views.get(gpu)
  quietView(rt, store, held)
  if (!store || !drawsLit(rt.run.diagnostic) || !surfaces?.hasSubsurface) return 0
  if (!gpu.depthView || !hiz || !depth) return 0
  // The pyramid's level 0 is built again over the depth the blades draw into: one size.
  if (hiz.level0.width !== surfaces.width || hiz.level0.height !== surfaces.height) return 0
  const view = viewOn(rt, device, held, store)
  // The image of the world and its seconds, the same for every view drawn in it.
  const world = bladesWind(rt, device, store),
    wind = world.buffer!
  // The view's own wind: the world's now, and as it stood at the view's last image.
  const windMoving = followViewWind(view, world, rt.run.images)
  // The objects that clear the blades under them, read once an image of the world.
  const objects = bladesUndersides(rt, store)
  const field = stepViewField(rt, device, encoder, view, store, world, cam.eye)
  // Where neither the wind nor the field moved, the blades' tilts before are their tilts now.
  drawFrame.swaying = windMoving || field.drawn
  // A wake whose image is too short to sink it lives all the same: the view is drawn again.
  view.pushing = field.live
  const before = aimImage(rt, cam)
  const density = readFoliage(rt, 'grassDensityScale')
  const own = surfaces.views()
  aimSeeds(rt, depth, own)
  const sown = sowVarieties(device, encoder, gpu, view, store, density, objects)
  // What the view sowed moves by itself where its wind or its push field moved it: nothing sown,
  // nothing of its image moves.
  // An image that only gathers the field's seconds turns none of it (`field.drawn`): nothing moved.
  view.movesBySelf = sown > 0 && (windMoving || field.drawn)
  view.sown = sown > 0
  // The lists of a variety not sown at this image let go at once (`sweepBladeLists`).
  sweepBladeLists(gpu)
  // Their shadows planned, and what they change told the shadow maps before the maps read the
  // image's changes; cast into the pages the maps clear (`shadowPagesCleared`, `./bladesCode.ts`).
  shadowImage.wind = wind
  shadowImage.field = field
  const still = !bladesWindMoving(store)
  noteBladeShadows(rt, cam.eye, shadowSown, sown, groundOfSown, still, shadowImage, view)
  const draws = drawSown(rt, device, encoder, view, field, sown, own, before !== undefined)
  forgetImage()
  return draws
}

/** The view `held` of the blades, before the image looks at it: let go with what it holds where the
 *  world of `rt` grows no blade any more (`store` none), and nothing of it moving at this image yet. */
function quietView(
  rt: WebgpuPagesRuntime,
  store: GrassBladesStore | undefined,
  held: BladesView | undefined,
) {
  // The world grows no blade any more — its last grass or terrain gone, the module still on —:
  // everything the view held of them goes at once, not with the view.
  if (!store && held) {
    releaseBladesOfView(rt.gpu)
    forgetWindsLeft(rt, held.device)
  }
  // Nothing moves in a view that draws no blade at this image: neither its push field nor a map of
  // the undersides it no longer follows draws it again.
  if (held) held.pushing = held.undersidesPending = held.movesBySelf = held.sown = false
}

/** The view of the blades of `rt` on `device` at this image, `held` the one it held: made again on
 *  a device replaced, made at its first image, following `store`, stamped. */
function viewOn(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  held: BladesView | undefined,
  store: GrassBladesStore,
) {
  const gpu = rt.gpu
  let view = held
  if (view && view.device !== device) {
    // The device was replaced: the old one runs nothing more, what the view held on it goes at
    // once, and the worlds' winds written on it with it.
    disposeView(view, true)
    forgetWindsOf(view.device)
    releaseBladeShadowDispatch(view.device, true)
    view = undefined
  }
  if (!view) views.set(gpu, (view = createView(device)))
  followStore(gpu, view, store)
  const left = view.store !== undefined && view.store !== store
  view.store = store
  if (left) forgetWindsLeft(rt, device)
  view.stamp++
  return view
}

/** The push field about the eye `eye` of `view`, stepped by the frame's pushers of `store`, and of
 *  the world `world`, before the blades read it, and its pass encoded. */
function stepViewField(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  view: BladesView,
  store: GrassBladesStore,
  world: BladesWind,
  eye: Float64Array,
) {
  const programs = bladeDrawPrograms(device)
  const pushPipeline = programs.push.get()
  const field = ensurePushField(device, rt.gpu)
  const sources = view.pushers.sources
  store.pushers?.(sources)
  followGroundTop(view)
  // The eye and the clocks read in place (`PushClock`, `FieldClock`): no number crosses a call.
  const count = gatherPushers(view.pushers.list, eye, world.image, world, sources)
  // What a held view's next frame looks at again (`bladesMoving`).
  view.pushers.count = count
  view.pushers.eye.set(eye)
  const list = view.pushers.list.floats
  fieldClock.time = world.time
  fieldClock.image = rt.run.viewImages
  stepPushField(field, eye, fieldClock, list, count, !!pushPipeline, view.wake)
  encodePushField(field, encoder, pushPipeline)
  return field
}

/** The image's matrices and eye the raster and the seeding read (`drawFrame`), from `cam`: the
 *  camera of the image before it measures the blades' own vectors from, if one was seen. */
function aimImage(rt: WebgpuPagesRuntime, cam: EngineCamera) {
  const gpu = rt.gpu
  // The view's projection with its jitter, the eye at the origin: the opaque raster's own.
  taaRenderProjection(rt, cam, projection)
  multiplyMatrix4(worldToClip, projection, cam.viewRelative)
  // The same unjittered, and the camera of the image before at this eye: what a blade's own vector
  // is measured by, from the very camera the velocity stage measures the image's by
  // (`prevViewProj`: the one of its history's last image). None seen — no history, or one that
  // skipped an image —: nothing to measure from, no vector handed to the stage.
  matrixAtRenderOrigin(viewToClip, cam.viewProjection, cam.eye)
  const before = cameraSeen(previousCameraOf(rt), gpu.velocity?.frame.seen ?? NEVER_SEEN)
  if (before) matrixAtRenderOrigin(beforeToClip, before.viewProjection, cam.eye)
  else beforeToClip.set(viewToClip)
  cameraForward(forward, cam.world)
  drawFrame.focal = (projection[5]! * gpu.targetSize[1]) / 2
  drawFrame.near = cam.near
  eyeWorld.set(cam.eye)
  return before
}

/** What every variety's seeding reads of the image (`seedView`, `seedTargets`): the raster's
 *  focal and near, the target's size, the pyramid of `depth` and the base colour of `own`. */
function aimSeeds(rt: WebgpuPagesRuntime, depth: HizDepth, own: SurfaceViews) {
  const gpu = rt.gpu
  seedView.focal = drawFrame.focal
  seedView.near = drawFrame.near
  seedView.width = gpu.targetSize[0]
  seedView.height = gpu.targetSize[1]
  seedView.pyramid = rt.run.hizPyramidFresh
  seedTargets.depth = depth
  seedTargets.albedo = own[BASE_VIEW]!
}

/** Each variety of `store` sown for `view` (`sowVariety`), and what each sown casts its shadows
 *  from (`shadowSown`): how many are, in `view.drawn`. The maps of the undersides no variety read
 *  let go. */
function sowVarieties(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  gpu: { viewKey?: object },
  view: BladesView,
  store: GrassBladesStore,
  density: number,
  objects: UndersideObjects,
) {
  const drawn = view.drawn
  let sown = 0
  for (let k = 0; k < store.entries.length; k++) {
    const entry = store.entries[k]!,
      variety = varietyView(view, entry)
    if (!sowVariety(device, encoder, gpu, view, variety, entry, density, objects)) continue
    const cast = (shadowSown[sown] ??= {
      entry,
      values: undefined as unknown as BladeShadowSown['values'],
      draw: variety.uniform.buffer,
      ground: variety.ground!,
      underside: undefined,
    })
    cast.entry = entry
    cast.values = bladeSeedValuesOf(gpu, entry)
    cast.draw = variety.uniform.buffer
    cast.ground = variety.ground!
    cast.underside = seedTargets.underside
    drawn[sown++] = variety
  }
  drawn.length = sown
  sweepUndersides(gpu, view, store)
  return sown
}

/**
 * The `sown` varieties of `view` drawn into the surfaces `own` of `rt`, the fine grass `field`
 * bends laid under them first, their own vectors handed to the velocity stage where a camera of
 * the image before was `seen`, and the pyramid built again over the depth: the draws encoded,
 * none where none is sown or a program still compiles.
 */
function drawSown(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  view: BladesView,
  field: ReturnType<typeof ensurePushField>,
  sown: number,
  own: SurfaceViews,
  seen: boolean,
) {
  const gpu = rt.gpu,
    surfaces = gpu.surfaces!,
    drawn = view.drawn
  // The tufts' pipelines asked only where a variety of the image is sown with them.
  let tufts = false
  for (let k = 0; k < sown; k++) tufts ||= drawn[k]!.tufts
  if (!sown || !bladeDrawPipelines(device, view.pipelines, tufts)) return 0
  // The fine grass the field bends laid before the blades are drawn over it.
  layTargets.base = own[BASE_VIEW]!
  layTargets.normal = own[NORMAL_VIEW]!
  layTargets.depth = gpu.depthView!
  layTargets.flags = own[FLAGS_VIEW]!
  layVarieties(device, encoder, view, field, sown, layTargets, gpu.targetSize)
  targets[0] = own[BASE_VIEW]!
  targets[1] = own[NORMAL_VIEW]!
  targets[2] = own[FLAGS_VIEW]!
  targets[3] = surfaces.subsurfaceView
  // Where neither the wind nor the field moved, every blade's own vector is 0 (`bladeTiltThen`: its
  // tilts before its tilts now), the word the velocity stage's patch leaves alone: no vector drawn,
  // none cleared, none handed — the pipelines that write them while the others compile.
  const vectors = drawFrame.swaying || !bladeStillPipelines(device, view.pipelines, tufts)
  view.vectors.fit(surfaces.width, surfaces.height)
  targets[4] = vectors ? view.vectors.view! : undefined
  targets[5] = gpu.depthView!
  const draws = encodeBladeDraws(
    device,
    encoder,
    view.pass,
    targets,
    gpu.targetSize,
    view.pipelines,
    drawn,
    view.wind.buffer,
    field,
    rt.vis.graphFrame.bufferOn(device),
  )
  // Their own vectors, patched over the velocity stage's by its measure that follows.
  if (vectors && seen && gpu.velocity?.active) gpu.velocity.drawGrass(view.vectors.view)
  sealPyramid(rt, encoder)
  return draws
}

/** The pyramid built again over the depth, which holds the blades now, level 0 written with it:
 *  every reader of the depth after — the shadows' projection, the occlusion, the contact shadows,
 *  the traces — meets them, and so does the next image's culling; its trace layers with it where
 *  the image makes them (`buildsTraceLayers`), which the visibility passes then left to it
 *  (`hizTraceOwed`, `bladesSealPyramid`). */
function sealPyramid(rt: WebgpuPagesRuntime, encoder: GPUCommandEncoder) {
  const traced = buildsTraceLayers(rt)
  const open = sealPass.begin(encoder)
  if (rt.vis.gpuHiz!.encodeFromDepth(open, rt.gpu.depthView!, traced) && traced)
    rt.run.hizTraceOwed = false
  sealPass.end()
}

/**
 * Whether the blades seal the depth's pyramid at this image's `writtenSurfaces` point
 * (`PassSlotCode.sealsPyramid`): the world grows blades, the view sowed some at its last image —
 * or draws its first —, the view is lit, its surfaces hold the thin layer, its depth and its
 * pyramid stand at their size, and the seal's kernels are made — as `encodeBlades` asks before it
 * draws. The visibility passes then leave it the trace layers; an image that sows none after all
 * builds them after the point (`encodeOwedTraceLayers`), and one that sows again after a view of
 * none seals over the layers the passes built: a view that sows nothing — the sky, all its blades
 * past their reach — never builds them twice an image.
 */
export function bladesSealPyramid(rt: WebgpuPagesRuntime) {
  const { gpu } = rt,
    surfaces = gpu.surfaces,
    hiz = rt.vis.gpuHiz
  if (!drawnGrassBlades(rt) || !drawsLit(rt.run.diagnostic) || !surfaces?.hasSubsurface)
    return false
  const view = views.get(gpu)
  if (view && !view.sown) return false
  if (!gpu.depthView || !hiz || !gpu.device) return false
  if (hiz.level0.width !== surfaces.width || hiz.level0.height !== surfaces.height) return false
  const seal = hizSceneDepthPipelines(gpu.device)
  return !!seal.build.get() && !!seal.full.get()
}

/** What an image's laying reads, in place: the clip space's inverse and the varieties laid. */
const clipToEye = new Float64Array(16)
const layFrame = {
  clipToEye,
  worldToClip,
  eyeWorld,
  size: undefined as unknown as readonly [number, number],
}
const laid: VarietyView[] = frameRecord([])
/** The box the field bends over a terrain's ground, in the world and in the terrain's metres, and
 *  the world's box along x and z the laying reaches (`layReach`). */
const layBox = new Float64Array(6),
  layLocal = new Float64Array(6),
  layBent = new Float64Array(4)

/**
 * Into `layBox`, the world's box relative to the eye (`eyeWorld`) the field bends over the ground of
 * `entry`'s terrain, `inverse` its matrix's inverse, `bent` the box the laying reaches
 * (`layReach`): the terrain's box cut to it along x and z, carried into its metres and cut to its
 * extent, its heights there the ground's under it (`groundRangeOver`), carried back and cut again.
 * Whether any is left. Allocates nothing.
 */
function bentOver(entry: GrassBladesEntry, inverse: Float64Array, bent: Float64Array) {
  const data = entry.samples,
    { grid } = data,
    range = groundRange(data),
    m = entry.land.matrixWorld.elements,
    ex = (grid.samplesX - 1) * grid.quad,
    ez = (grid.samplesZ - 1) * grid.quad
  layLocal[0] = layLocal[2] = 0
  layLocal[1] = range[0]
  layLocal[3] = ex
  layLocal[4] = range[1]
  layLocal[5] = ez
  boxTransform(layBox, 0, layLocal, 0, m)
  if (!cutToBent(bent)) return false
  boxTransform(layLocal, 0, layBox, 0, inverse)
  layLocal[0] = Math.max(layLocal[0]!, 0)
  layLocal[2] = Math.max(layLocal[2]!, 0)
  layLocal[3] = Math.min(layLocal[3]!, ex)
  layLocal[5] = Math.min(layLocal[5]!, ez)
  if (!(layLocal[0] <= layLocal[3]!) || !(layLocal[2] <= layLocal[5]!)) return false
  groundRangeOver(data, layLocal)
  boxTransform(layBox, 0, layLocal, 0, m)
  if (!cutToBent(bent)) return false
  for (let a = 0; a < 3; a++) {
    layBox[a] -= eyeWorld[a]!
    layBox[3 + a] -= eyeWorld[a]!
  }
  return true
}

/** `layBox` cut to `bent` along x and z: whether any is left. */
function cutToBent(bent: Float64Array) {
  layBox[0] = Math.max(layBox[0]!, bent[0]!)
  layBox[2] = Math.max(layBox[2]!, bent[1]!)
  layBox[3] = Math.min(layBox[3]!, bent[2]!)
  layBox[5] = Math.min(layBox[5]!, bent[3]!)
  return layBox[0] <= layBox[3]! && layBox[2] <= layBox[5]!
}
/** The surfaces' views the laying reads and writes, set in place at each image. */
const layTargets = frameRecord({
  base: undefined as unknown as GPUTextureView,
  normal: undefined as unknown as GPUTextureView,
  depth: undefined as unknown as GPUTextureView,
  flags: undefined as unknown as GPUTextureView,
})

/**
 * The fine grass of the `sown` varieties of `view` laid where `field` bends it (`encodeGrassLay`),
 * over the surfaces' `base` and `normal`: none where the field holds no push, the pass's program
 * still compiles, or no variety lays any.
 */
function layVarieties(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  view: BladesView,
  field: ReturnType<typeof ensurePushField>,
  sown: number,
  targets: GrassLayTargets,
  size: readonly [number, number],
) {
  if (!(field.bound > 0)) return
  const pipeline = grassLayProgram(device).get()
  if (!pipeline) return
  invertMatrix4(clipToEye, worldToClip)
  layReach(layBent, field.bent)
  layFrame.size = size
  let count = 0
  for (let k = 0; k < sown; k++) {
    const entry = shadowSown[k]!.entry,
      variety = view.drawn[k]!
    if (!laysGrass(entry)) continue
    const frame = terrainFrame(view, entry.land)
    if (!bentOver(entry, frame.inverse, layBent)) continue
    if (!writeGrassLay(variety, entry.variety, layFrame, frame, layBox, entry.land.material))
      continue
    laid[count++] = variety
  }
  encodeGrassLay(device, encoder, pipeline, field, laid, count, targets, size)
  for (let k = 0; k < count; k++) laid[k] = undefined as unknown as VarietyView
}

/** What each variety sown at an image casts its shadows from (`noteBladeShadows`), a record a
 *  rank written in place, and the wind's buffer and push field the image read: let go with the
 *  image's scratch (`forgetImage`). */
const shadowSown: { -readonly [K in keyof BladeShadowSown]: BladeShadowSown[K] }[] = frameRecord([])
const shadowImage = frameRecord({
  wind: undefined as unknown as GPUBuffer,
  field: undefined as unknown as ReturnType<typeof ensurePushField>,
})
/** The terrain's lowest and highest ground under a sown variety, in its local metres. */
const groundOfSown = (sown: BladeShadowSown) => groundRange(sown.entry.samples)

const NO_RANGES = [0, 0, 0, 0] as const

/** What the image's scratch named of the view let go: no session closed is held by it. */
function forgetImage() {
  seedTargets.ground = undefined as unknown as GroundClipmap
  seedTargets.depth = undefined as unknown as HizDepth
  seedTargets.albedo = undefined as unknown as GPUTextureView
  seedTargets.underside = undefined
  shadowImage.wind = undefined as unknown as GPUBuffer
  shadowImage.field = undefined as unknown as typeof shadowImage.field
  for (let k = 0; k < shadowSown.length; k++) {
    const sown = shadowSown[k]!
    sown.entry = undefined as unknown as GrassBladesEntry
    sown.values = undefined as unknown as BladeShadowSown['values']
    sown.draw = undefined as unknown as GPUBuffer
    sown.ground = undefined as unknown as GroundClipmap
    sown.underside = undefined
  }
  drawFrame.space = undefined as unknown as BladeSpace
  seedView.axes = undefined
  layFrame.size = undefined as unknown as readonly [number, number]
  layTargets.base =
    layTargets.normal =
    layTargets.depth =
    layTargets.flags =
      undefined as unknown as GPUTextureView
  drawFrame.ranges = NO_RANGES
  for (let k = 0; k < targets.length; k++) targets[k] = undefined as unknown as GPUTextureView
}

/** What the varieties on `data` read of its maps of the objects' undersides at this image of
 *  `view`, cleared at its first ask of the image. */
function undersideReadsOf(view: BladesView, data: TerrainSamples) {
  let reads = view.undersides.get(data)
  if (!reads)
    view.undersides.set(data, (reads = { stamp: -1, auto: false, clear: false, swept: -1 }))
  if (reads.stamp !== view.stamp) {
    reads.stamp = view.stamp
    reads.auto = reads.clear = false
  }
  return reads
}

/** The maps of the objects' undersides of each terrain of `store` that no variety on it read at
 *  this image of `view` let go (`releaseUndersideMapsUnread`): a variety whose set lost its last
 *  object, or that clears by the other set now (`clearUnderObjects`), keeps no map it left.
 *  Allocates nothing where none goes. */
function sweepUndersides(gpu: { viewKey?: object }, view: BladesView, store: GrassBladesStore) {
  for (let k = 0; k < store.entries.length; k++) {
    const data = store.entries[k]!.samples,
      reads = view.undersides.get(data)
    if (!reads || reads.swept === view.stamp) continue
    reads.swept = view.stamp
    const now = reads.stamp === view.stamp
    releaseUndersideMapsUnread(data, gpu, now && reads.auto, now && reads.clear)
  }
}

/** `entry` sown into its lists for the view at this image (`seedView`, `seedTargets` hold what
 *  every variety reads of it), its uniform written: whether it is drawn — its seeding ran
 *  (`encodeBladeSeed`), its values some (`bladeSeedValues`), its terrain a frame blades can stand
 *  in. */
function sowVariety(
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  gpu: { viewKey?: object },
  view: BladesView,
  variety: VarietyView,
  entry: GrassBladesEntry,
  density: number,
  objects: UndersideObjects,
) {
  const blades = entry.variety
  const frame = terrainFrame(view, entry.land)
  if (!frame.holds) return false
  const { space } = frame
  aimTerrain(frame)
  const data = entry.samples
  // The undersides of the objects that clear this variety's blades, about the eye: those of auto
  // too where it clears under objects, the `clear` ones alone else; no map where none stands.
  const set = blades.clearUnderObjects ? objects.auto : objects.clear,
    clears = set.shapes.length > 0
  seedView.underside = clears
  if (clears) {
    const reads = undersideReadsOf(view, data)
    if (blades.clearUnderObjects) reads.auto = true
    else reads.clear = true
  }
  // The eye's height over the ground drawn under it, on its quad's triangles, written in place: a
  // height handed back would be boxed.
  localHeightInto(groundMet, data, eyeLocal)
  seedView.lift = ((eyeLocal[1] - groundMet[0]!) * space.scale[1]!) / space.across
  // The blades' seen width read in the world's frame, as the raster draws them (`bladeToEye`).
  seedView.axes = space.axes
  const values = bladeSeedValues(
    localOf(variety, entry, space),
    blades.enableDensityScaling ? density : 1,
    variety.seed,
    seedView,
    groundRange(data),
    bladeSeedValuesOf(gpu, entry),
  )
  if (!values) return false
  seedTargets.underside = clears ? undersideOf(device, gpu, view, entry, frame, set) : undefined
  const ground = groundOf(device, gpu, view, entry)
  const lists = ensureBladeLists(device, gpu, entry)
  seedTargets.ground = ground
  if (!encodeBladeSeed(device, encoder, lists, values, seedTargets)) return false
  variety.lists = lists
  variety.ground = ground
  // Its farthest blades drawn as cards where it was sown so (`bladeDrawArgs`), never else.
  variety.tufts = (values.flags & BLADE_CARDS) !== 0
  drawFrame.ranges = values.ranges
  drawFrame.space = space
  writeBladeDraw(variety.uniform.words.f, variety.uniform.words.u, blades, drawFrame)
  variety.uniform.send()
  return true
}

/** The eye in the local metres of the terrain of `frame` (`eyeLocal`), those metres relative to the
 *  eye to clip (`localToClip`), and its forward in them (`seedForward`). */
function aimTerrain(frame: TerrainFrame) {
  const { space, inverse } = frame
  // The eye in the terrain's local metres.
  const e = eyeWorld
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
}

/** The map of the undersides of the objects of `set` that clear `entry`'s blades, followed about
 *  the eye on the terrain's `frame` of this image.
 *
 *  The map made for a variety sown alone — held with its terrain (`view.terrains`) —, let go once
 *  no variety reads it (`sweepUndersides`). */
function undersideOf(
  device: GPUDevice,
  gpu: { viewKey?: object },
  view: BladesView,
  entry: GrassBladesEntry,
  frame: TerrainFrame,
  set: UndersideObjects['auto'],
) {
  const map = ensureUndersideMap(device, entry.samples, gpu, entry.variety.clearUnderObjects)
  // One map a terrain and a set, whichever varieties read it: followed once an image of the view
  // (its budget spent once), on the terrain's frame of this image.
  const version = entry.land._worldVersion
  followUnderside(map, eyeLocal, set, frame, version, UNDERSIDE_BUDGET_MS, view.stamp)
  if (undersidePending(map)) view.undersidesPending = true
  return map
}

/** The ground's clipmap `entry`'s blades stand on, held with its terrain (`view.terrains`),
 *  following its writes and the eye. */
function groundOf(
  device: GPUDevice,
  gpu: { viewKey?: object },
  view: BladesView,
  entry: GrassBladesEntry,
) {
  const data = entry.samples
  const held = families.terrain.get()?.heldStateOf(entry.land)?.held
  const ground: GroundClipmap = ensureGroundClipmap(
    device,
    data,
    entry.layer,
    gpu,
    entry.variety.blades.heightLayer,
    held,
  )
  view.terrains.add(data)
  followWrites(ground)
  followEyeAt(ground, eyeLocal)
  return ground
}

/** Whether a quiet view is drawn again for the blades (`PassSlotCode.drawsAgain`): what it sowed
 *  moved by itself at its last image (`bladesMoveBySelf`), its push field lives — a wake gathering
 *  its seconds too (`PushField.live`) —, a map of the objects' undersides it
 *  reads is not drawn whole yet, the world's wind blew since its last image, which another view
 *  drew (`windRoseSince`), or a pusher came into its field's reach, left it or moved since that
 *  image (`pushersMovedSince`): a node or a body walking into the grass of a still view. Read at
 *  every frame of a held view: allocates nothing. */
export function bladesMoving(rt: WebgpuPagesRuntime) {
  const store = drawnGrassBlades(rt),
    view = views.get(rt.gpu)
  if (!store || !view) return false
  return (
    view.movesBySelf ||
    view.undersidesPending ||
    (view.sown && (view.pushing || windRoseSince(store, view) || pushersMoved(store, view)))
  )
}

/** Whether a pusher of the world's blades `store` came, left or moved about `view`'s eye since its
 *  last image (`pushersMovedSince`), its sources read now: a physics started or stopped since is
 *  the one that runs now. */
function pushersMoved(store: GrassBladesStore, view: BladesView) {
  const { pushers } = view
  store.pushers?.(pushers.sources)
  followGroundTop(view)
  return pushersMovedSince(pushers.list, pushers.count, pushers.eye, pushers.sources)
}

/** Whether the world's wind of `store` moved blades since `view`'s last image: another view drew
 *  images of the world since — the view's own wind (`BladesView.wind`) then left behind —, and the
 *  world's wind now is not the view's, the air blowing in either (`windDiffers`): the blades the
 *  view sowed are bent anew, however many images it skipped and whatever the world's last advance
 *  did. */
function windRoseSince(store: GrassBladesStore, view: BladesView) {
  const held = winds.get(store),
    now = WIND.at.now
  return (
    !!held && held.stamp !== view.wind.stamp && windDiffers(held.words, now, view.wind.words, now)
  )
}

/** @internal The ground's height in the world under world `(x, z)` the pushers of the view of `gpu`
 *  are met by (`PusherSources.groundAt`): what a test reads. */
export const bladesGroundAt = (gpu: { viewKey?: object }, x: number, z: number) =>
  views.get(gpu)?.pushers.sources.groundAt?.(x, z)

/** @internal How many terrains the view of `gpu` keeps the undersides' reads of
 *  (`BladesView.undersides`): what a test reads. */
export const bladesUndersideReadsOf = (gpu: { viewKey?: object }) =>
  views.get(gpu)?.undersides.size ?? 0

/** @internal The terrain's axes the seeding's view names (`BladeSeedView.axes`): none between two
 *  images, as `forgetImage` leaves it — what a test reads. */
export const bladesSeedAxes = () => seedView.axes

/** @internal The wind words the view of `gpu` bends its blades by (`BladesView.wind`): what a test
 *  reads. */
export const bladesViewWindOf = (gpu: { viewKey?: object }) => views.get(gpu)?.wind.words

/** Whether the blades the view sowed at its image moved by themselves (`PassSlotCode.movesBySelf`):
 *  its wind moved them since its last image, or its push field moves; none where it sowed none,
 *  whatever the wind does elsewhere. A map of the undersides drawn a budget an image is no motion
 *  of theirs: a still image converges while it fills. */
export function bladesMoveBySelf(rt: WebgpuPagesRuntime) {
  return !!drawnGrassBlades(rt) && !!views.get(rt.gpu)?.movesBySelf
}

/** Whether a variety of the world's blades is sown with tufts (`tuftCards`): their pipelines are
 *  asked then alone (`askBladeDrawPrograms`). Counted, not iterated: allocates nothing. */
export function bladesWantTufts(rt: Pick<WebgpuPagesRuntime, 'context'>) {
  const entries = drawnGrassBlades(rt)?.entries
  if (!entries) return false
  for (let k = 0; k < entries.length; k++) if (entries[k]!.variety.tuftCards) return true
  return false
}

/** Everything the view of `gpu` holds of the blades given back (`PassSlotCode.releaseView`): its
 *  draws, its lists, its clipmaps, its objects' undersides, its shadows and its push field. Whether it held
 *  any. */
export function releaseBladesOfView(gpu: { viewKey?: object }) {
  let held = views.release(gpu)
  held = releaseBladeListsView(gpu) || held
  held = releaseGroundClipmapView(gpu) || held
  held = releaseUndersideView(gpu) || held
  held = releaseBladeShadowFrameView(gpu) || held
  return releasePushFieldView(gpu) || held
}

/** Everything the session `rt` holds of the blades given back (`PassSlotCode.release`): every
 *  view's (`releaseBladesOfView`), the worlds' winds written on its device (`windBuffers`) and its
 *  shadows' pages' dispatch (`releaseBladeShadowDispatch`). Whether it held any. */
export function releaseBladesOfSession(rt: WebgpuPagesRuntime) {
  const device = rt.gpu.device
  let held = releaseEveryView(rt, releaseBladesOfView)
  if (device) held = releaseBladeShadowDispatch(device) || held
  const buffers = device && windBuffers.known(device)
  if (!buffers) return held
  windBuffers.forget(device)
  for (const [wind, { buffer }] of buffers) retireWind(device, wind, buffer)
  return buffers.size > 0 || held
}
