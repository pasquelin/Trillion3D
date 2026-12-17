import { GRASS_BLADES_PUSH_FIELD_PASS } from '../../../../diagnostic/time/stage/passLabels.ts'
import { viewState } from '../../../../frame/backend/state/viewState.ts'
import { retire } from '../../../../gpu/core/frameRetire.ts'
import { uniformBlock, type UniformBlock } from '../../../../gpu/core/uniformBlock.ts'
import { writeChanged } from '../../../../gpu/core/writeChanged.ts'
import { NEAR_BODY_FLOATS } from '../../../../physics/bodies/engine.ts'
import {
  MAX_PUSHERS,
  PUSH_FIELD_FORMAT,
  PUSH_FIELD_SIDE,
  PUSH_FIELD_TEXEL,
  PUSH_FIELD_VIEW,
  PUSH_FLOOR,
  PUSH_FALL_STEP,
  PUSH_LIFE_SECONDS,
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
  /** The blades' block (`PUSH_FIELD_VIEW`) and the pass's (`PUSH_UPDATE`), each sent where its
   *  words changed. */
  readonly view: UniformBlock
  readonly update: UniformBlock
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
  /** The world's box along x and z (`[x0, z0, x1, z1]`) that holds every blade the field bends: the
   *  paths of the pushers taken since it was last all upright, each by its radius
   *  (`pushDeposit`'s capsule); empty (`x0 > x1`) while the field is upright. What the blades'
   *  shadows move within (`shadowFrame.ts`). */
  readonly bent: Float64Array
  /** The paths laid since `bentFor` seconds ago, and those of the `wake` seconds before (`bent`
   *  their union): a path is let go once it has lain a wake's seconds at least, its blades up. */
  readonly bentNow: Float64Array
  readonly bentOld: Float64Array
  bentFor: number
  /** The wake of the field's last step (`stepPushField`); whether a path has been let go since
   *  the field was last upright; and the seconds the box still spans the whole window: a wake
   *  grown makes a path let go under a shorter one bend blades again, for the new wake's seconds
   *  and their lag at most (`bentLag`). */
  wake: number
  letGo: boolean
  wide: number
  /** The world's time at the view's last image that stepped the field, and that image's number
   *  (`FieldClock`): -1 before its first. */
  clockAt: number
  image: number
  /** The world's seconds the field has not yet sunk by: gathered over frames till they sink it
   *  by `PUSH_FALL_STEP` or more. */
  pending: number
  /** Whether this frame draws the pass (`stepPushField`). */
  drawn: boolean
  /** Whether the field lives: drawn at this frame, or holding a wake the clock ran on, gathering
   *  its seconds (`pending`). The view is drawn again while it does. */
  live: boolean
  /** The pass's groups, reading each texture (made at its first draw), and its target's
   *  descriptors, writing each. */
  readonly updateGroups: (GPUBindGroup | null)[]
  readonly passes: readonly [GPURenderPassDescriptor, GPURenderPassDescriptor]
  /** The blades' groups, by `now · 2 + then` (`pushReadGroup`). */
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

/** `field`'s textures and blocks retired; `replaced`, its device was, and they go at once. */
function retireField(field: PushField, replaced = false) {
  for (const texture of field.textures) retire(field.device, texture, replaced)
  retire(field.device, field.view.buffer, replaced)
  retire(field.device, field.update.buffer, replaced)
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
  const textures = [texture(0), texture(1)] as const
  const views = [textures[0].createView(), textures[1].createView()] as const
  const pass = (k: 0 | 1): GPURenderPassDescriptor => ({
    label: GRASS_BLADES_PUSH_FIELD_PASS,
    colorAttachments: [{ view: views[k], loadOp: 'clear', storeOp: 'store' }],
  })
  return {
    ...{ device, textures, views },
    view: uniformBlock(device, 'Trillion3D grass push view', PUSH_FIELD_VIEW.words * 4),
    update: uniformBlock(device, 'Trillion3D grass push update', PUSH_UPDATE.words * 4),
    ...{ now: 0, then: 0, origin: new Int32Array(2), before: new Int32Array(2) },
    ...{ bound: 0, boundBefore: 0, clockAt: 0, image: -1 },
    bent: Float64Array.from(UPRIGHT),
    ...{ bentNow: Float64Array.from(UPRIGHT), bentOld: Float64Array.from(UPRIGHT), bentFor: 0 },
    ...{ wake: 0, letGo: false, wide: 0 },
    ...{ pending: 0, drawn: false, live: false },
    ...{ updateGroups: [null, null], passes: [pass(0), pass(1)] },
    ...{ readGroups: [null, null, null, null] },
  }
}

/** The field of the view of `gpu` on `device`: made at its first ask (about 130 kB, all upright),
 *  found again after at no allocation; one made on another device let go and made again. */
export function ensurePushField(device: GPUDevice, gpu: { viewKey?: object }) {
  let held = fields.get(gpu)
  if (held && held.field.device !== device) {
    // The old device runs nothing more: its resources go at once (`retire`, `replaced`).
    retireField(held.field, true)
    held = undefined
  }
  if (!held) fields.set(gpu, (held = { field: createField(device) }))
  return held.field
}

/** The field of the view of `gpu` let go (`PassSlotCode.releaseView`): whether it held one. */
export const releasePushFieldView = (gpu: { viewKey?: object }) => fields.release(gpu)

/** The box of a field that bends no blade (`PushField.bent`): empty, `x0 > x1`. */
export const UPRIGHT = Float64Array.from([Infinity, Infinity, -Infinity, -Infinity])

/**
 * How late the age the shaders read may come after the true one, for blades that stand again
 * `wake` seconds after a step: a path is kept in the box of the bent blades so long past its
 * `wake`. The field sinks by whole falls of `PUSH_FALL_STEP` at least, four steps of a half float's
 * precision near 1 (finer below), and each texel's two components are stored rounded apart, each
 * sinking by at least 2 steps per component a fall rounding to the nearest — a push across the
 * axes, its smaller component's fall nearest a step —, so its age runs a sixth slow at most —
 * some 6 % along an axis at a screen's 1/60 s, a fall of 4.27 steps stored as 4, more across them
 * —; toward zero, it sinks faster. Then two falls more: the seconds gathered before a fall, and a
 * frame.
 */
export const bentLag = (wake: number) => wake / 6 + 2 * PUSH_FALL_STEP * PUSH_LIFE_SECONDS

/** Into `f` at `k` (`u` the same words), `x` rounded to `f32` outward — toward +∞ where `up` (a
 *  box's greatest corner), toward −∞ where not (its least): the nearest float, or where that lies
 *  inward the next one past `x`, to the bit; past zero, the least float on `x`'s side. */
export function roundOutward(f: Float32Array, u: Uint32Array, k: number, x: number, up: boolean) {
  f[k] = x
  const r = f[k]!
  if (up ? r >= x : r <= x) return
  // Inward: one float on, away from zero where the way out is `x`'s sign, toward it where not.
  if (r === 0) u[k] = up ? 1 : 0x80000001
  else u[k] += (r > 0 ? up : !up) ? 1 : -1
}

/** The window's least cell along one axis for an eye at `eye` metres: the eye's cell, less half
 *  the side. */
export const pushWindowOrigin = (eye: number) => Math.floor(eye / PUSH_FIELD_TEXEL) - HALF

/** Into `words` at `at`, the window's origin now and before (`origins` of both blocks). */
function writeOrigins(field: PushField, words: Int32Array, at: number) {
  words[at] = field.origin[0]!
  words[at + 1] = field.origin[1]!
  words[at + 2] = field.before[0]!
  words[at + 3] = field.before[1]!
}

/** What a step of the field hands between its parts, in place — no number crosses a call boxed:
 *  the seconds it is stepped by (`DT`), the wake (`WAKE`), the length it sinks by where it does,
 *  0 where not (`FALL`), and the bound of what it holds once sunk (`CARRIED`). */
const stepped = new Float64Array(4)
const DT = 0,
  WAKE = 1,
  FALL = 2,
  CARRIED = 3

/** The pass's block: the window, the length a push sinks by and the step's seconds (`stepped`), the
 *  pushers' first `count` of `pushers` (`NEAR_BODY_FLOATS` each, `x, y, z, radius, vx, vz`) from the
 *  window's origin. */
function writeUpdate(field: PushField, pushers: Float32Array, count: number) {
  const { origin } = field,
    { f, i: n, u } = field.update.words,
    { at } = PUSH_UPDATE
  writeOrigins(field, n, at.origins)
  f[at.fall] = stepped[FALL]!
  f[at.seconds] = stepped[DT]!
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
  writeChanged(field.device, field.update.buffer, u, 0, at.pushers + 8 * count)
}

/** The blades' block, sent where it changed. */
function writeView(field: PushField) {
  const v = field.view.words.i,
    { at } = PUSH_FIELD_VIEW
  writeOrigins(field, v, at.origins)
  v[at.live] = field.bound > 0 ? 1 : 0
  v[at.live + 1] = field.boundBefore > 0 ? 1 : 0
  field.view.send()
}

/** The clock a view's field is stepped by: the world's `time` at the view's image, and the view's
 *  counted `image` (`run.viewImages`). Read where it is used, never handed as a number. */
export interface FieldClock {
  readonly time: number
  readonly image: number
}

/**
 * The frame's step of `field` for the eye `eye` (in the world: x at 0, z at 2), `clock` the world's
 * time and the view's counted image (`FieldClock`) — the field sinks by the world's seconds since
 * the view's own last image, so a view drawn one image in several sinks by them all, and an image
 * redone at its number steps nothing: the field, its blocks and its pass as the image first left
 * them, drawn again alike (`drawn`) —, under the first `count` pushers of `pushers` (`NEAR_BODY_FLOATS`
 * each; `MAX_PUSHERS` at most are taken): the window snapped to the eye's cell, the blocks written,
 * and whether the frame draws the pass (`encodePushField`). It draws where a pusher pushes —
 * none while paused — or where a push is left to sink or to move into a new window; else the
 * field stands as it was, and reads as that both now and before. Where the pass's pipeline is not
 * `ready` (compiled), nothing is drawn and nothing turns: the field stands where the frame before
 * left it, its window and bound with it, read the same now and before. The field sinks by the
 * seconds gathered since it last sank once they come to `PUSH_FALL_STEP` (`pending`): a texel's
 * half-float length moves by whole steps of its precision, never by less than one — a fast
 * screen's frame would round to none. `wake` is the seconds after a step by which the blades the
 * field bends all stand again (`trampleEnd`, the longest of the view's varieties that lie down;
 * none, no pusher is taken): a field sunk past them is upright, and ends — not at its whole life.
 * Allocates nothing.
 */
export function stepPushField(
  field: PushField,
  eye: ArrayLike<number>,
  clock: FieldClock,
  pushers: Float32Array,
  count: number,
  ready: boolean,
  wake = PUSH_LIFE_SECONDS,
) {
  if (clock.image === field.image) return field.drawn
  stepped[WAKE] = wake
  stepClock(field, clock, ready)
  const moved = aimWindow(field, eye, ready),
    dt = stepped[DT]!
  const taken = dt > 0 && wake > 0 ? Math.min(count, MAX_PUSHERS) : 0
  const drawn = sink(field, taken, moved)
  placeWindow(field, drawn, taken)
  ageBent(field)
  layPaths(field, pushers, taken)
  const wide = field.wide > 0
  clipBent(field, wide)
  writeBentBoxes(field, drawn, wide)
  field.then = field.now
  field.drawn = drawn
  field.live = drawn || (stepped[CARRIED]! > 0 && dt > 0)
  if (drawn) {
    field.now = field.now === 0 ? 1 : 0
    writeUpdate(field, pushers, taken)
  }
  writeView(field)
  return drawn
}

/** The window's least cell along x and z the step snaps it to. */
const aim = new Float64Array(2)

/** The world's seconds `field` is stepped by at `clock` (`stepped[DT]`), and the clock kept. */
function stepClock(field: PushField, clock: FieldClock, ready: boolean) {
  const seconds = field.image < 0 ? 0 : clock.time - field.clockAt
  field.clockAt = clock.time
  field.image = clock.image
  // Not ready reads as a frame with no time and no move: the field stands as the frame before left it.
  stepped[DT] = ready ? Math.max(seconds, 0) : 0
}

/** The window snapped to the cell of `eye` (`aim`), where `ready`: whether it moved. */
function aimWindow(field: PushField, eye: ArrayLike<number>, ready: boolean) {
  aim[0] = ready ? pushWindowOrigin(eye[0]!) : field.origin[0]!
  aim[1] = ready ? pushWindowOrigin(eye[2]!) : field.origin[1]!
  return aim[0] !== field.origin[0] || aim[1] !== field.origin[1]
}

/** The step's seconds gathered into `field`, and what it holds once sunk by them (`stepped`):
 *  whether the frame draws the pass, `taken` pushers pushing and the window `moved`. */
function sink(field: PushField, taken: number, moved: boolean) {
  // The length under which a push bends no blade of the view's: the field under it is upright.
  const floor = Math.max(PUSH_FLOOR, 1 - stepped[WAKE]! / PUSH_LIFE_SECONDS)
  field.pending += stepped[DT]!
  const fall = field.pending / PUSH_LIFE_SECONDS,
    falls = fall >= PUSH_FALL_STEP
  // A bound of what the field holds once sunk: below the floor, every texel bends none.
  const sunk = falls ? field.bound - fall : field.bound
  const carried = sunk >= floor ? sunk : 0
  // The seconds gathered are spent where the field sinks by them, or holds nothing to sink.
  if (falls || carried === 0) field.pending = 0
  stepped[FALL] = falls ? fall : 0
  stepped[CARRIED] = carried
  return taken > 0 || (carried > 0 && (falls || moved))
}

/** The window and the bounds of `field` moved on by the step, which `drawn` the pass or not. */
function placeWindow(field: PushField, drawn: boolean, taken: number) {
  const carried = stepped[CARRIED]!
  // A frame that draws reads the window before where it lay; one that does not changes nothing,
  // and the field reads as it stands, now and before — the eye still, or the field all upright,
  // which follows the eye at once, as every window of it is.
  field.before[0] = drawn ? field.origin[0]! : aim[0]!
  field.before[1] = drawn ? field.origin[1]! : aim[1]!
  field.origin[0] = aim[0]!
  field.origin[1] = aim[1]!
  field.boundBefore = drawn ? field.bound : carried
  field.bound = drawn && taken > 0 ? 1 : carried
}

/** The paths of `field`'s bent blades aged by the step: let go once they lay a wake's seconds and
 *  its lag, all at once where the field is upright; and the seconds its box spans the whole window.
 *
 *  The blades bent lie on the paths taken since the field was last upright — each pusher's
 *  capsule, `pushDeposit`'s: from where it stood `dt` before to where it stands, its radius about
 *  it —, those of the last `wake` seconds alone (a path older stands again), within the window
 *  (past it the field reads none); upright, none. A wake grown since a path was let go, the whole
 *  window, as long as a path let go before may bend a blade under it: its new seconds and lag. */
function ageBent(field: PushField) {
  const now = field.bentNow,
    old = field.bentOld,
    wake = stepped[WAKE]!,
    dt = stepped[DT]!
  if (field.bound === 0) {
    now.set(UPRIGHT)
    old.set(UPRIGHT)
    field.bentFor = 0
    field.letGo = false
    field.wide = 0
  } else {
    const held = wake + bentLag(wake)
    if ((field.bentFor += dt) >= held) {
      if (old[0]! <= old[2]!) field.letGo = true
      old.set(now)
      now.set(UPRIGHT)
      field.bentFor = 0
    }
    field.wide = wake > field.wake && field.letGo ? held : field.wide - dt
  }
  field.wake = wake
}

/** The paths of the first `taken` of `pushers` over the step laid into `field`'s box of the
 *  paths since `bentFor` seconds ago. */
function layPaths(field: PushField, pushers: Float32Array, taken: number) {
  const now = field.bentNow,
    dt = stepped[DT]!
  for (let k = 0; k < taken; k++) {
    const p = k * NEAR_BODY_FLOATS
    for (let a = 0; a < 2; a++) {
      const at = pushers[p + 2 * a]!,
        from = at - pushers[p + 4 + a]! * dt,
        r = pushers[p + 3]!
      const lo = (at < from ? at : from) - r,
        hi = (at > from ? at : from) + r
      if (lo < now[a]!) now[a] = lo
      if (hi > now[2 + a]!) now[2 + a] = hi
    }
  }
}

/** `field`'s box of the bent blades (`bent`): its paths' two boxes, or the whole window where
 *  `wide`, cut to the window. */
function clipBent(field: PushField, wide: boolean) {
  const bent = field.bent,
    now = field.bentNow,
    old = field.bentOld
  for (let a = 0; a < 2; a++) {
    const w0 = field.origin[a]! * PUSH_FIELD_TEXEL,
      w1 = w0 + SIDE * PUSH_FIELD_TEXEL
    const lo = wide ? w0 : now[a]! < old[a]! ? now[a]! : old[a]!,
      hi = wide ? w1 : now[2 + a]! > old[2 + a]! ? now[2 + a]! : old[2 + a]!
    bent[a] = lo > w0 ? lo : w0
    bent[2 + a] = hi < w1 ? hi : w1
  }
  // A box cut empty along either axis is none: its readers look at x alone.
  if (bent[0]! > bent[2]! || bent[1]! > bent[3]!) bent.set(UPRIGHT)
}

/**
 * The boxes the blades read the field in (`PushFieldView.bent`): the bent box grown by a texel
 * each side, as a read between texels takes the four about it, rounded outward to `f32`
 * (`roundOutward`); empty, `[1, 1, 0, 0]`. The field before's is the one written for it at its
 * own frame where this frame `drawn` the pass, the box now where it does not — the same texture —;
 * the whole window it lay in, grown alike, while the box spans its own (`wide`): the frame the wake
 * grows, the box written before held less than its blades now bend. Written in the block's words
 * in place: no number boxed.
 */
function writeBentBoxes(field: PushField, drawn: boolean, wide: boolean) {
  const bent = field.bent,
    box = field.view.words.f,
    bits = field.view.words.u,
    to = PUSH_FIELD_VIEW.at.bent,
    then = PUSH_FIELD_VIEW.at.bentThen
  if (drawn && !wide) box.copyWithin(then, to, to + 4)
  const some = bent[0]! <= bent[2]!
  // One call of `roundOutward`, inlined: a second would cross a call with each corner boxed.
  for (let at = to, end = wide ? then : to; at <= end; at += then - to)
    for (let k = 0; k < 4; k++) {
      // Least corner down (`k` 0, 1), greatest up (2, 3); past the bent box, the window before.
      const up = k >= 2,
        x =
          at === then
            ? (field.before[k & 1]! + (up ? SIDE + 1 : -1)) * PUSH_FIELD_TEXEL
            : !some
              ? up
                ? 0
                : 1
              : up
                ? bent[k]! + PUSH_FIELD_TEXEL
                : bent[k]! - PUSH_FIELD_TEXEL
      roundOutward(box, bits, at + k, x, up)
    }
  if (!wide && !drawn) box.copyWithin(then, to, to + 4)
}
