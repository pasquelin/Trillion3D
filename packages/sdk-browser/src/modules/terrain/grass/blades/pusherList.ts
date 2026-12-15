import { NEAR_BODY_FLOATS, type NearCharacter } from '../../../../physics/bodies/engine.ts'
import type { MeadowPushers } from './pushersApi.ts'
import { MAX_PUSHERS, PUSH_FIELD_SIDE, PUSH_FIELD_TEXEL } from './pushWgsl.ts'

/** Metres about the eye a pusher is looked for within: the field's corner. */
export const PUSHER_REACH = ((PUSH_FIELD_SIDE * PUSH_FIELD_TEXEL) / 2) * Math.SQRT2

/** A view's pushers of a frame (`gatherPushers`): `count` of `floats`, `NEAR_BODY_FLOATS` each
 *  (`x, y, z, radius, vx, vz`), and the bodies' scratch the physics writes. Made once a view. */
export type PusherList = {
  readonly floats: Float32Array
  readonly bodies: Float32Array
  count: number
}

export const createPusherList = (): PusherList => ({
  floats: new Float32Array(MAX_PUSHERS * NEAR_BODY_FLOATS),
  bodies: new Float32Array(MAX_PUSHERS * NEAR_BODY_FLOATS),
  count: 0,
})

/** Where a frame's pushers come from: the meadows' page pushers (`createMeadowPushers`), the
 *  physics' moving bodies and possessed character (`PhysicsSession.bodiesNear`, none without
 *  physics), the character `world.controls` hold in hand where no physics runs — a body that
 *  stands where it was put (`createRestingBody`), its controller's feet, velocity and capsule —,
 *  the ground's height under a point (none: every pusher is taken as on the ground), and the
 *  tallest blade, in metres, which a sphere above the ground must reach down to. */
export type PusherSources = {
  readonly pages: readonly MeadowPushers[]
  readonly bodiesNear: ((x: number, z: number, r: number, out: Float32Array) => number) | null
  readonly character: NearCharacter | null
  readonly groundAt: ((x: number, z: number) => number) | null
  readonly reachUp: number
}

/**
 * The radius over which a sphere of `radius` whose centre stands `gap` metres above the ground
 * meets blades up to `reachUp` metres tall: its widest section within the blades' layer, `radius`
 * where its centre lies within it, 0 where it passes above or below.
 */
export function footprintRadius(radius: number, gap: number, reachUp: number) {
  const d = Math.max(0, gap - reachUp, -gap)
  return d >= radius ? 0 : Math.sqrt(radius * radius - d * d)
}

/**
 * The frame's pushers about the eye at `(eyeX, eyeZ)`, `seconds` of the world's clock after the frame
 * before, into `list` (`MAX_PUSHERS` at most): the page's first, then the character, then the
 * physics' bodies; each radius the part of its sphere that meets the blades (`footprintRadius`), a pusher
 * that meets none left out. Their count. Allocates nothing.
 */
export function gatherPushers(
  list: PusherList,
  eyeX: number,
  eyeZ: number,
  seconds: number,
  sources: PusherSources,
) {
  const { floats, bodies } = list,
    { pages, bodiesNear, character, groundAt, reachUp } = sources
  let n = 0
  for (let k = 0; k < pages.length; k++)
    n = pages[k].write(floats, n, eyeX, eyeZ, PUSHER_REACH, seconds)
  // The physics lists its own character; with none running, the one in hand stands on its own.
  if (!bodiesNear && character && n < MAX_PUSHERS) {
    const { feet, velocity } = character,
      radius = character.settings.capsuleRadius,
      o = n++ * NEAR_BODY_FLOATS
    floats[o] = feet[0]
    floats[o + 1] = feet[1] + radius
    floats[o + 2] = feet[2]
    floats[o + 3] = radius
    floats[o + 4] = velocity[0]
    floats[o + 5] = velocity[2]
  }
  if (bodiesNear) {
    const found = bodiesNear(eyeX, eyeZ, PUSHER_REACH, bodies)
    for (let b = 0; b < found && n < MAX_PUSHERS; b++, n++)
      for (let k = 0; k < NEAR_BODY_FLOATS; k++)
        floats[n * NEAR_BODY_FLOATS + k] = bodies[b * NEAR_BODY_FLOATS + k]
  }
  let kept = 0
  for (let p = 0; p < n; p++) {
    const o = p * NEAR_BODY_FLOATS
    const x = floats[o],
      z = floats[o + 2]
    const radius = groundAt
      ? footprintRadius(floats[o + 3], floats[o + 1] - groundAt(x, z), reachUp)
      : floats[o + 3]
    if (!(radius > 0)) continue
    const w = kept * NEAR_BODY_FLOATS
    if (w !== o) for (let k = 0; k < NEAR_BODY_FLOATS; k++) floats[w + k] = floats[o + k]
    floats[w + 3] = radius
    kept++
  }
  list.count = kept
  return kept
}
