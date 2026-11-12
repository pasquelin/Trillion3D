import { writeDividedVector3From } from '../../../math/src/vector/vector.ts'
import { alignUp } from '../../../math/src/scalar/integers.ts'
import { matrixAtRenderOrigin } from '../../../math/src/projection/renderOrigin.ts'
import { copyMatrix4, multiplyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../math/src/matrix/matrix4Inverse.ts'
import { composeMatrix4 } from '../../../math/src/matrix/matrix4Compose.ts'
import { conjugateQuaternion } from '../../../math/src/quaternion/quaternion.ts'
import { rotateVectorByQuaternion } from '../../../math/src/quaternion/rotateVector.ts'
import type { ParticleBlend, ParticlePool } from '../../../sdk-core/src/fluids/particles.ts'
import { ADD_ONE, KEEP } from '../blend/equations.ts'
import { BLEND_EQUATIONS } from '../materials/surface/materialBlending.ts'
import { BAKE_LAYOUT } from '../lighting/toneBakeWgsl.ts'
import { fieldLayout } from '../gpu/core/fieldLayout.ts'
import { wgslStruct } from '../../../math/src/wgsl/decl.ts'
import { cameraForward } from '../camera/forward.ts'

/** The words the particle draw gives a pool, one table for the shader's `Draw` struct and the
 *  words written into it: a clip matrix from the pool's origin and its inverse, made in double
 *  precision; the view's right, up and forward axes in the world (`writeViewAxes`), the softness
 *  and the display scale in the room the axes leave; how the image shows the pool — display curve,
 *  unlit flag, pre-exposure and the size it draws —, a copy of the tone table's baking words
 *  (`BAKE_LAYOUT`) which a disc drawn on display values shows its colour through, and the factor
 *  its colour and opacity reach at death; the ring's next birth number, its capacity and the seed,
 *  which give a slot's particle its birth number and its draws (`gpu/flipbookWgsl.ts`), its
 *  picture's grid, frames, rate and start frames, and where it lies in its arena — its member, the
 *  first of its slots, the first rows of its curves and of its mesh's corners among the arena's
 *  tables (`writePlaceDraw`). The words of the view's clip plane, from the pool's origin, follow
 *  them where a module cuts at it (`writeDrawWords`). */
const DRAW_FIELDS = [
  ['clip', 'mat4x4f'],
  ['unclip', 'mat4x4f'],
  ['right', 'vec3f'],
  ['softness', 'f32'],
  ['up', 'vec3f'],
  ['exposure', 'f32'],
  ['forward', 'vec3f'],
  ['curve', 'f32'],
  ['unlit', 'f32'],
  ['preExposure', 'f32'],
  ['drawn', 'vec2f'],
  ['bake', { wgsl: BAKE_LAYOUT.name, words: BAKE_LAYOUT.words, align: BAKE_LAYOUT.align }],
  ['ending', 'vec4f'],
  ['stretch', 'f32'],
  ['born', 'u32'],
  ['capacity', 'u32'],
  ['seed', 'u32'],
  ['flip', 'vec4f'],
  ['startFrame', 'vec2f'],
  ['member', 'u32'],
  ['base', 'u32'],
  ['curves', 'u32'],
  ['corners', 'u32'],
] as const
const PLAIN = fieldLayout('Draw', DRAW_FIELDS),
  CLIPPED = fieldLayout('Draw', DRAW_FIELDS, 'clipPlane:vec4f,')
/** Each field's first word in a pool's words. */
export const DRAW = PLAIN
/** The declaration of the struct `Draw`, ended by the view's clip plane in a module that cuts at it, which
 *  a program lists. */
export const drawStruct = (clipped: boolean) =>
  wgslStruct('Draw', [], (clipped ? CLIPPED : PLAIN).wgsl)
/** The first word of the view's clip plane, after the table's. */
const PLANE_AT = DRAW.words
/** The words of a pool's draw, the clip plane's four included. */
export const DRAW_FLOATS = PLANE_AT + 4
/** Bytes a pool's draw words take, a dynamic offset's 256 apart. */
const DRAW_STRIDE = alignUp(DRAW_FLOATS * 4, 256)
/** The dynamic offsets of a pool's two draws of an image, each into its own words: the image's,
 *  then the alpha holdout's (`gpu/webgpuParticleDraw.ts`). */
export const DRAW_SLOTS = [[0], [DRAW_STRIDE]] as const
/** Bytes of a pool's draw words, both slots. */
export const DRAW_BYTES = DRAW_STRIDE * DRAW_SLOTS.length

/** Each blend's factors on the translucency target, one table for both draws, the layers' own
 *  (`../materials/surface/materialBlending.ts`): smoke, its colour premultiplied by its coverage,
 *  covers as an alphaComposite layer does; fire adds its light and leaves the transmittance as an
 *  additive layer does, its colour already weighed by the coverage. The composition lays the
 *  pixel's coverage over the image (`composeTranslucency`). */
export const BLENDS: Record<ParticleBlend, GPUBlendState> = {
  additive: { color: ADD_ONE, alpha: KEEP },
  premultiplied: BLEND_EQUATIONS.alphaComposite,
}

type Vec = ArrayLike<number>
const NO_PLANE: Vec = [0, 0, 0, 0],
  NO_FADE: Vec = [1, 1, 1, 1],
  UNIT = Float64Array.of(1, 1, 1),
  ONE_FRAME = [1, 1] as const
const [clip, unclip, frame] = [0, 0, 0].map(() => new Float64Array(16))
const looking = new Float64Array(3),
  turned = new Float64Array(3),
  back = new Float64Array(4)

/** The vector at `at` of `v` turned back by the unit quaternion `q`, its inverse turn, into `out` —
 *  which may be `v` where `at` is 0: `out` is written from its first word —: a world vector in a
 *  local-space pool's frame, read where it is turned (`rotateVectorByQuaternion`). */
export const turnedBack = (out: Float64Array, q: ArrayLike<number>, v: ArrayLike<number>, at = 0) =>
  rotateVectorByQuaternion(out, conjugateQuaternion(back, q), v, at)
/** The view's right, up and forward axes in the world, the last `writeViewAxes` wrote. */
const axes = new Float64Array(9)
const AXIS_WORDS = [DRAW.at.right, DRAW.at.up, DRAW.at.forward]

/** Writes the first `count` numbers of `from` into `out` from word `at`, one at a time: the
 *  builtin `set` allocates for some kinds of `from`, and a frame's path allocates nothing. */
function writeAll(out: Float32Array, at: number, from: ArrayLike<number>, count: number) {
  for (let i = 0; i < count; i++) out[at + i] = from[i]
}

/** The camera's world matrix as `writeViewAxes` last read it, as doubles of one kind. */
const camera = new Float64Array(16)

/** Writes the view's axes into `out`, for every pool the image draws: the world directions of the
 *  camera's right and up, which a disc is spread along, and of the way it looks, along which the
 *  soft edge is measured, each of unit length, from the camera's `world` matrix — read once into
 *  `camera`, whatever kind of array the view holds it in. A local-space pool's words turn them
 *  into its frame (`writeDrawWords`). */
export function writeViewAxes(out: Float32Array, world: Vec) {
  for (let i = 0; i < 16; i++) camera[i] = world[i]
  writeDividedVector3From(out, DRAW.at.right, camera, 0)
  writeDividedVector3From(out, DRAW.at.up, camera, 4)
  writeAll(out, DRAW.at.forward, cameraForward(looking, camera), 3)
  for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) axes[a * 3 + c] = out[AXIS_WORDS[a] + c]
}

/** Writes the view's axes turned into a local-space pool's frame, by the inverse of its turn. */
function writeTurnedAxes(out: Float32Array, q: Float64Array) {
  for (let a = 0; a < 3; a++) {
    turnedBack(turned, q, axes, a * 3)
    writeAll(out, AXIS_WORDS[a], turned, 3)
  }
}

/** The words last written and their view as unsigned integers; and each words' view, made once
 *  for them: two draws' words written in turn — two worlds' — make none an image. */
let viewed: Float32Array | undefined,
  uints: Uint32Array = new Uint32Array(0)
const views = new WeakMap<Float32Array, Uint32Array>()

/** `out`'s words as unsigned integers. */
function uintsOf(out: Float32Array) {
  if (viewed === out) return uints
  let view = views.get(out)
  if (!view) views.set(out, (view = new Uint32Array(out.buffer, out.byteOffset, out.length)))
  viewed = out
  return (uints = view)
}

/** Where a pool lies in its arena (`gpu/arena.ts`), as its draw's state holds it: its member, its
 *  slots, and the rows of its curves and of its mesh's corners among the arena's tables, if any. */
type Place = {
  member: number
  slots: { start: number }
  curveRows?: { start: number }
  cornerRows?: { start: number }
}

/** Writes into `out` where a pool lies in its arena, `place`: its member, the first of its slots
 *  (`base`), and the first rows of its `curves` and of its mesh's `corners` among the arena's
 *  tables, 0 for none — nothing reads them. */
export function writePlaceDraw(out: Float32Array, place: Place) {
  const words = uintsOf(out)
  words[DRAW.at.member] = place.member
  words[DRAW.at.base] = place.slots.start
  words[DRAW.at.curves] = place.curveRows?.start ?? 0
  words[DRAW.at.corners] = place.cornerRows?.start ?? 0
}

/** Writes the words a slot's particle draws its picture's frame and its mesh's tumble by: the ring's
 *  next birth number `born`, its capacity and the seed (`gpu/flipbookWgsl.ts`), the picture's grid,
 *  frames, rate and start frames. */
function writeFrameWords(out: Float32Array, pool: ParticlePool, born: number) {
  const book = pool.spawn.flipbook
  if (!book && !pool.spawn.mesh) return
  const words = uintsOf(out)
  words[DRAW.at.born] = born
  words[DRAW.at.capacity] = pool.capacity
  words[DRAW.at.seed] = pool.seed
  if (!book) return
  const grid = book.grid ?? ONE_FRAME,
    columns = grid[0],
    rows = grid[1],
    start = book.startFrame ?? 0,
    at = DRAW.at.flip
  out[at] = columns
  out[at + 1] = rows
  out[at + 2] = book.frames ?? columns * rows
  out[at + 3] = book.rate ?? 30
  out[DRAW.at.startFrame] = typeof start === 'number' ? start : start[0]
  out[DRAW.at.startFrame + 1] = typeof start === 'number' ? start : start[1]
}

/** The image's `viewProj` as a local-space pool's clip reads it, and as a world-space pool's reads
 *  it with its inverse: held apart, an image of local pools alone inverts nothing. Each starts as
 *  NaN, the inverse too, as `invertMatrix4` makes it of a matrix of NaN. */
const localViewProj = new Float64Array(16).fill(Number.NaN),
  inverted = new Float64Array(16).fill(Number.NaN),
  inverse = new Float64Array(16).fill(Number.NaN)
/** The two matrices `poolClip` writes, one object for every call. */
const sight = { clip, unclip } as const

/** Copies `viewProj` into `into` where it is another matrix — one whose numbers differ, a zero's
 *  sign and a NaN told apart (`Object.is`) —: `into` then holds its numbers, bit for bit, as
 *  doubles in one kind of array, the one every product below reads. Whether it copied. */
function held(into: Float64Array, viewProj: Vec) {
  let same = true
  for (let i = 0; i < 16 && same; i++) same = Object.is(into[i], viewProj[i])
  if (!same) copyMatrix4(into, viewProj)
  return !same
}

/** The inverse of `viewProj`, in double precision, made again only for another matrix (`held`):
 *  `inverted` holds the matrix it is the inverse of. */
function inverseOf(viewProj: Vec) {
  if (held(inverted, viewProj)) invertMatrix4(inverse, inverted)
  return inverse
}

/** `pool`'s clip matrix from the image's world `viewProj` and its inverse, in double precision, from
 *  its frame — a world-space pool's anchor, a local-space pool's place and turn now —: two
 *  matrices rewritten at each call, the draw's and a colliding step's (`gpu/collisionWgsl.ts`),
 *  from the image's matrix as `held` keeps it: every array read is a `Float64Array`. The image's
 *  inverse is a world-space pool's alone: a local-space pool inverts its own clip. */
export function poolClip(pool: ParticlePool, viewProj: Vec) {
  if (pool.space === 'local') {
    held(localViewProj, viewProj)
    composeMatrix4(frame, pool.origin, pool.orientation, UNIT)
    multiplyMatrix4(clip, localViewProj, frame)
    invertMatrix4(unclip, clip)
    return sight
  }
  // `viewProj · T(o)` and its inverse `T(−o) · viewProj⁻¹`: the inverse taken once an image, each
  // pool's its rows moved by its anchor times the last.
  const viewInverse = inverseOf(viewProj),
    o = pool.anchor
  matrixAtRenderOrigin(clip, inverted, o)
  for (let c = 0; c < 16; c += 4) {
    for (let r = 0; r < 3; r++) unclip[c + r] = viewInverse[c + r] - o[r] * viewInverse[c + 3]
    unclip[c + 3] = viewInverse[c + 3]
  }
  return sight
}

/** Writes `pool`'s draw words into `out` from the image's world `viewProj` and the view's clip
 *  plane `plane` — `dot(xyz, p) + w` at least 0 drawn in the world, none for all zeros — moved to
 *  the pool's frame, in double precision: a world-space pool's particles are from its anchor, a
 *  local-space pool's from the emitter's place and turn now. The view's axes (`writeViewAxes`) and
 *  how the image shows the pool are the same for every pool, a local pool's axes turned with it.
 *  `born`, the ring's next birth number (`PoolRing.born`), gives each slot its particle's. */
export function writeDrawWords(
  out: Float32Array,
  pool: ParticlePool,
  viewProj: Vec,
  plane: Vec = NO_PLANE,
  born = 0,
) {
  const local = pool.space === 'local',
    o = local ? pool.origin : pool.anchor
  poolClip(pool, viewProj)
  if (local) writeTurnedAxes(out, pool.orientation)
  else
    for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) out[AXIS_WORDS[a] + c] = axes[a * 3 + c]
  writeAll(out, DRAW.at.clip, clip, 16)
  writeAll(out, DRAW.at.unclip, unclip, 16)
  out[DRAW.at.softness] = pool.spawn.softness
  writeAll(out, DRAW.at.ending, pool.spawn.fade ?? NO_FADE, 4)
  out[DRAW.at.stretch] = pool.spawn.stretch ?? 0
  writeFrameWords(out, pool, born)
  // The plane in the pool's frame: its normal turned back, its offset moved to the frame's origin.
  if (local) {
    turnedBack(turned, pool.orientation, plane)
    writeAll(out, PLANE_AT, turned, 3)
  } else for (let c = 0; c < 3; c++) out[PLANE_AT + c] = plane[c]
  out[PLANE_AT + 3] = plane[3] + plane[0] * o[0] + plane[1] * o[1] + plane[2] * o[2]
}
