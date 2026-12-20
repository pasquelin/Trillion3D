import { length3 } from '../../../../math/src/vector/vector.ts'

/** Metres past what its speed carries a debris: how deep a contact pushes it back out, and what a
 *  moved static body may push it by. */
const MARGIN = 1

/** How far a body is at most from where it was launched: `speed`, the fastest its launch makes it, spin
 *  turned into travel included; `scale`, its share of the gravity; `size`, its own reach. */
export type Launched = {
  readonly at: readonly number[]
  readonly speed: number
  readonly scale: number
  readonly size: number
  readonly since: { readonly time: number; readonly fall: number; readonly far: number }
}

/**
 * How far debris may have gone, known with no read of the GPU. Among static bodies nothing but gravity
 * gives a body speed: after a time it is no faster than its launch and the whole fall make it, however
 * it bounced, and no farther than that speed carried it.
 */
export function createDebrisReach(gravity: ArrayLike<number>) {
  let time = 0,
    /** The speed, then the distance, of a body falling since the session's start. */
    fall = 0,
    far = 0
  return {
    /** `seconds` more are about to be simulated. */
    pass(seconds: number) {
      fall += length3(gravity[0], gravity[1], gravity[2]) * seconds
      far += fall * seconds
      time += seconds
    },
    launch: (
      at: readonly number[],
      linear: ArrayLike<number>,
      angular: ArrayLike<number>,
      scale: number,
      size: number,
    ): Launched => ({
      ...{ at, scale: Math.abs(scale), size, since: { time, fall, far } },
      speed:
        length3(linear[0], linear[1], linear[2]) +
        size * length3(angular[0], angular[1], angular[2]),
    }),
    /** The farthest `one` may reach from where it was launched, metres. */
    of({ speed, scale, size, since }: Launched) {
      const passed = time - since.time
      return size + MARGIN + speed * passed + scale * (far - since.far - since.fall * passed)
    },
  }
}
