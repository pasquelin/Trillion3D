import { viewState } from '../../../../frame/backend/state/viewState.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { NEAR_BODY_FLOATS } from '../../../../physics/bodies/engine.ts'
import {
  MAX_PUSHERS,
  PUSH_FIELD_FORMAT,
  PUSH_FIELD_SIDE,
  PUSH_FIELD_TEXEL,
  PUSH_FIELD_VIEW,
  PUSH_FLOOR,
  PUSH_RELAX_SECONDS,
  PUSH_UPDATE,
} from './pushWgsl.ts'

/**
 * A VIEW'S PUSH FIELD (`pushWgsl.ts` says what it holds): its two textures, its blocks, and what
 * each frame asks of it. `stepPushField` reads the eye, the world's seconds since the frame before
 * and the frame's pushers (`gatherPushers`, `pusherList.ts`), and says whether the frame draws the
 * pass (`encodePushField`, `pushPass.ts`); the blades read the field through its group
 * (`pushReadGroup`). A field all upright, or a paused world with an eye that stands still, draws no
 * pass and changes nothing; the frame's two reads then name the same texture, so a still image has
 * no motion.
 */
export type PushField = {
  readonly device: GPUDevice
  /** The two textures that take turns, and a view of each. */
  readonly textures: readonly [GPUTexture, GPUTexture]
  readonly views: readonly [GPUTextureView, GPUTextureView]
  /** The blades' block (`PUSH_FIELD_VIEW`) and the pass's (`PUSH_UPDATE`), and their words. */
  readonly viewBuffer: GPUBuffer
  readonly updateBuffer: GPUBuffer
  readonly viewInts: Int32Array<ArrayBuffer>
  readonly updateWords: ArrayBuffer
  readonly updateFloats: Float32Array
  readonly updateInts: Int32Array
  /** The texture the field now lies in, and the one the frame's motion reads (`then`): the other
   *  one where the frame draws the pass, the same where it does not. */
  now: 0 | 1
  then: 0 | 1
  /** The window's origin now and the frame before, the least cell along x and z. */
  readonly origin: Int32Array
  readonly before: Int32Array
  /** A bound of the push's length over the field now and before: 0 for a field all upright. */
  bound: number
  boundBefore: number
  /** Whether this frame draws the pass (`stepPushField`). */
  drawn: boolean
  /** The pass's groups, reading each texture (made at its first draw), and its target's
   *  descriptors, writing each. */
  updateLayout: GPUBindGroupLayout | null
  readonly updateGroups: (GPUBindGroup | null)[]
  readonly passes: readonly [GPURenderPassDescriptor, GPURenderPassDescriptor]
  /** The blades' groups, by `now · 2 + then`, on `readLayout` (`pushReadGroup`). */
  readLayout: GPUBindGroupLayout | null
  readonly readGroups: (GPUBindGroup | null)[]
}

const SIDE = PUSH_FIELD_SIDE,
  HALF = SIDE / 2

/** Bytes a field holds on the device: its two textures (4 bytes a texel), its two blocks. */
export const PUSH_FIELD_BYTES =
  2 * SIDE * SIDE * 4 + 4 * (PUSH_FIELD_VIEW.words + PUSH_UPDATE.words)

/** A view's field: let go with the view (`releasePushFieldView`). */
const fields = viewState<{ field: PushField }>(
  (held) => retireField(held.field),
  () => PUSH_FIELD_BYTES,
)

function retireField(field: PushField) {
  for (const texture of field.textures) retire(field.device, texture)
  retire(field.device, field.viewBuffer)
  retire(field.device, field.updateBuffer)
}

/** A field on `device`, all upright: textures are made zero. */
function createField(device: GPUDevice): PushField {
  const texture = (k: number) =>
    device.createTexture({
      label: `Trillion3D grass push field ${k}`,
      size: { width: SIDE, height: SIDE },
      format: PUSH_FIELD_FORMAT,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
    })
  const buffer = (name: string, words: number) =>
    device.createBuffer({
      label: `Trillion3D grass push ${name}`,
      size: words * 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    })
  const textures = [texture(0), texture(1)] as const
  const views = [textures[0].createView(), textures[1].createView()] as const
  const pass = (k: 0 | 1): GPURenderPassDescriptor => ({
    label: 'Trillion3D grass push field',
    colorAttachments: [{ view: views[k], loadOp: 'clear', storeOp: 'store' }],
  })
  const updateWords = new ArrayBuffer(PUSH_UPDATE.words * 4)
  return {
    ...{ device, textures, views },
    viewBuffer: buffer('view', PUSH_FIELD_VIEW.words),
    updateBuffer: buffer('update', PUSH_UPDATE.words),
    viewInts: new Int32Array(PUSH_FIELD_VIEW.words),
    updateWords,
    updateFloats: new Float32Array(updateWords),
    updateInts: new Int32Array(updateWords),
    ...{ now: 0, then: 0, origin: new Int32Array(2), before: new Int32Array(2) },
    ...{ bound: 0, boundBefore: 0, drawn: false },
    ...{ updateLayout: null, updateGroups: [null, null], passes: [pass(0), pass(1)] },
    ...{ readLayout: null, readGroups: [null, null, null, null] },
  }
}

/** The field of the view of `gpu` on `device`: made at its first ask (about 130 kB, all upright),
 *  found again after at no allocation; one made on another device let go and made again. */
export function ensurePushField(device: GPUDevice, gpu: { viewKey?: object }) {
  let held = fields.get(gpu)
  if (held && held.field.device !== device) {
    retireField(held.field)
    held = undefined
  }
  if (!held) fields.set(gpu, (held = { field: createField(device) }))
  return held.field
}

/** The field of the view of `gpu` let go (`PassSlotCode.releaseView`): whether it held one. */
export const releasePushFieldView = (gpu: { viewKey?: object }) => fields.release(gpu)

/** The window's least cell along one axis for an eye at `eye` metres: the eye's cell, less half
 *  the side. */
export const pushWindowOrigin = (eye: number) => Math.floor(eye / PUSH_FIELD_TEXEL) - HALF

/** The pass's block: the window, the relaxation, the pushers' first `count` of `pushers`
 *  (`NEAR_BODY_FLOATS` each, `x, y, z, radius, vx, vz`) from the window's origin. */
function writeUpdate(
  field: PushField,
  decay: number,
  seconds: number,
  pushers: Float32Array,
  count: number,
) {
  const { updateFloats: f, updateInts: n, origin, before } = field,
    { at } = PUSH_UPDATE
  n[at.origins] = origin[0]
  n[at.origins + 1] = origin[1]
  n[at.origins + 2] = before[0]
  n[at.origins + 3] = before[1]
  f[at.decay] = decay
  f[at.seconds] = seconds
  n[at.count] = count
  n[at.carry] = field.boundBefore > 0 ? 1 : 0
  const x0 = origin[0] * PUSH_FIELD_TEXEL,
    z0 = origin[1] * PUSH_FIELD_TEXEL
  for (let k = 0; k < count; k++) {
    const p = k * NEAR_BODY_FLOATS,
      w = at.pushers + 8 * k
    f[w] = pushers[p] - x0
    f[w + 1] = pushers[p + 2] - z0
    f[w + 2] = pushers[p + 3]
    f[w + 3] = 0
    f[w + 4] = pushers[p + 4]
    f[w + 5] = pushers[p + 5]
    f[w + 6] = 0
    f[w + 7] = 0
  }
  field.device.queue.writeBuffer(
    field.updateBuffer,
    0,
    field.updateWords,
    0,
    (at.pushers + 8 * count) * 4,
  )
}

/** The blades' block, written where it changed. */
function writeView(field: PushField) {
  const v = field.viewInts,
    { at } = PUSH_FIELD_VIEW
  const live = field.bound > 0 ? 1 : 0,
    liveBefore = field.boundBefore > 0 ? 1 : 0
  const { origin, before } = field
  if (
    v[at.origins] === origin[0] &&
    v[at.origins + 1] === origin[1] &&
    v[at.origins + 2] === before[0] &&
    v[at.origins + 3] === before[1] &&
    v[at.live] === live &&
    v[at.live + 1] === liveBefore
  )
    return
  v[at.origins] = origin[0]
  v[at.origins + 1] = origin[1]
  v[at.origins + 2] = before[0]
  v[at.origins + 3] = before[1]
  v[at.live] = live
  v[at.live + 1] = liveBefore
  field.device.queue.writeBuffer(field.viewBuffer, 0, v)
}

/**
 * The frame's step of `field` for an eye at `(eyeX, eyeZ)`, `seconds` of the world's clock after
 * the frame before (0 paused), under the first `count` pushers of `pushers` (`NEAR_BODY_FLOATS`
 * each; `MAX_PUSHERS` at most are taken): the window snapped to the eye's cell, the blocks written,
 * and whether the frame draws the pass (`encodePushField`). It draws where a pusher pushes —
 * none while paused — or where a push is left to relax or to move into a new window; else the
 * field stands as it was, and reads as that both now and before. Allocates nothing.
 */
export function stepPushField(
  field: PushField,
  eyeX: number,
  eyeZ: number,
  seconds: number,
  pushers: Float32Array,
  count: number,
) {
  const ox = pushWindowOrigin(eyeX),
    oz = pushWindowOrigin(eyeZ),
    moved = ox !== field.origin[0] || oz !== field.origin[1]
  const taken = seconds > 0 ? Math.min(count, MAX_PUSHERS) : 0
  const decay = Math.exp(-Math.max(seconds, 0) / PUSH_RELAX_SECONDS)
  // A bound of what the field holds once relaxed: below the floor, every texel is upright.
  const carried = field.bound * decay >= PUSH_FLOOR ? field.bound * decay : 0
  field.drawn = taken > 0 || (carried > 0 && (seconds > 0 || moved))
  if (!field.drawn) {
    // Nothing changes: the field reads as it stands, now and before — the eye still, or the field
    // all upright, which follows the eye at once, as every window of it is.
    field.bound = carried
    field.before[0] = field.origin[0] = ox
    field.before[1] = field.origin[1] = oz
    field.boundBefore = field.bound
    field.then = field.now
    writeView(field)
    return false
  }
  field.before[0] = field.origin[0]
  field.before[1] = field.origin[1]
  field.origin[0] = ox
  field.origin[1] = oz
  field.boundBefore = field.bound
  field.bound = taken > 0 ? 1 : carried
  field.then = field.now
  field.now = field.now === 0 ? 1 : 0
  writeUpdate(field, carried > 0 ? decay : 0, Math.max(seconds, 0), pushers, taken)
  writeView(field)
  return true
}
