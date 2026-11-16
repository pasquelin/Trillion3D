import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { length2 } from '../../../../math/src/vector/vector.ts'
import type { ResolvedDecal } from '../../../../sdk-core/src/scene/decal/contracts.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import { renderMipBias } from '../../frame/backend/state/renderScale.ts'
import { joinTexture } from '../../lighting/lightFunction/maps.ts'
import { SURFACE_COLOUR_LAYERS } from '../../materials/surface/surfaceOutputs.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { decalScreenExtent, decalToWorld } from './decalBox.ts'
import {
  createDecalGpu,
  NOTHING,
  type DecalDraw,
  type DecalGpu,
  type DecalScene,
  type DecalStage,
} from './decalGpu.ts'
import {
  decalMasks,
  decalProgramOf,
  usableDecalProgram,
  type DecalProgram,
} from './decalProgram.ts'
import { isRefusal } from '../../materials/graph/kept.ts'
import { compilerAbsent } from '../../materials/graph/graphCompiler.ts'
import { DECAL_GIVEN, DECAL_VIEW } from './decalWgsl.ts'
import { clockMoves } from '../../materials/graph/clocks.ts'
import { viewState } from '../../frame/backend/state/viewState.ts'
import { releaseEveryView } from '../../frame/backend/state/view.ts'
import { drawnDecals } from './wanted.ts'

/**
 * THE DECALS IN THE FRAME (`../../../sdk-core/src/scene/decal/contracts.ts`): once the opaque
 * resolve has written the surfaces and before anything reads them (`encodeDecals`), each decal of
 * the scene the view's frustum holds is laid over them, in the order of its `sortOrder`; once they
 * are lit, the emissions are added to the lit image (`encodeDecalEmission`). A decal outside the
 * frustum costs a test of its eight corners; a scene without decals costs nothing. A decal whose
 * program compiles or whose texture has not joined the colour atlas leaves the image to be drawn
 * again; one in view whose graph reads a clock asks the next hold to draw it again where that clock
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
/** The draws of each runtime's last image that add an emission, for `encodeDecalEmission`. */
const emitting = new WeakMap<object, { scene: DecalScene; draws: DecalDraw[] }>()
/** What an image left of its decals for the next hold (`decalsWaiting`): whether a decal waits —
 *  undrawn, or not read at full detail —, and the clocks the graphs of those in view read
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

/** Whether a decal of the last image waits for its program or its textures, or one in view reads a
 *  clock that moved since the view's last image (`clockMoves`: not a paused world's, nor while a
 *  reference stands them), asked by the hold itself: the image is drawn again, never held. */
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
  const [width, height] = rt.gpu.targetSize
  invertMatrix4(inverseViewProj, viewProj)
  f.set(viewProj, DECAL_VIEW.viewProj)
  f.set(inverseViewProj, DECAL_VIEW.inverseViewProj)
  f.set([cam.eye[0], cam.eye[1], cam.eye[2], 1], DECAL_VIEW.eye)
  f.set(cam.viewPoint, DECAL_VIEW.toward)
  f.set([width, height, 1 / width, 1 / height], DECAL_VIEW.viewport)
  const clocks = rt.run.graphClocks
  f.set([clocks.time, clocks.realTime, preExposureOf(rt).now, renderMipBias(rt)], DECAL_VIEW.clock)
  gpu.view.send()
}

/** Whether the textures `graph` reads are in the colour atlas and read at the detail `pixels` of
 *  the screen show of them: each joins the atlas at its first ask, its tiles asked beside. */
function texturesWarm(rt: WebgpuPagesRuntime, textures: readonly Texture[], pixels: number) {
  let warm = true
  for (const texture of textures) {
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

/** The colour atlas's pools, page table and sampler, at the decal pass's bindings. */
function mapsOf(rt: WebgpuPagesRuntime): GPUBindingResource[] | undefined {
  const atlas = rt.vis.textures?.color,
    sampler = rt.vis.mapsSampler
  if (!atlas || !sampler) return undefined
  return [...atlas.views, { buffer: atlas.pages.buffer }, sampler]
}

/** Whether a decal lays something over the surfaces: a write mask that is not empty. */
const lays = (program: DecalProgram) => decalMasks(program.writes).some((mask) => mask !== 0)

/** Whether a decal adds an emission: its graph wires one, or it is plain and not black. */
const emits = (program: DecalProgram, decal: ResolvedDecal) =>
  program.writes.emissive && (!!program.graph || decal.emissive.some((c) => c > 0))

/** The stages `decal` draws: the fade and the lay where it lays something, the emission where it
 *  adds one. */
const stagesOf = (program: DecalProgram, decal: ResolvedDecal): DecalStage[] => [
  ...(lays(program) ? (['fade', 'lay'] as const) : []),
  ...(emits(program, decal) ? (['emit'] as const) : []),
]

/** The revision of its store each decal GPU last asked the programs of (`askDecalPrograms`). */
const askedAt = new WeakMap<DecalGpu, number>()

/** The revision of its store whose walk found a graph waiting for the material graph's compiler, by
 *  decal GPU (`askDecalPrograms`): not walked again before it arrived. */
const waitingAt = new WeakMap<DecalGpu, number>()

/**
 * At prepare and each frame's entry where the view lights its surfaces and the decals module runs
 * (`PassSlotCode.ask`): the programs of every decal of the scene, for the stages each draws
 * (`stagesOf`), asked off the frame — keyed by the store, never by the frustum, so the image a
 * decal first comes into view in finds them made. The frames wait for them (`DecalGpu.ready`): a
 * decal's draw has no stand-in. Asked once a revision of the store (`askedAt`): an ask again of one
 * asked starts nothing, so an entry walks no decal until the store moves.
 */
export function askDecalPrograms(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const store = drawnDecals(rt)
  if (!store?.count || !drawsLit(rt.run.diagnostic)) return
  const gpu = gpuOf(device, store)
  if (askedAt.get(gpu) === store.revision) return
  // Walked at this revision, a graph waiting for the material graph's compiler: walked again once it
  // arrived, the others asked already — one ask of the compiler an entry meanwhile, no walk.
  if (waitingAt.get(gpu) === store.revision && compilerAbsent()) return
  let waits = false
  for (const decal of store.values) {
    const made = decalProgramOf(decal)
    // None for a graph alone, while the compiler is absent (`compileKept`).
    if (!made) waits = true
    else if (!isRefusal(made)) gpu.ready(made, stagesOf(made, decal))
  }
  if (waits) waitingAt.set(gpu, store.revision)
  else askedAt.set(gpu, store.revision)
}

/** The uniform of `decal`, written: its box, its plain values and its graph's. False while a
 *  texture of its graph has no place in the atlas. */
function writeGiven(rt: WebgpuPagesRuntime, draw: DecalDraw, decal: ResolvedDecal) {
  const { f, u } = draw.given.words
  f.set(toWorld, DECAL_GIVEN.toWorld)
  f.set(toUnit, DECAL_GIVEN.toUnit)
  f.set([...decal.color, decal.opacity], DECAL_GIVEN.colour)
  f.set([...decal.emissive, 0], DECAL_GIVEN.emissive)
  const graph = draw.program.graph
  const filled =
    !graph ||
    graph.slots.fill(
      decal.graph as MaterialGraph,
      u.buffer as ArrayBuffer,
      DECAL_GIVEN.words * 4,
      (t) => rt.vis.mapLayer.get(t),
    )
  if (filled) draw.given.send()
  return filled
}

/** The draw of `decal`, which wears `program`, this image, none where it is outside the view,
 *  refused, or not ready; `last` hears what waits and the clocks its graph reads. */
function drawOf(
  rt: WebgpuPagesRuntime,
  gpu: DecalGpu,
  decal: ResolvedDecal,
  program: DecalProgram | undefined,
  last: Left,
): DecalDraw | undefined {
  if (!program) return undefined
  decalToWorld(toWorld, decal.matrix, decal.boundsMin, decal.boundsMax)
  const pixels = decalScreenExtent(viewProj, toWorld, rt.gpu.targetSize[0], rt.gpu.targetSize[1])
  if (!pixels) return undefined
  invertMatrix4(toUnit, toWorld)
  // The clocks its graph reads, which the next hold asks whether they moved (`decalsWaiting`).
  last.animated |= program.animated
  if (!gpu.ready(program, stagesOf(program, decal))) return wait(last)
  const textures = program.graph ? program.graph.slots.current(decal.graph as MaterialGraph) : []
  if (!texturesWarm(rt, textures, pixels)) wait(last)
  const maps = program.textured ? mapsOf(rt) : undefined
  if (program.textured && !maps) return wait(last)
  const draw: DecalDraw = { program, given: gpu.given(decal.id, program.bytes), maps }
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
  emitting.delete(rt)
  // The view's record of its last image, reset: an image that draws no decal leaves nothing.
  const held = left.get(rt.gpu)
  if (held) {
    held.waiting = false
    held.animated = 0
  }
  const { surfaces, depthView } = rt.gpu
  // A scene that held decals and holds none lets their uniforms and programs go.
  if (store && !store.count) states.get(device)?.get(store)?.keep(NOTHING, NOTHING)
  if (!store?.count || !surfaces || !depthView || !drawsLit(rt.run.diagnostic)) return 0
  const gpu = gpuOf(device, store)
  writeView(rt, gpu, cam)
  const scene: DecalScene = { depth: depthView, size: [rt.gpu.targetSize[0], rt.gpu.targetSize[1]] }
  const decals = [...store.values].sort((a, b) => a.sortOrder - b.sortOrder)
  // Each decal's program, seen or not: one no decal wears any more is let go.
  const programs = decals.map(usableDecalProgram)
  const worn = new Set<string>()
  for (const program of programs) if (program) worn.add(program.key)
  gpu.keep(new Set(decals.map((decal) => decal.id)), worn)
  const laid: DecalDraw[] = [],
    lit: DecalDraw[] = [],
    last = leftOf(rt)
  for (const [at, decal] of decals.entries()) {
    const draw = drawOf(rt, gpu, decal, programs[at], last)
    if (!draw) continue
    if (lays(draw.program)) laid.push(draw)
    if (emits(draw.program, decal)) lit.push(draw)
  }
  if (lit.length) emitting.set(rt, { scene, draws: lit })
  if (!laid.length) return 0
  const [base, normal] = layersOf(surfaces.colours)
  return gpu.lay(encoder, base, normal, scene, laid)
}

/** Adds the emissions of the decals `encodeDecals` laid this image to the lit image: returns the
 *  draws encoded. */
export function encodeDecalEmission(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
) {
  const held = emitting.get(rt),
    store = rt.context.sceneDecals
  emitting.delete(rt)
  if (!held || !store || !rt.gpu.hdrView) return 0
  return gpuOf(device, store).emit(encoder, rt.gpu.hdrView, held.scene, held.draws)
}

/**
 * The decals module stopped (`PassSlotCode.release`): what the session `rt` holds of its decals
 * given back at once — its store's state on its device (`DecalGpu.release`: each decal's uniform
 * and group, the programs and their pipelines, the view's uniform, each buffer retired with the
 * image that may still name it), the emissions kept for the image under way, and each view's
 * record of its last image —; made again by the first image that draws a decal once it starts.
 * Whether it held any.
 */
export function releaseDecals(rt: WebgpuPagesRuntime) {
  emitting.delete(rt)
  releaseEveryView(rt, left.release)
  const byStore = rt.gpu.device ? states.get(rt.gpu.device) : undefined
  const store = rt.context.sceneDecals
  const gpu = store && byStore?.get(store)
  if (!store || !byStore || !gpu) return false
  byStore.delete(store)
  gpu.release()
  return true
}
