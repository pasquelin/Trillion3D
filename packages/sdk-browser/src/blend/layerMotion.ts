import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import type { BlendGpuItem } from './state.ts'
import { multiplyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../math/src/matrix/matrix4Inverse.ts'
import { taaWanted } from '../frame/backend/state/gpu.ts'
import { frameSizeOf } from '../frame/backend/state/renderScale.ts'
import { fundFrameTargets } from '../frame/prepare/targetFunding.ts'
import { ITEM_DEFORM_WORD, ITEM_WPO_WORD } from './items.ts'
import { heldLayerMotion, releaseLayerMotionTarget, type LayerMotion } from './layerMotionHeld.ts'
import { LAYER_MOTION_FORMAT } from './responsive.ts'
import {
  LAYER_MOTION_BINDINGS,
  LAYER_MOTION_BYTES,
  LAYER_MOTION_ITEM_BYTES,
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
 * Each item's matrix takes its point in the world now to the last image's clip space
 * (`writeLayerMotions`): the last view-projection times the world the item was drawn at then times the
 * inverse of its world now — the last view-projection alone where it did not move —, zeros where its
 * motion is not the matrix's to tell (deformed, moved by an offset, not drawn in the last image), which
 * the pass writes as a motion unknown. One matrix an item, written for every item on an image that
 * draws the pass; the world each item stands at is kept for the next, as the history's image's where
 * that image drew the pass or was still (`LayerMotion.worldsAt`), every motion unknown else.
 *
 * The target (`LAYER_MOTION_FORMAT`, four bytes a pixel at the targets' size) is counted in the frame's
 * targets (`gpu.targetBytes`) and funded as it is made (`fundFrameTargets`): one the budget refuses is
 * not made, and the image follows the scene's motion alone; it is freed with the frame's targets
 * (`disposeLayerMotion`) and once no layer is drawn or the temporal pass is off (`retireLayerMotion`).
 */
/** The view uniform's words: the view-projection without jitter, then the render grid. */
const viewWords = new Float32Array(LAYER_MOTION_VIEW_BYTES / 4)

/** Whether an item's world `now` is the one it was drawn at, `before`, word for word. */
const sameWorld = (before: Float64Array | undefined, now: ArrayLike<number>) =>
  !!before && before.every((value, k) => value === now[k])

const world = new Float64Array(16),
  inverse = new Float64Array(16),
  carried = new Float64Array(16),
  motion = new Float64Array(16)

/**
 * Writes into `out`, sixteen floats an item in the order of `items`, the matrix that takes the item's
 * point in the world now to the last image's clip space: `before` (the last image's view-projection
 * without jitter) times the world the item was drawn at then (`drawnWorld`) times the inverse of its
 * world now; `before` alone where its world did not move; zeros where `unknown(i)` says the matrix
 * cannot tell its motion or the item was not drawn then. Keeps each item's world now as the one it
 * was drawn at.
 */
export function writeLayerMotions(
  out: Float32Array,
  items: readonly Pick<BlendGpuItem, 'matrix'>[],
  before: ArrayLike<number>,
  drawnWorld: WeakMap<object, Float64Array>,
  unknown: (i: number) => boolean,
) {
  for (let i = 0; i < items.length; i++) {
    const item = items[i]!,
      now = item.matrix.elements,
      drawn = drawnWorld.get(item),
      base = i * 16
    if (unknown(i) || !drawn) out.fill(0, base, base + 16)
    else if (sameWorld(drawn, now)) out.set(before, base)
    else {
      // A world with no inverse gives zeros (`invertMatrix4`), and so a motion unknown.
      world.set(now)
      invertMatrix4(inverse, world)
      multiplyMatrix4(carried, drawn, inverse)
      motion.set(before)
      multiplyMatrix4(world, motion, carried)
      out.set(world, base)
    }
    if (drawn) drawn.set(now)
    else drawnWorld.set(item, Float64Array.from(now))
  }
}

/** The view's layers' motion, made at its first image that draws it. */
function layerMotionOf(rt: WebgpuPagesRuntime, device: GPUDevice) {
  let made = heldLayerMotion.get(rt.gpu)
  if (!made || made.device !== device) {
    made = {
      device,
      view: device.createBuffer({
        label: 'Trillion3D layers motion view',
        size: LAYER_MOTION_VIEW_BYTES,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      }),
      table: undefined,
      packed: new Float32Array(0),
      group: undefined,
      texture: undefined,
      targetView: undefined,
      width: 0,
      height: 0,
      refused: undefined,
      drawnWorld: new WeakMap(),
      worldsAt: -1,
      drawnAt: -1,
    }
    heldLayerMotion.set(rt.gpu, made)
  }
  return made
}

/** The scratch size the target is funded at. */
const funded = {} as Parameters<typeof frameSizeOf>[1]

/** The target at the targets' size, made and funded where it is not (`fundFrameTargets`): none where
 *  the budget refuses it at this size. */
function targetOf(rt: WebgpuPagesRuntime, made: LayerMotion) {
  const { gpu } = rt,
    [width, height] = gpu.allocatedSize
  if (made.texture && made.width === width && made.height === height) return made.targetView
  releaseLayerMotionTarget(rt, made)
  const key = `${width}x${height}`
  if (made.refused === key) return undefined
  const bytes = width * height * LAYER_MOTION_BYTES
  gpu.targetBytes += bytes
  try {
    void fundFrameTargets(rt, frameSizeOf(rt, funded), 0, true)
  } catch {
    gpu.targetBytes -= bytes
    made.refused = key
    return undefined
  }
  made.texture = made.device.createTexture({
    label: 'Trillion3D layers motion',
    size: { width, height },
    format: LAYER_MOTION_FORMAT,
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
  })
  made.targetView = made.texture.createView()
  made.width = width
  made.height = height
  return made.targetView
}

/** The items' table holding `count` matrices, made larger where it holds fewer, and the group naming it. */
function tableOf(made: LayerMotion, count: number) {
  const bytes = Math.max(1, count) * LAYER_MOTION_ITEM_BYTES
  if (!made.table || made.table.size < bytes) {
    made.table?.destroy()
    made.table = made.device.createBuffer({
      label: 'Trillion3D layers motion items',
      size: bytes,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    })
    made.packed = new Float32Array(bytes / 4)
    made.group = made.device.createBindGroup({
      label: 'Trillion3D layers motion',
      layout: layerMotionLayout(made.device),
      entries: [
        { binding: LAYER_MOTION_BINDINGS.view, resource: { buffer: made.view } },
        { binding: LAYER_MOTION_BINDINGS.motions, resource: { buffer: made.table } },
      ],
    })
  }
  return made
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
    const held = heldLayerMotion.get(gpu)
    if (held && held.worldsAt === state.seen) held.worldsAt = run.frame
    return undefined
  }
  const made = layerMotionOf(rt, device)
  // Drawn once an image: a second ask neither clears the target nor writes the table again.
  if (made.worldsAt === run.frame) return undefined
  const target = targetOf(rt, made)
  if (!target) return undefined
  const items = blendState.blendGpu
  const { packed } = tableOf(made, items.length)
  const ints = blendState.itemInts,
    words = blendState.itemWords
  // The worlds kept are the history's image's where it drew the pass or was still; else no motion is told.
  const known = made.worldsAt === state.seen
  writeLayerMotions(packed, items, state.before.viewProjection, made.drawnWorld, (i) => {
    const base = i * words
    return !known || ints[base + ITEM_DEFORM_WORD] !== 0 || ints[base + ITEM_WPO_WORD] !== 0
  })
  made.worldsAt = run.frame
  device.queue.writeBuffer(made.table!, 0, packed.buffer, 0, items.length * LAYER_MOTION_ITEM_BYTES)
  viewWords.set(cam.viewProjection)
  const [width, height] = gpu.targetSize
  viewWords.set([width, height, 1 / width, 1 / height], 16)
  device.queue.writeBuffer(made.view, 0, viewWords)
  return { view: target, group: made.group! }
}

