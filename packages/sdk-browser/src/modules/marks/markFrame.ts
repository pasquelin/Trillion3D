import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { writeVector3 } from '../../../../math/src/vector/vector.ts'
import { readMarksSetting } from '../../../../sdk-core/src/contracts/marksOptions.ts'
import {
  MARK_NODE,
  MARK_NODE_WORDS,
  RING_FADE_SHARE,
} from '../../../../sdk-core/src/modules/marks/ring/markLayout.ts'
import {
  markTime,
  releaseMarks,
  type MarkStore,
} from '../../../../sdk-core/src/modules/marks/ring/markStore.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import { frameRecord } from '../../frame/frameRecord.ts'
import { clockMoves, WORLD_TIME } from '../../materials/graph/clocks.ts'
import { SURFACE_COLOUR_LAYERS, SURFACE_WORDS } from '../../materials/surface/surfaceOutputs.ts'
import { drawsLit } from '../../visibility/shader/shadeMode.ts'
import { createMarkGpu, type MarkGpu } from './markGpu.ts'
import { MARK_VIEW } from './markWgsl.ts'
import { drawnMarks } from './wanted.ts'

/**
 * THE TYRE MARKS IN THE FRAME (`../../../../sdk-core/src/modules/marks/`): once the opaque resolve
 * has written the surfaces and the decals lie on them, before anything reads them (`encodeMarks`),
 * every segment of the world's ring and the head of every strip under way are laid over them in one
 * instanced draw — the nodes laid since the last image sent first, the heads written again under
 * the wheels as drawn. A world whose every node is past its lifetime and whose wheels mark nothing
 * now draws none; a view whose resolve paints a diagnostic draws none; while the program compiles,
 * none is drawn, its landing drawing the view again. A quiet view is drawn again while a node fades
 * on the world's clock (`marksFading`). Behind the marks' row of the pass slots (`./engine.ts`,
 * `./markCode.ts`): while the marks module is off nothing is laid nor asked (`drawnMarks`), and its
 * stop gives back all a session holds of them and the world's ring (`releaseMarkPass`).
 */

/** The marks' GPU state of each device, by the world's marks it draws. */
const states = new WeakMap<GPUDevice, WeakMap<MarkStore, MarkGpu>>()

/** What an image of the marks reads in place (`frameRecord`), so it makes no garbage. */
const image = frameRecord({
  base: undefined as unknown as GPUTextureView,
  normal: undefined as unknown as GPUTextureView,
  depth: undefined as unknown as GPUTextureView,
  flags: undefined as unknown as GPUTextureView,
  size: [0, 0] as [number, number],
})
/** The views of the surfaces' base and normal layers, by their texture, and of their flags. */
const layerViews = new WeakMap<GPUTexture, readonly [GPUTextureView, GPUTextureView]>()
const flagViews = new WeakMap<GPUTexture, GPUTextureView>()
const inverseViewProj = new Float64Array(16)

function gpuOf(device: GPUDevice, store: MarkStore) {
  let byStore = states.get(device)
  if (!byStore) states.set(device, (byStore = new WeakMap()))
  let gpu = byStore.get(store)
  if (!gpu) byStore.set(store, (gpu = createMarkGpu(device)))
  return gpu
}

/** The views an image lays the marks over: the surfaces' base and normal layers and the flags,
 *  each made once a texture. */
function targetsOf(surfaces: { colours: GPUTexture; words: GPUTexture }) {
  let layers = layerViews.get(surfaces.colours)
  if (!layers) {
    const layer = (at: number) =>
      surfaces.colours.createView({ dimension: '2d', baseArrayLayer: at, arrayLayerCount: 1 })
    layers = [layer(SURFACE_COLOUR_LAYERS.base), layer(SURFACE_COLOUR_LAYERS.normal)]
    layerViews.set(surfaces.colours, layers)
  }
  let flags = flagViews.get(surfaces.words)
  if (!flags) {
    const at = SURFACE_WORDS.flags
    flags = surfaces.words.createView({ dimension: '2d', baseArrayLayer: at, arrayLayerCount: 1 })
    flagViews.set(surfaces.words, flags)
  }
  image.base = layers[0]
  image.normal = layers[1]
  image.flags = flags
}

/** The view's uniform: the view-projection and its inverse, the eye, the drawn size, the fade (now,
 *  the lifetime, the fade time, the most cover), the shape (the thickness, the cosine of the most
 *  surface angle) and the ring's words (its capacity, its nodes, the next index, the nodes its
 *  oldest share fades over). */
function writeView(rt: WebgpuPagesRuntime, gpu: MarkGpu, cam: EngineCamera, store: MarkStore) {
  const { f, u } = gpu.view.words
  const width = rt.gpu.targetSize[0],
    height = rt.gpu.targetSize[1]
  invertMatrix4(inverseViewProj, viewProj)
  f.set(viewProj, MARK_VIEW.viewProj)
  f.set(inverseViewProj, MARK_VIEW.inverseViewProj)
  writeVector3(f, MARK_VIEW.eye, cam.eye[0], cam.eye[1], cam.eye[2])
  f[MARK_VIEW.eye + 3] = 1
  writeVector3(f, MARK_VIEW.viewport, width, height, 1 / width)
  f[MARK_VIEW.viewport + 3] = 1 / height
  writeVector3(
    f,
    MARK_VIEW.fade,
    markTime(store),
    readMarksSetting(rt, 'marksLifetime'),
    readMarksSetting(rt, 'marksFadeTime'),
  )
  f[MARK_VIEW.fade + 3] = readMarksSetting(rt, 'marksMaxOpacity')
  f[MARK_VIEW.shape] = readMarksSetting(rt, 'marksThickness')
  f[MARK_VIEW.shape + 1] = Math.cos(readMarksSetting(rt, 'marksMaxSurfaceAngle'))
  f[MARK_VIEW.shape + 2] = f[MARK_VIEW.shape + 3] = 0
  const { capacity } = store
  u[MARK_VIEW.ring] = capacity
  u[MARK_VIEW.ring + 1] = store.count
  u[MARK_VIEW.ring + 2] = store.laid % capacity
  u[MARK_VIEW.ring + 3] = Math.max(1, Math.round(capacity * RING_FADE_SHARE))
  gpu.view.send()
}

/** Whether every node of `store` is past its lifetime: none is drawn. */
const allGone = (rt: WebgpuPagesRuntime, store: MarkStore) =>
  markTime(store) - store.newest >= readMarksSetting(rt, 'marksLifetime')

/**
 * Lays the world's marks over the surfaces the opaque resolve wrote, after the decals and before
 * anything reads them: returns the draws encoded, one or none.
 */
export function encodeMarks(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const store = drawnMarks(rt)
  const { surfaces, depthView } = rt.gpu
  if (!store || !surfaces || !depthView || !drawsLit(rt.run.diagnostic)) return 0
  const gpu = gpuOf(device, store)
  gpu.ahead()
  const heads = gpu.heads(store)
  if (!heads && allGone(rt, store)) return 0
  const program = gpu.ready(rt.run.gate)
  if (!program) return 0
  gpu.send(store, heads)
  writeView(rt, gpu, cam, store)
  targetsOf(surfaces)
  image.depth = depthView
  image.size[0] = rt.gpu.targetSize[0]
  image.size[1] = rt.gpu.targetSize[1]
  const colour = readMarksSetting(rt, 'marksRubberColor'),
    roughness = readMarksSetting(rt, 'marksRubberRoughness')
  return gpu.draw(encoder, program, image, store.count + heads, colour, roughness)
}

/** At each frame's entry where the marks are drawn: their program compiled off the frame. */
export function askMarkProgram(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const store = drawnMarks(rt)
  if (store && drawsLit(rt.run.diagnostic)) gpuOf(device, store).ahead()
}

/** Whether a quiet view is drawn again for the marks: the world's time moved (`clockMoves`, not a
 *  paused world's, nor while a reference stands it) while the ring's oldest node is fading and its
 *  newest is not gone yet. */
export function marksFading(rt: WebgpuPagesRuntime) {
  const store = drawnMarks(rt)
  if (!store?.nodes || allGone(rt, store)) return false
  const oldest = ((store.laid - store.count) % store.capacity) * MARK_NODE_WORDS
  const age = markTime(store) - store.nodes[oldest + MARK_NODE.birth]
  const fading = age > readMarksSetting(rt, 'marksLifetime') - readMarksSetting(rt, 'marksFadeTime')
  return fading && clockMoves(rt, WORLD_TIME)
}

/**
 * The marks module stopped (`PassSlotCode.release`): what the session `rt` holds of the marks
 * given back at once — its world's marks' state on its device (`MarkGpu.release`: the program, the
 * view's uniform, the nodes' copy, each buffer retired with the image that may still name it), the
 * views the last image read —, and the world's marks themselves let go (`releaseMarks`): off, the
 * module holds nothing. Whether it held any.
 */
export function releaseMarkPass(rt: WebgpuPagesRuntime) {
  image.base = image.normal = image.depth = image.flags = undefined as unknown as GPUTextureView
  const store = rt.context.marksGate
  if (store) releaseMarks(store)
  const byStore = rt.gpu.device ? states.get(rt.gpu.device) : undefined
  const gpu = store && byStore?.get(store)
  if (!store || !byStore || !gpu) return false
  byStore.delete(store)
  gpu.release()
  return true
}
