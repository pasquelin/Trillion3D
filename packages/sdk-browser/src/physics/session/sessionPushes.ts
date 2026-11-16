import type { CommandWriter } from '../../../../sdk-core/src/physics/commands.ts'
import type { ObjectPhysics } from '../../../../sdk-core/src/physics/objectPhysics.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'

/** Numbers kept a push: its kind, its vector, its point. */
const KEPT = 7
/** What a push is: a force through the centre of mass, a force through a point, a torque. */
const KIND = { centre: 0, point: 1, torque: 2 } as const

/**
 * The forces and torques the page applied since a frame last sent its commands, each kept with its
 * body until the next frame sends them (`write`): a body made again meanwhile is pushed in its new
 * slot, one out of the simulation not at all. A push becomes the impulse it gives over the
 * simulated seconds that frame moved the clock by (`StepClock.advanced`), before the steps they
 * owe: a force applied each frame gives `force × t` over any time `t`, whatever the frame rate
 * (a frame owing no step sends it with the next one's), and nothing over a still or paused clock —
 * as the reference engine's force acts over its frame's tick.
 */
export function createPendingPushes() {
  // The bodies pushed, written in place and counted, let go once written, their store kept:
  // emptied by `length = 0`, the list gave its store back and the next push made one, at each frame.
  const bodies: ObjectPhysics[] = []
  let count = 0
  let kept = new Float64Array(KEPT * 8)
  const [vector, place] = [new Float64Array(3), new Float64Array(3)]
  const keep = (body: ObjectPhysics, kind: number, value: XYZLike, point: XYZLike | null) => {
    const at = count * KEPT
    kept = resized(kept, at + KEPT)
    bodies[count++] = body
    kept[at] = kind
    kept[at + 1] = value.x
    kept[at + 2] = value.y
    kept[at + 3] = value.z
    if (!point) return
    kept[at + 4] = point.x
    kept[at + 5] = point.y
    kept[at + 6] = point.z
  }
  return {
    force: (body: ObjectPhysics, force: XYZLike, point: XYZLike | null) =>
      keep(body, point ? KIND.point : KIND.centre, force, point),
    torque: (body: ObjectPhysics, torque: XYZLike) => keep(body, KIND.torque, torque, null),
    /** Every push kept, as the impulse it gives over `seconds`, written to `writer`; none kept. */
    write(writer: CommandWriter, seconds: number) {
      for (let i = 0; i < count && seconds > 0; i++) {
        const body = bodies[i],
          at = i * KEPT
        if (!body._host) continue
        for (let k = 0; k < 3; k++) {
          vector[k] = kept[at + 1 + k] * seconds
          place[k] = kept[at + 4 + k]
        }
        const kind = kept[at]
        if (kind === KIND.torque) writer.angularImpulse(body._index, vector)
        else if (kind === KIND.point) writer.impulseAt(body._index, vector, place)
        else writer.impulse(body._index, vector)
      }
      for (let i = 0; i < count; i++) bodies[i] = undefined as never
      count = 0
    },
  }
}
