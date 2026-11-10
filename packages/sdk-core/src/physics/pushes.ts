import type { XYZLike } from '../world/math/likes.ts'
import type { ObjectPhysics } from './objectPhysics.ts'

/** Refuses three numbers not all finite, naming the body's `field`, before anything reaches the
 *  simulation: a NaN or an infinity there is a body diverged, which the module drops. */
export function assertFinite(field: string, x: number, y: number, z: number) {
  if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)))
    throw new RangeError(`A body's ${field} is three finite numbers: ${x}, ${y}, ${z}.`)
}
export const assertFiniteXyz = (field: string, { x, y, z }: XYZLike) => assertFinite(field, x, y, z)

/** The impulses pushed on bodies no world simulates yet, N·s summed by body: a world makes a body
 *  at the frame after it is added, and takes them then (`takeHeldPush`), as Unreal's body takes an
 *  impulse given the moment its actor spawns. */
const held = new WeakMap<ObjectPhysics, [number, number, number]>()

/** Holds the impulse `x, y, z` pushed on `body` before a world makes it; a zero one is none. */
export function holdPush(body: ObjectPhysics, x: number, y: number, z: number) {
  if (x === 0 && y === 0 && z === 0) return
  const sum = held.get(body)
  if (!sum) return void held.set(body, [x, y, z])
  sum[0] += x
  sum[1] += y
  sum[2] += z
}

/** Whether an impulse waits for `body`'s making (`holdPush`). */
export const holdsPush = (body: ObjectPhysics) => held.has(body)

/** The impulse held for `body` (`holdPush`), taken once as its world makes it; `undefined` when
 *  none waits. */
export function takeHeldPush(body: ObjectPhysics) {
  const sum = held.get(body)
  held.delete(body)
  return sum
}
