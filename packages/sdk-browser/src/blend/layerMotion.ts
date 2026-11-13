import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import type { BlendGpuItem } from './state.ts'
import { multiplyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../math/src/matrix/matrix4Inverse.ts'
import { taaWanted } from '../frame/backend/state/gpu.ts'
import { ITEM_DEFORM_WORD, ITEM_WPO_WORD } from './items.ts'
import { createLayerMotionTarget, heldLayerMotion } from './layerMotionHeld.ts'
import { viewKey } from '../frame/backend/state/viewKey.ts'
import {
  LAYER_MOTION_BINDINGS,
  LAYER_MOTION_ITEM_BYTES,
  LAYER_MOTION_ITEMS,
  LAYER_MOTION_UNIFORM_BYTES,
  LAYER_MOTION_VIEW_BYTES,
  layerMotionLayout,
} from './layerMotionWgsl.ts'

/*
 * THE LAYERS' MOTION, what the layers' motion pass draws (`drawLayerMotion`, `layerMotionWgsl.ts`) and
 * the temporal pass reads (`TaaInputs.layerMotion`, `followedVector`). Decided on the CPU each image,
 * from what the frame knows: drawn only where the temporal pass runs with a history, the layers are
 * drawn at the image's size, and the image is not still (`Velocity.still`, the velocity stage's
 * verdict: the camera, a placement, a deformation, an offset that reads a clock or the resources
 * moved) — a layer standing still
 * over a scene that moves gives the history a motion of its own too, none. A still image binds no
 * target, writes no byte and draws no pass: its vectors are all none.
 *
 * Each item's matrix takes its point in the world now to where it stood in the last image's world
 * (`writeLayerMotions`): the world the item was drawn at then times the inverse of its world now — the
 * identity where it did not move —, zeros where its motion is not the matrix's to tell (deformed, moved
 * by an offset, not drawn in the last image), which the pass writes as a motion unknown; the last
 * image's view-projection is the view's, once (`LayerMotionView.before`). Only the span of items whose
 * matrix changed is written to the queue: a camera that moves over layers that stand writes none. The
 * world each item stands at is kept for the next image, as the history's image's where that image drew
 * the pass or was still (`LayerMotion.worldsAt`), every motion unknown else.
 *
 * The target (`LAYER_MOTION_FORMAT`, four bytes a pixel at the targets' size) is a member of the
 * frame's target set (`gpu.layerMotion`): their plan counts it where the temporal pass runs over
 * layers that draw a motion (`programsMoved`, `frameTargetAllocation`), funded with them before the
 * pools, made with them (`buildTargets`), traded and given back with them (`targetsSet.ts`); a need
 * that comes or goes asks the targets again (`targetsHold`). No frame makes nor frees it.
 */
/** The view uniform's words: this image's view-projection without jitter, the last image's, then the
 *  render grid. */
const viewWords = new Float32Array(LAYER_MOTION_VIEW_BYTES / 4)

/** Whether an item's world `now` is the one it was drawn at, `drawn`, word for word. */
function sameWorld(drawn: Float64Array, now: ArrayLike<number>) {
  for (let k = 0; k < 16; k++) if (drawn[k] !== now[k]) return false
  return true
}

const IDENTITY = Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  ZEROS = new Float64Array(16)
const world = new Float64Array(16),
  inverse = new Float64Array(16),
  carried = new Float64Array(16)

/** The items whose matrix `writeLayerMotions` changed: from `first` to before `past`, none where
 *  `first` is not below `past`. */
export interface ChangedSpan {
  first: number
  past: number
}

/**
 * Writes into `out`, sixteen floats an item in the order of `items`, the matrix that takes the item's
 * point in the world now to where it stood when the last image drew it: the world it was drawn at then
 * (`drawnWorld`) times the inverse of its world now; the identity where its world did not move; zeros
 * where `unknown(i)` says the matrix cannot tell its motion or the item was not drawn then. `span`
 * takes the items whose matrix is not the one `out` held. Keeps each item's world now as the one it
 * was drawn at.
 */
export function writeLayerMotions(
  out: Float32Array,
  items: readonly Pick<BlendGpuItem, 'matrix'>[],
  drawnWorld: WeakMap<object, Float64Array>,
  unknown: (i: number) => boolean,
  span: ChangedSpan,
) {
  span.first = items.length
  span.past = 0
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!,
      now = item.matrix.elements,
      drawn = drawnWorld.get(item),
      base = i * 16
    // An item past what `out` holds is told none: only its world is kept.
    if (base + 16 > out.length) {
      if (drawn) drawn.set(now)
      else drawnWorld.set(item, Float64Array.from(now))
      continue
    }
    let matrix: Float64Array = ZEROS
    if (!unknown(i) && drawn) {
      if (sameWorld(drawn, now)) matrix = IDENTITY
      else {
        // A world with no inverse gives zeros (`invertMatrix4`), and so a motion unknown.
        world.set(now)
        invertMatrix4(inverse, world)
        multiplyMatrix4(carried, drawn, inverse)
        matrix = carried
      }
    }
    let changed = false
    for (let k = 0; k < 16; k++) {
      const value = Math.fround(matrix[k]!)
      if (out[base + k] !== value) {
        out[base + k] = value
        changed = true
      }
    }
    if (changed) {
      span.first = Math.min(span.first, i)
      span.past = i + 1
    }
    if (drawn) drawn.set(now)
    else drawnWorld.set(item, Float64Array.from(now))
  }
}

/** The view's layers' motion, made at its first image that draws it: its uniform — the view's head and
 *  the items' steps (`LAYER_MOTION_ITEMS`) — and the group naming it. */
function layerMotionOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const key = viewKey(rt.gpu)
  let made = heldLayerMotion.get(key)
  if (!made || made.device !== device) {
    const view = device.createBuffer({
      label: 'Trillion3D layers motion view',
      size: LAYER_MOTION_UNIFORM_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
    made = {
      device,
      view,
      packed: new Float32Array(LAYER_MOTION_ITEMS * 16),
      group: device.createBindGroup({
        label: 'Trillion3D layers motion',
        layout: layerMotionLayout(device),
        entries: [{ binding: LAYER_MOTION_BINDINGS.view, resource: { buffer: view } }],
      }),
      drawnWorld: new WeakMap(),
      worldsAt: -1,
    }
    heldLayerMotion.set(key, made)
  }
  return made
}

/** Makes the target into the set of frame targets being built at the render size `width`×`height`
 *  (`buildTargets`), whose plan counted it (`programsMoved`, `frameTargetAllocation`): its bytes are
 *  the set's, made, traded and given back with it — a set built beside those in place holds its own,
 *  theirs untouched. */
export function makeLayerMotionTarget(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  width: number,
  height: number,
) {
  rt.gpu.layerMotion = createLayerMotionTarget(device, width, height)
}

/**
 * The layers' motion this image draws (`drawLayerMotion`): its target, its group and the items' table
 * written, where the temporal pass runs with a history and the image is not still (`Velocity.still`);
 * none else, nothing written. The table's matrices and the view's are written to the queue here.
 */
export function layerMotionPass(rt: WebgpuPagesRuntime, device: GPUDevice) {
  const { gpu, run, blendState } = rt
  const state = gpu.temporal?.frame,
    velocity = gpu.velocity,
    cam = run.gate.cam
  if (!taaWanted(gpu) || !state?.hasHistory || !velocity?.measured) return undefined
  if (velocity.still) {
    // Nothing moved: worlds kept as the history's image's are this image's too; worlds an image that
    // moved and drew no pass left behind stay behind.
    const held = heldLayerMotion.get(viewKey(gpu))
    if (held && held.worldsAt === state.seen) held.worldsAt = run.frame
    return undefined
  }
  // The frame's targets hold none — their plan did not count it (`programsMoved`): the budget refused
  // it at this size (`dropLayerMotion`), or the set in place was built before the need, which the
  // next frame's entry asks again (`targetsHold`) —: the image follows no layer's motion.
  const target = gpu.layerMotion?.view
  if (!target) return undefined
  const made = layerMotionOf(rt, device)
  const items = blendState.blendGpu,
    { packed } = made
  // The worlds kept are the history's image's where it drew the pass or was still; else no motion is told.
  reading.known = made.worldsAt === state.seen
  reading.ints = blendState.itemInts
  reading.words = blendState.itemWords
  writeLayerMotions(packed, items, made.drawnWorld, unknownAt, changed)
  made.worldsAt = run.frame
  if (changed.first < changed.past) {
    const from = changed.first * LAYER_MOTION_ITEM_BYTES
    const bytes = (changed.past - changed.first) * LAYER_MOTION_ITEM_BYTES
    device.queue.writeBuffer(made.view, LAYER_MOTION_VIEW_BYTES + from, packed.buffer, from, bytes)
  }
  viewWords.set(cam.viewProjection)
  viewWords.set(state.before.viewProjection, 16)
  const [width, height] = gpu.targetSize
  viewWords[32] = width
  viewWords[33] = height
  viewWords[34] = 1 / width
  viewWords[35] = 1 / height
  device.queue.writeBuffer(made.view, 0, viewWords)
  motionDrawn.view = target
  motionDrawn.group = made.group
  return motionDrawn
}

/** What `unknownAt` reads of the image: whether the worlds kept are the history's image's, and the
 *  items' words. */
const reading = { known: false, ints: new Uint32Array(0) as ArrayLike<number>, words: 0 }
/** Whether the matrix cannot tell item `i`'s motion: worlds not the history's image's, an item
 *  deformed or moved by an offset. */
const unknownAt = (i: number) => {
  const base = i * reading.words
  return (
    !reading.known ||
    reading.ints[base + ITEM_DEFORM_WORD] !== 0 ||
    reading.ints[base + ITEM_WPO_WORD] !== 0
  )
}
/** The items whose matrix this image changed, and what the pass draws with, rewritten by each image. */
const changed: ChangedSpan = { first: 0, past: 0 }
const motionDrawn = {
  view: undefined as unknown as GPUTextureView,
  group: undefined as unknown as GPUBindGroup,
}

