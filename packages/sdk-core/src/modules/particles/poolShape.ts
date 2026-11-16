/**
 * A PARTICLE POOL'S SHAPE (`ParticlePoolSpec`): its capacity, its births an image and the space its
 * particles live in, checked as one, and the move of its particles' frame when the space switches
 * (`ParticlePool.reshape`). Niagara reallocates an emitter's data in place when its maximum count
 * changes, the live particles kept where they fit, and re-expresses them when its simulation space
 * does: the renderer does the same at its next image (`modules/particles/gpu/poolReshape.ts`), so an effect
 * edited while it plays never leaves the screen.
 */
import {
  conjugateQuaternion,
  multiplyQuaternion,
  rotateByQuaternion,
} from '../../../../math/src/quaternion/quaternion.ts'

/** The largest pool the ring's 32-bit slot arithmetic holds; the device bounds it below that, by
 *  the storage buffer its state takes (the renderer refuses a pool past it, `PARTICLE_CAPACITY`). */
const MAX_CAPACITY = 2 ** 31

/** Where a pool's particles live: `world`, left where they were born when the emitter moves;
 *  `local`, carried with the emitter's place and turn. */
export type ParticleSpace = 'world' | 'local'

/** How a pool is shaped; each can be changed while it lives (`ParticleHandle.update`). */
export interface ParticlePoolSpec {
  /** Particles the pool holds, as many as the device's storage buffers hold; births past it
   *  overwrite the oldest. A change keeps the newest live particles that fit, nothing redrawn
   *  from the start. */
  capacity: number
  /** Births one image may take: as many as the pool holds by default, 1 to `capacity`; a stalled
   *  frame's rate past it is dropped (`dropped`). */
  emitPerFrame?: number
  /** Where the particles live: `world`, left where they were born when the emitter moves; `local`,
   *  carried with the emitter's place and turn. A switch leaves the live particles where they
   *  stand, from then on in the other space. @defaultValue "world" */
  space?: ParticleSpace
}

/** A pool's shape, every field resolved. */
export type PoolShape = Required<ParticlePoolSpec>

/** `spec`'s shape, its births an image as many as it holds where it names none; refused by name
 *  unless a pool takes it. */
export function poolShape(spec: ParticlePoolSpec): PoolShape {
  const { capacity, emitPerFrame = capacity, space = 'world' } = spec
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > MAX_CAPACITY)
    throw new Error(`PARTICLE_CAPACITY: a pool holds 1 to ${MAX_CAPACITY} particles`)
  if (!Number.isInteger(emitPerFrame) || emitPerFrame < 1 || emitPerFrame > capacity)
    throw new Error('PARTICLE_EMISSION: a pool takes 1 to `capacity` births a frame')
  if (space !== 'world' && space !== 'local')
    throw new Error("PARTICLE_SPACE: a pool's particles live in 'world' or 'local' space")
  return { capacity, emitPerFrame, space }
}

/** The move of a pool's particles from the frame they were last stepped in to the one they live in
 *  now: a turn, a unit quaternion `x, y, z, w`, then a shift. A velocity takes the turn alone. */
export type FrameMove = { readonly turn: Float64Array; readonly shift: Float64Array }

/** A move that leaves every particle where it is. */
export const stillFrame = (): FrameMove => ({
  turn: Float64Array.of(0, 0, 0, 1),
  shift: new Float64Array(3),
})

/** Sets `move` back to none, its particles re-expressed. */
export function settleFrame(move: FrameMove) {
  move.turn.set(STILL)
  move.shift.fill(0)
}

const STILL = [0, 0, 0, 1],
  turn = new Float64Array(4),
  shift = new Float64Array(3),
  held = new Float64Array(3)

/**
 * Composes into `move`, after what it holds, the switch to `space` of a pool whose emitter stands at
 * `origin`, turned by `orientation`, its world-space positions from `anchor`: to `local`, a point
 * `p` from the anchor becomes `q⁻¹ (p + anchor − origin)`; to `world`, a point `p` of the emitter's
 * frame becomes `q p`, from the anchor the caller then puts at `origin`. Nothing allocated.
 */
export function switchFrame(
  move: FrameMove,
  space: ParticleSpace,
  origin: ArrayLike<number>,
  orientation: ArrayLike<number>,
  anchor: ArrayLike<number>,
) {
  if (space === 'local') {
    conjugateQuaternion(turn, orientation)
    rotateByQuaternion(
      shift,
      turn,
      anchor[0] - origin[0],
      anchor[1] - origin[1],
      anchor[2] - origin[2],
    )
  } else {
    turn.set(orientation)
    shift.fill(0)
  }
  // `t (m p + s) + u`: the move held first, then this one.
  rotateByQuaternion(held, turn, move.shift[0], move.shift[1], move.shift[2])
  for (let axis = 0; axis < 3; axis++) move.shift[axis] = held[axis] + shift[axis]
  multiplyQuaternion(move.turn, turn, move.turn)
}
