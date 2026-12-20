import { length2 } from '../../../math/src/vector/vector.ts'

/**
 * WHERE A CHARACTER'S BODY FACES: the yaw a model of the character is drawn turned by, in radians
 * from −Z towards −X as the head's yaw. The controller turns it at each step toward the way
 * `bodyFacing` asks, at most `bodyTurnSpeed` radians a second, by the shorter way round.
 *
 * - `wish`, the default: the walk asked — the keys, a stick or a script's walk, turned by the
 *   head's yaw as the body's input is (`readGivenInput`) —, never the way the body goes. A person
 *   faces where they mean to go: pushed into a wall, the engine slides the body along it, and the
 *   body keeps facing the wall. Asked nothing — carried, pushed, slid —, it keeps its way.
 * - `movement`: the body's horizontal velocity, as a ball or a vehicle faces where it goes; under
 *   the engine's stop speed (0.1 m/s) it keeps its way.
 * - `look`: the head's yaw, the body turned with the look.
 */
export type BodyFacing = 'wish' | 'movement' | 'look'

/** Speed under which a body counts as still, m/s: the engine's stop speed (`characterModes.ts`). */
const STILL_SPEED = 0.1
/** Under which a walk wish asks nothing. */
const NO_WISH = 1e-6

/** The yaw `facing` asks of the body this step, radians from −Z towards −X: the horizontal walk
 *  wish `wishX`, `wishZ` (world axes), the horizontal `velocity` or the head's `yaw`; `NaN` where
 *  it asks nothing, so the body keeps its way. */
export function bodyHeading(
  facing: BodyFacing,
  wishX: number,
  wishZ: number,
  velocity: ArrayLike<number>,
  yaw: number,
) {
  if (facing === 'look') return yaw
  if (facing === 'movement')
    return length2(velocity[0], velocity[2]) > STILL_SPEED
      ? Math.atan2(-velocity[0], -velocity[2])
      : NaN
  return length2(wishX, wishZ) > NO_WISH ? Math.atan2(-wishX, -wishZ) : NaN
}

/** The yaw `from` turned toward `to` by the shorter way, at most `speed × delta` radians — at
 *  once where `speed` is 0 —, wrapped to [−π, π]; `from` itself where `to` is `NaN`. */
export function turnToward(from: number, to: number, speed: number, delta: number) {
  if (Number.isNaN(to)) return from
  const short = wrapped(to - from)
  const step = speed > 0 ? Math.min(Math.abs(short), speed * delta) * Math.sign(short) : short
  return wrapped(from + step)
}

/** The angle `a` wrapped to [−π, π]. */
const wrapped = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
