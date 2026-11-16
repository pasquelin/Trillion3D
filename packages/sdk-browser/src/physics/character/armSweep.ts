import type {
  ArmProbe,
  CharacterBody,
} from '../../../../sdk-core/src/collision/characterSettings.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { length3 } from '../../../../math/src/vector/vector.ts'
import {
  channelWords,
  resolveCollision,
  type CollisionChannel,
} from '../../../../sdk-core/src/physics/collisionChannels.ts'
import { CAST_AT, CAST_STOP, CAST_WORDS, HIT_AT } from '../../../../sdk-core/src/physics/layout.ts'
import { castFloats, hitFloat, writeCast } from '../raycast.ts'

/** The words of each channel an arm sweeps in: that channel, every channel blocked (Unreal's
 *  `ProbeChannel` probe, `ECC_Camera` by default). */
const channels = new Map<CollisionChannel, readonly number[]>()
function wordsOf(channel: CollisionChannel) {
  let words = channels.get(channel)
  if (!words) {
    words = channelWords(resolveCollision({ objectType: channel }, 'BlockAll'))
    channels.set(channel, words)
  }
  return words
}

/**
 * The sweep of a arm camera (`ArmProbe`, `CharacterBody.probe`): one query written in place, in the
 * channel each sweep names, through the body `self` names when it is asked — the character's capsule,
 * a avatar's one body — or, where `through` names one, every body of an ignore set — a avatar's several
 * (`avatarBodies.ts`) —; `cast` posts it to the worker (`PhysicsSession.castTo`), the answers waiting
 * in the order the worker answers them: the first in a slot of its own, those after it — an arm
 * asks again only once answered — in a queue, so a sweep a frame allocates nothing.
 */
export function createArmProbe(
  cast: (query: Uint32Array, answer: (hit: Uint32Array) => void) => void,
  self: () => number,
  through?: () => number,
): ArmProbe & NonNullable<CharacterBody['probe']> {
  const query = new Uint32Array(CAST_WORDS),
    floats = castFloats(query),
    direction = new Float64Array(3),
    sphere = { type: 'sphere' as const, radius: 0 },
    after: ((clear: number) => void)[] = []
  let first: ((clear: number) => void) | null = null
  query[CAST_AT.stop] = CAST_STOP.channel
  /** The channel whose words the query holds: written again only when a sweep names another. */
  let written: CollisionChannel | null = null
  const heard = (hit: Uint32Array) => {
    const answer = first
    first = after.length ? after.shift()! : null
    answer?.(hit[HIT_AT.body] === NO_INDEX ? 1 : hitFloat(hit, HIT_AT.fraction))
  }
  return (from, to, radius, channel, answer) => {
    for (let k = 0; k < 3; k++) direction[k] = to[k] - from[k]
    const reach = length3(direction[0], direction[1], direction[2])
    if (!(reach > 0)) return answer(1)
    for (let k = 0; k < 3; k++) direction[k] /= reach
    sphere.radius = radius
    if (channel !== written) {
      query.set(wordsOf(channel), CAST_AT.channel)
      written = channel
    }
    writeCast(query, from, direction, reach, self(), sphere, floats)
    if (through) query[CAST_AT.ignoredSet] = through()
    if (first) after.push(answer)
    else first = answer
    cast(query, heard)
  }
}
