import { distanceSqVector3, writeDividedVector3 } from '../../../math/src/vector/vector.ts'
import { inverseAtRenderOrigin } from '../../../math/src/projection/renderOrigin.ts'
import { copyMatrix4, multiplyMatrix4 } from '../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../math/src/matrix/matrix4Inverse.ts'
import { composeMatrix4 } from '../../../math/src/matrix/matrix4Compose.ts'
import { rotateByQuaternion } from '../../../math/src/quaternion/quaternion.ts'
import type { ParticleBlend, ParticlePool } from '../../../sdk-core/src/fluids/particles.ts'
import { ADD_ONE, KEEP } from '../blend/equations.ts'
import { BLEND_EQUATIONS } from '../materials/surface/materialBlending.ts'
import { BAKE_LAYOUT } from '../lighting/toneBakeWgsl.ts'
import { fieldLayout } from '../gpu/core/fieldLayout.ts'
import { wgslStruct } from '../../../math/src/wgsl/decl.ts'
import { cameraForward } from '../camera/forward.ts'
import { translucencyPassBit } from '../blend/translucencyPasses.ts'

/** The words the particle draw gives a pool, one table for the shader's `Draw` struct and the
 *  words written into it: a clip matrix from the pool's origin and its inverse, made in double
 *  precision; the view's right, up and forward axes in the world (`writeViewAxes`), the softness
 *  and the display scale in the room the axes leave; how the image shows the pool — display curve,
 *  unlit flag, pre-exposure and the size it draws —, a copy of the tone table's baking words
 *  (`BAKE_LAYOUT`) which a disc drawn on display values shows its colour through, and the factor
 *  its colour and opacity reach at death; the ring's next birth number, its capacity and the seed,
 *  which give a slot's particle its birth number and its draws (`gpu/flipbookWgsl.ts`), and its
 *  picture's grid, frames, rate and start frames. The words of the view's clip plane, from the
 *  pool's origin, follow them where a module cuts at it (`writeDrawWords`). */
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
  UNIT = [1, 1, 1],
  ONE_FRAME = [1, 1] as const
const [clip, unclip, frame, view] = [0, 0, 0, 0].map(() => new Float64Array(16))
const looking = new Float64Array(3),
  turned = new Float64Array(3),
  back = new Float64Array(4)
/** The view's right, up and forward axes in the world, the last `writeViewAxes` wrote. */
const axes = new Float64Array(9)
const AXIS_WORDS = [DRAW.at.right, DRAW.at.up, DRAW.at.forward]

/** Writes the view's axes into `out`, for every pool the image draws: the world directions of the
 *  camera's right and up, which a disc is spread along, and of the way it looks, along which the
 *  soft edge is measured, each of unit length, from the camera's `world` matrix. A local-space
 *  pool's words turn them into its frame (`writeDrawWords`). */
export function writeViewAxes(out: Float32Array, world: Vec) {
  writeDividedVector3(out, DRAW.at.right, world[0], world[1], world[2])
  writeDividedVector3(out, DRAW.at.up, world[4], world[5], world[6])
  out.set(cameraForward(looking, world), DRAW.at.forward)
  for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) axes[a * 3 + c] = out[AXIS_WORDS[a] + c]
}

/** Writes the view's axes turned into a local-space pool's frame, by the inverse of its turn. */
function writeTurnedAxes(out: Float32Array, q: Float64Array) {
  back.set(q)
  for (let c = 0; c < 3; c++) back[c] = -q[c]
  for (let a = 0; a < 3; a++) {
    rotateByQuaternion(turned, back, axes[a * 3], axes[a * 3 + 1], axes[a * 3 + 2])
    out.set(turned, AXIS_WORDS[a])
  }
}

/** The words last written as unsigned integers, a view made again only for other words. */
let viewed: Float32Array | undefined,
  uints: Uint32Array = new Uint32Array(0)

/** Writes the words a slot's particle draws its picture's frame by: the ring's next birth number
 *  `born`, its capacity and the seed (`gpu/flipbookWgsl.ts`), the picture's grid, frames, rate and
 *  start frames. */
function writeFrameWords(out: Float32Array, pool: ParticlePool, born: number) {
  const book = pool.spawn.flipbook
  if (!book) return
  if (viewed !== out) uints = new Uint32Array(out.buffer, out.byteOffset, (viewed = out).length)
  uints[DRAW.at.born] = born
  uints[DRAW.at.capacity] = pool.capacity
  uints[DRAW.at.seed] = pool.seed
  const [columns, rows] = book.grid ?? ONE_FRAME,
    start = book.startFrame ?? 0,
    at = DRAW.at.flip
  out[at] = columns
  out[at + 1] = rows
  out[at + 2] = book.frames ?? columns * rows
  out[at + 3] = book.rate ?? 30
  out[DRAW.at.startFrame] = typeof start === 'number' ? start : start[0]
  out[DRAW.at.startFrame + 1] = typeof start === 'number' ? start : start[1]
}

/** `pool`'s clip matrix from the image's world `viewProj` and its inverse, in double precision, from
 *  its frame — a world-space pool's anchor, a local-space pool's place and turn now —: two
 *  matrices rewritten at each call, the draw's and a colliding step's (`gpu/collisionWgsl.ts`). */
export function poolClip(pool: ParticlePool, viewProj: Vec) {
  if (pool.space === 'local') {
    composeMatrix4(frame, pool.origin, pool.orientation, UNIT)
    multiplyMatrix4(clip, copyMatrix4(view, viewProj), frame)
    invertMatrix4(unclip, clip)
  } else inverseAtRenderOrigin(unclip, clip, viewProj, pool.anchor)
  return { clip, unclip } as const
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
  out.set(clip, DRAW.at.clip)
  out.set(unclip, DRAW.at.unclip)
  out[DRAW.at.softness] = pool.spawn.softness
  out.set(pool.spawn.fade ?? NO_FADE, DRAW.at.ending)
  out[DRAW.at.stretch] = pool.spawn.stretch ?? 0
  writeFrameWords(out, pool, born)
  // The plane in the pool's frame: its normal turned back, its offset moved to the frame's origin.
  back.set(pool.orientation)
  for (let c = 0; c < 3; c++) back[c] = local ? -back[c] : 0
  if (!local) back[3] = 1
  rotateByQuaternion(turned, back, plane[0], plane[1], plane[2])
  out.set(turned, PLANE_AT)
  out[PLANE_AT + 3] = plane[3] + plane[0] * o[0] + plane[1] * o[1] + plane[2] * o[2]
}

const keys: number[] = []

/** Whether `pool` draws: it has particles alive — paused or not —, in one of the set of passes
 *  `passes` (`translucencyPassBit`) where one is given. */
const drawsPool = (pool: ParticlePool, passes?: number) =>
  !pool.refused &&
  pool.liveFor > 0 &&
  (!passes || (passes & translucencyPassBit(pool.spawn.translucencyPass)) !== 0)

/** Whether one of `pools` draws (`drawsPool`). */
export function anyDrawn(pools: readonly ParticlePool[], passes?: number) {
  for (const pool of pools) if (drawsPool(pool, passes)) return true
  return false
}

/** The pools that draw (`drawsPool`), in `into`, far to near from `eye` by origin: one emitter's
 *  smoke over the one behind it, nothing sorted within a pool, nothing allocated. */
export function drawOrder(
  pools: readonly ParticlePool[],
  eye: Vec,
  into: ParticlePool[],
  passes?: number,
) {
  into.length = 0
  for (const pool of pools) {
    if (!drawsPool(pool, passes)) continue
    const key = distanceSqVector3(pool.origin, eye)
    let at = into.length
    for (; at > 0 && keys[at - 1] < key; at--) {
      into[at] = into[at - 1]
      keys[at] = keys[at - 1]
    }
    into[at] = pool
    keys[at] = key
  }
  return into
}
