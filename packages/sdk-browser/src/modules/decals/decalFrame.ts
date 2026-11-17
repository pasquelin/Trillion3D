import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { length2, writeVector3 } from '../../../../math/src/vector/vector.ts'
import type { ResolvedDecal } from '../../../../sdk-core/src/scene/decal/contracts.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import type { Texture as GraphTexture } from '../../../../sdk-core/src/world/texture/texture.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import { renderMipBias } from '../../frame/backend/state/renderScale.ts'
import { joinTexture } from '../../lighting/lightPattern/maps.ts'
import { SURFACE_COLOUR_LAYERS } from '../../materials/surface/surfaceOutputs.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { decalScreenExtent, decalToWorld } from './decalBox.ts'
import {
  createDecalGpu,
  EMITTED,
  LAID,
  LAID_EMITTED,
  NO_STAGE,
  NOTHING,
  type DecalDraw,
  type DecalGpu,
  type DecalMap,
  type DecalStage,
} from './decalGpu.ts'
import { decalProgramOf, type DecalProgram } from './decalProgram.ts'
import { isRefusal } from '../../materials/graph/kept.ts'
import { compilerAbsent } from '../../materials/graph/graphCompiler.ts'
import { DECAL_GIVEN, DECAL_VIEW } from './decalWgsl.ts'
import { clockMoves } from '../../materials/graph/clocks.ts'
import { viewState } from '../../frame/backend/state/viewState.ts'
import { releaseEveryView } from '../../frame/backend/state/view.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { letGoAll } from '../../../../math/src/sequence/lists.ts'
import { drawnDecals } from './wanted.ts'

/**
 * THE DECALS IN THE FRAME (`../../../../sdk-core/src/scene/decal/contracts.ts`): once the opaque
 * resolve has written the surfaces and before anything reads them (`encodeDecals`), each decal of
 * the scene the view's frustum holds is laid over them, in the order of its `sortOrder`; once they
 * are lit, the emissions are added to the lit image (`encodeDecalEmission`). A decal outside the
 * frustum costs a test of its eight corners; a scene without decals costs nothing. A decal whose
 * program compiles is left out, its landing drawing the view again (`DecalGpu.swapped`); one whose
 * texture has not joined the colour atlas leaves the image to be drawn again; one in view whose
 * graph reads a clock asks the next hold to draw it again where that clock
 * moved since the view's last image (`decalsWaiting`). A view whose resolve paints a diagnostic
 * draws none. A program no decal of the scene wears any more is let go, its pipelines with it.
 * Behind the decals' row of the pass slots (`./engine.ts`, `./decalCode.ts`): while the decals
 * module is off none is laid nor asked (`drawnDecals`), and its stop gives back all a session holds
 * of them (`releaseDecals`).
 */

/** How a texture of a decal the colour atlas refused is named (`engineDiagnostic`). */
const DECAL_TEXTURE_REFUSAL = {
  code: 'decal-texture-refused',
  message: 'A texture of a decal graph was refused',
}

/** The decals' GPU state of each device, by the store it draws. */
const states = new WeakMap<GPUDevice, WeakMap<object, DecalGpu>>()

/** A draw an image writes in place (`image.draws`). */
type HeldDraw = { -readonly [K in keyof DecalDraw]: DecalDraw[K] }

/** What an image of the decals writes in place (`frameRecord`), so it makes no garbage: the scene
 *  every draw reads, the colour atlas's resources a textured graph binds, the colour atlas's slots
 *  its graphs' textures are read at, the textures the graph of the decal under way reads
 *  (`Slots.current`), one draw a decal, the draws laid and those that add an emission — kept for
 *  `encodeDecalEmission` of the session `emitter`, both points of one image's encode
 *  (`surfaceLighting.ts`). */
const image = frameRecord({
  scene: { depth: undefined as unknown as GPUTextureView, size: [0, 0] as [number, number] },
  maps: [] as DecalMap[],
  layers: undefined as ReadonlyMap<Texture, number> | undefined,
  textures: [] as GraphTexture[],
  draws: [] as HeldDraw[],
  laid: [] as DecalDraw[],
  lit: [] as DecalDraw[],
  emitter: undefined as WebgpuPagesRuntime | undefined,
})

/** The slot of `texture` in the colour atlas of the image under way (`image.layers`). */
const slotOf = (texture: Texture) => image.layers!.get(texture)

/** What an image left of its decals for the next hold (`decalsWaiting`): whether a decal waits for
 *  its textures — undrawn, or not read at full detail —, and the clocks the graphs of those in view read
 *  (`timeReadOf`), 0 for none. */
interface Left {
  waiting: boolean
  animated: number
}
/** What each view's last image left of its decals (`viewState`): its own, which a view drawn beside
 *  it never overwrites; made at the first image of the view that holds decals, reset in place at
 *  each. */
const left = viewState<Left>(() => {})
/** The views of the surfaces' base and normal layers, by their texture. */
const layerViews = new WeakMap<GPUTexture, readonly [GPUTextureView, GPUTextureView]>()

const toWorld = new Float64Array(16),
  toUnit = new Float64Array(16),
  inverseViewProj = new Float64Array(16)

/** Whether a decal of the last image waits for its textures, or one in view reads a clock that moved
 *  since the view's last image (`clockMoves`: not a paused world's, nor while a reference stands
 *  them), asked by the hold itself: the image is drawn again, never held. A decal whose program
 *  compiles waits for none of it: its landing tells the gate (`DecalGpu.swapped`). */
export function decalsWaiting(rt: WebgpuPagesRuntime) {
  const last = left.get(rt.gpu)
  return !!last && (last.waiting || clockMoves(rt, last.animated))
}

/** The view's record of its decals (`left`), made at its first image that holds decals. */
function leftOf(rt: WebgpuPagesRuntime) {
  let last = left.get(rt.gpu)
  if (!last) left.set(rt.gpu, (last = { waiting: false, animated: 0 }))
  return last
}

/** `last` told a decal waits: none is drawn of it this image. */
const wait = (last: Left) => void (last.waiting = true)

function gpuOf(device: GPUDevice, store: object) {
  let byStore = states.get(device)
  if (!byStore) states.set(device, (byStore = new WeakMap()))
  let gpu = byStore.get(store)
  if (!gpu) byStore.set(store, (gpu = createDecalGpu(device)))
  return gpu
}

function layersOf(colours: GPUTexture) {
  let views = layerViews.get(colours)
  if (!views) {
    const layer = (at: number) =>
      colours.createView({ dimension: '2d', baseArrayLayer: at, arrayLayerCount: 1 })
    views = [layer(SURFACE_COLOUR_LAYERS.base), layer(SURFACE_COLOUR_LAYERS.normal)]
    layerViews.set(colours, views)
  }
  return views
}

/** The view's uniform: the view-projection and its inverse, the eye, the camera's homogeneous
 *  point, the drawn size, the clocks, the pre-exposure and the level offset. */
function writeView(rt: WebgpuPagesRuntime, gpu: DecalGpu, cam: EngineCamera) {
  const f = gpu.view.words.f
  const size = rt.gpu.targetSize,
    width = size[0],
    height = size[1]
  invertMatrix4(inverseViewProj, viewProj)
  f.set(viewProj, DECAL_VIEW.viewProj)
  f.set(inverseViewProj, DECAL_VIEW.inverseViewProj)
  writeVector3(f, DECAL_VIEW.eye, cam.eye[0], cam.eye[1], cam.eye[2])
  f[DECAL_VIEW.eye + 3] = 1
  f.set(cam.viewPoint, DECAL_VIEW.toward)
  writeVector3(f, DECAL_VIEW.viewport, width, height, 1 / width)
  f[DECAL_VIEW.viewport + 3] = 1 / height
  const clocks = rt.run.graphClocks
  writeVector3(f, DECAL_VIEW.clock, clocks.time, clocks.realTime, preExposureOf(rt).now)
  f[DECAL_VIEW.clock + 3] = renderMipBias(rt)
  gpu.view.send()
}

/** Whether the textures `graph` reads are in the colour atlas and read at the detail `pixels` of
 *  the screen show of them: each joins the atlas at its first ask, its tiles asked beside. */
function texturesWarm(rt: WebgpuPagesRuntime, textures: readonly Texture[], pixels: number) {
  let warm = true
  for (let at = 0; at < textures.length; at++) {
    const texture = textures[at]
    const place = rt.vis.mapLayer.get(texture)
    if (place === undefined) {
      joinTexture(rt, texture, DECAL_TEXTURE_REFUSAL)
      warm = false
      continue
    }
    const m = texture.transform
    const shown = pixels * Math.max(1, length2(m[0], m[1]), length2(m[3], m[4]))
    warm = (rt.vis.textures?.warm('color', place, shown, rt.run.frame) ?? false) && warm
  }
  return warm
}

/** The colour atlas's pools, page table and sampler, at the decal pass's bindings, written in place
 *  once an image (`image.maps`); none while the atlas or its sampler is not made. */
function mapsOf(rt: WebgpuPagesRuntime): readonly DecalMap[] | undefined {
  const atlas = rt.vis.textures?.color,
    sampler = rt.vis.mapsSampler
  if (!atlas || !sampler) return undefined
  // Written in place, cut to its count: emptied by `length = 0`, it gave its store back and the
  // next write made one, at each image.
  const { maps } = image,
    { views } = atlas
  let n = 0
  for (; n < views.length; n++) maps[n] = views[n]
  maps[n++] = atlas.pages.buffer
  maps[n++] = sampler
  if (maps.length !== n) maps.length = n
  return maps
}

/** Whether a decal lays something over the surfaces: a write mask that is not empty
 *  (`decalMasks`). */
const lays = ({ writes }: DecalProgram) =>
  writes.base || writes.metal || writes.normal || writes.rough

/** Whether a decal adds an emission: its graph wires one, or it is plain and not black. */
const emits = (program: DecalProgram, decal: ResolvedDecal) =>
  program.writes.emissive &&
  (!!program.graph || decal.emissive[0] > 0 || decal.emissive[1] > 0 || decal.emissive[2] > 0)

/** The stages `decal` draws: the fade and the lay where it lays something, the emission where it
 *  adds one — lists held once (`LAID`, `EMITTED`). */
function stagesOf(program: DecalProgram, decal: ResolvedDecal): readonly DecalStage[] {
  const emitted = emits(program, decal)
  if (lays(program)) return emitted ? LAID_EMITTED : LAID
  return emitted ? EMITTED : NO_STAGE
}

/** A store's decals at one revision, walked once (`walkOf`): in the order of their `sortOrder`, the
 *  program each wears — none for a graph refused, or waiting for the material graph's compiler
 *  (`waits`) —, the shape of each one's graph it was made of (`NO_GRAPH` for none), their ids, the
 *  keys of the programs they wear, and whether the programs were asked (`askDecalPrograms`) and the
 *  others let go (`encodeDecals`). */
interface Walk {
  readonly revision: number
  readonly decals: readonly ResolvedDecal[]
  readonly programs: readonly (DecalProgram | undefined)[]
  readonly shapes: readonly number[]
  readonly alive: ReadonlySet<string>
  readonly worn: ReadonlySet<string>
  readonly waits: boolean
  asked: boolean
  kept: boolean
}

/** The walk of each decal GPU's store (`walkOf`). */
const walks = new WeakMap<DecalGpu, Walk>()

const bySortOrder = (a: ResolvedDecal, b: ResolvedDecal) => a.sortOrder - b.sortOrder

/** The shape a walk holds of a decal that wears no graph: a graph's shape is never negative. */
const NO_GRAPH = -1

/** Whether each decal of `walk` wears a graph of the shape its program was made of: a graph written
 *  in place — a node added, an output wired, a material part it calls rewritten — moves its
 *  shape and not the store's revision (`sameGraphedObject`). */
function shapesHeld(walk: Walk) {
  const { decals, shapes } = walk
  for (let at = 0; at < decals.length; at++)
    if ((decals[at].graph?.shape ?? NO_GRAPH) !== shapes[at]) return false
  return true
}

/** The walk of `store` for `gpu`, made once a revision of the store and the shapes of its graphs —
 *  and once more where a graph waited for the material graph's compiler, as it arrives: an entry or
 *  an image compares the shape of each decal's graph, and walks no decal until one of them or the
 *  store moves. Made again, the image's draws past its decals are let go (`image.draws`): each
 *  names a uniform and a program the store may have let go. */
function walkOf(gpu: DecalGpu, store: NonNullable<ReturnType<typeof drawnDecals>>): Walk {
  const held = walks.get(gpu)
  if (
    held?.revision === store.revision &&
    !(held.waits && !compilerAbsent()) &&
    shapesHeld(held)
  )
    return held
  const decals = [...store.values].sort(bySortOrder),
    programs: (DecalProgram | undefined)[] = [],
    shapes: number[] = [],
    alive = new Set<string>(),
    worn = new Set<string>()
  let waits = false
  for (const decal of decals) {
    const made = decalProgramOf(decal)
    // None for a graph alone, while the compiler is absent (`compileKept`).
    if (!made) waits = true
    const program = made && !isRefusal(made) ? made : undefined
    programs.push(program)
    shapes.push(decal.graph?.shape ?? NO_GRAPH)
    alive.add(decal.id)
    if (program) worn.add(program.key)
  }
  const walk: Walk = {
    ...{ revision: store.revision, decals, programs, shapes, alive, worn, waits },
    ...{ asked: false, kept: false },
  }
  if (image.draws.length > decals.length) image.draws.length = decals.length
  walks.set(gpu, walk)
  return walk
}

/**
 * At prepare and each frame's entry where the view lights its surfaces and the decals module runs
 * (`PassSlotCode.ask`): the programs of every decal of the scene, for the stages each draws
 * (`stagesOf`), compiled off the frame — keyed by the store, never by the frustum, so the image a
 * decal first comes into view in finds them made. Known ahead (`DecalGpu.ahead`): the session's
 * first image waits for them; after it they are started, no frame held, and a decal in view whose
 * program has not landed is left out of the image until it does (`DecalGpu.swapped`). Asked once a
 * walk of the store (`walkOf`): an ask again of one asked starts nothing, so an entry walks no decal
 * until the store or the shape of a graph moves.
 */
export function askDecalPrograms(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const store = drawnDecals(rt)
  if (!store?.count || !drawsLit(rt.run.diagnostic)) return
  const gpu = gpuOf(device, store)
  const walk = walkOf(gpu, store)
  if (walk.asked) return
  walk.asked = true
  for (let at = 0; at < walk.decals.length; at++) {
    const program = walk.programs[at]
    if (program) gpu.ahead(program, stagesOf(program, walk.decals[at]))
  }
}

/** The uniform of `decal`, written: its box, its plain values and its graph's. False while a
 *  texture of its graph has no place in the atlas. */
function writeGiven(rt: WebgpuPagesRuntime, draw: DecalDraw, decal: ResolvedDecal) {
  const { f, u } = draw.given.words
  f.set(toWorld, DECAL_GIVEN.toWorld)
  f.set(toUnit, DECAL_GIVEN.toUnit)
  f.set(decal.color, DECAL_GIVEN.colour)
  f[DECAL_GIVEN.colour + 3] = decal.opacity
  f.set(decal.emissive, DECAL_GIVEN.emissive)
  f[DECAL_GIVEN.emissive + 3] = 0
  const graph = draw.program.graph
  image.layers = rt.vis.mapLayer
  const filled =
    !graph ||
    graph.slots.fill(
      decal.graph as MaterialGraph,
      u.buffer as ArrayBuffer,
      DECAL_GIVEN.words * 4,
      slotOf,
    )
  if (filled) draw.given.send()
  return filled
}

/** A graph that reads no texture. */
const NO_TEXTURE: readonly Texture[] = []

/** The draw of `decal`, the `at`th of the image, which wears `program`, written in place
 *  (`image.draws`): none where it is outside the view, refused, or not ready; `maps` the colour
 *  atlas's resources of the image, `last` hears what waits and the clocks its graph reads. */
function drawOf(
  rt: WebgpuPagesRuntime,
  gpu: DecalGpu,
  decal: ResolvedDecal,
  program: DecalProgram | undefined,
  at: number,
  maps: readonly DecalMap[] | undefined,
  last: Left,
): DecalDraw | undefined {
  if (!program) return undefined
  decalToWorld(toWorld, decal.matrix, decal.boundsMin, decal.boundsMax)
  const pixels = decalScreenExtent(viewProj, toWorld, rt.gpu.targetSize[0], rt.gpu.targetSize[1])
  if (!pixels) return undefined
  invertMatrix4(toUnit, toWorld)
  // The clocks its graph reads, which the next hold asks whether they moved (`decalsWaiting`).
  last.animated |= program.animated
  // Compiling: left out of the image, no frame held, its landing drawing the view again.
  if (!gpu.swapped(program, stagesOf(program, decal), rt.run.gate)) return undefined
  const graph = program.graph
  const textures = graph
    ? graph.slots.current(decal.graph as MaterialGraph, image.textures)
    : NO_TEXTURE
  if (!texturesWarm(rt, textures, pixels)) wait(last)
  if (program.textured && !maps) return wait(last)
  const given = gpu.given(decal.id, program.bytes)
  const draw = (image.draws[at] ??= { program, given, maps })
  draw.program = program
  draw.given = given
  draw.maps = program.textured ? maps : undefined
  return writeGiven(rt, draw, decal) ? draw : wait(last)
}

/**
 * Lays the scene's decals over the surfaces the opaque resolve wrote, before anything reads them:
 * returns the draws encoded. Their emissions are kept for `encodeDecalEmission`.
 */
export function encodeDecals(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  // None while the module is off: the view's record reset, nothing laid.
  const store = drawnDecals(rt)
  const { laid, lit, scene } = image
  image.emitter = undefined
  // The view's record of its last image, reset: an image that draws no decal leaves nothing.
  const held = left.get(rt.gpu)
  if (held) {
    held.waiting = false
    held.animated = 0
  }
  const { surfaces, depthView } = rt.gpu
  // A scene that held decals and holds none lets their uniforms and programs go.
  if (store && !store.count) states.get(device)?.get(store)?.keep(NOTHING, NOTHING)
  if (!store?.count || !surfaces || !depthView || !drawsLit(rt.run.diagnostic)) {
    // Nothing laid: the lists cut once to nothing, as the decals went.
    if (laid.length) laid.length = 0
    if (lit.length) lit.length = 0
    return 0
  }
  const gpu = gpuOf(device, store)
  writeView(rt, gpu, cam)
  scene.depth = depthView
  scene.size[0] = rt.gpu.targetSize[0]
  scene.size[1] = rt.gpu.targetSize[1]
  const walk = walkOf(gpu, store)
  // Each decal's program, seen or not: one no decal wears any more is let go, once a walk.
  if (!walk.kept) gpu.keep(walk.alive, walk.worn)
  walk.kept = true
  const { decals, programs } = walk,
    maps = mapsOf(rt),
    last = leftOf(rt)
  // Both written in place, cut to their count: emptied by `length = 0`, each gave its store back
  // and the next write made one, at each image.
  let laying = 0,
    lighting = 0
  for (let at = 0; at < decals.length; at++) {
    const decal = decals[at],
      draw = drawOf(rt, gpu, decal, programs[at], at, maps, last)
    if (!draw) continue
    if (lays(draw.program)) laid[laying++] = draw
    if (emits(draw.program, decal)) lit[lighting++] = draw
  }
  if (laid.length !== laying) laid.length = laying
  if (lit.length !== lighting) lit.length = lighting
  // The last graph's textures, held no longer than the image, their store kept.
  letGoAll(image.textures)
  if (lit.length) image.emitter = rt
  if (!laid.length) return 0
  const layers = layersOf(surfaces.colours)
  return gpu.lay(encoder, layers[0], layers[1], scene, laid)
}

/** Adds the emissions of the decals `encodeDecals` laid this image to the lit image: returns the
 *  draws encoded. */
export function encodeDecalEmission(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const kept = image.emitter === rt,
    store = rt.context.sceneDecals
  if (kept) image.emitter = undefined
  if (!kept || !store || !rt.gpu.hdrView) return 0
  return gpuOf(device, store).emit(encoder, rt.gpu.hdrView, image.scene, image.lit)
}

/**
 * The decals module stopped (`PassSlotCode.release`): what the session `rt` holds of its decals
 * given back at once — its store's state on its device (`DecalGpu.release`: each decal's uniform
 * and group, the programs and their pipelines, the view's uniform, each buffer retired with the
 * image that may still name it), what the last image wrote of its decals in the record every
 * session's images share (`image`: its draws, their uniforms and programs, the colour atlas and its
 * slots, the depth, the session that emits) — rewritten by each image before it reads it, so no
 * other session's image is changed —, and each view's record of its last image —; made again by
 * the first image that draws a decal once it starts. Whether it held any.
 */
export function releaseDecals(rt: WebgpuPagesRuntime) {
  image.emitter = image.layers = undefined
  image.lit.length = image.laid.length = image.draws.length = image.maps.length = 0
  image.textures.length = 0
  image.scene.depth = undefined as unknown as GPUTextureView
  releaseEveryView(rt, left.release)
  const byStore = rt.gpu.device ? states.get(rt.gpu.device) : undefined
  const store = rt.context.sceneDecals
  const gpu = store && byStore?.get(store)
  if (!store || !byStore || !gpu) return false
  byStore.delete(store)
  gpu.release()
  return true
}
