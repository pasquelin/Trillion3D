import type { GrassPusherReads } from '../../modules/terrain/grass/engine.ts'
import type { NearCharacter } from '../../physics/bodies/engine.ts'

/** What a world's physics answers: its session while it runs, which lists the bodies about a
 *  point (`PhysicsSession.bodiesNear`). */
type PhysicsReads = {
  session(): {
    readonly bodiesNear: NonNullable<GrassPusherReads['bodiesNear']>
  } | null
}

const isTriple = (v: unknown): v is ArrayLike<number> =>
  !!v && typeof (v as ArrayLike<number>).length === 'number' && (v as ArrayLike<number>).length >= 3

/**
 * What pushes a world's blades beside its page pushers (`GrassBladesStore.pushers`), read again
 * at each image, never kept: the physics' session as it runs now — one stopped and started again is
 * the new one, the old one's bodies push nothing —, listing its moving bodies and the possessed
 * character; with no physics running, the character in hand (`inHand`, `controlsInHand`), a body standing where
 * it was put — its feet, its velocity and its capsule's radius —; nothing for a controller that is
 * no character. Allocates nothing: the character's record is one, written in place.
 */
export function grassPushersOf(
  physics: PhysicsReads,
  inHand: () => Record<string, unknown> | null,
) {
  const held = { feet: [0, 0, 0], velocity: [0, 0, 0], settings: { capsuleRadius: 0 } } as {
    feet: ArrayLike<number>
    velocity: ArrayLike<number>
    settings: { capsuleRadius: number }
  }
  return (into: GrassPusherReads) => {
    into.bodiesNear = physics.session()?.bodiesNear ?? null
    into.character = null
    if (into.bodiesNear) return
    const hand = inHand()
    if (!hand || !isTriple(hand.feet) || !isTriple(hand.velocity)) return
    const radius = hand.capsuleRadius
    if (typeof radius !== 'number' || !(radius > 0)) return
    held.feet = hand.feet
    held.velocity = hand.velocity
    held.settings.capsuleRadius = radius
    into.character = held as NearCharacter
  }
}
