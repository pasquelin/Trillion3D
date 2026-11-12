/**
 * The rows a body shows by its hands (`ragdollActs.h` law 11) as a test reads them beside the
 * engine's own staging (`staged`, `ragdollStage.ts`): the rungs of a row's ladder, where a hanging
 * start's hands take hold of its row's bar (`holdsOf`), the test world's ground taken from under a
 * body standing, and a body hung by its hands at a test's own grip. Lengths in metres, a frame one
 * fixed step; the humanoid's front -z, its right +x.
 */
import assert from 'node:assert/strict'
import type { RagdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STAGING } from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { GROUND } from './ragdoll.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { block, HUMANOID, until, type World } from './ragdollBehaviour.fixture.ts'
import { needOf, stagingOf } from './ragdollBehaviourStand.fixture.ts'
import { frameOf, pointOf } from './ragdollPerform.ts'
import { holdsOf } from './ragdollScenery.ts'
import type { Ragdoll, RagdollGrabOptions } from './ragdollTypes.ts'

/** A rung's square section on the test humanoid, m (`RAGDOLL_STAGING.ground.rung`). */
export const RUNG = RAGDOLL_STAGING.ground.rung.default * HUMANOID.leg

/** The rungs of the ladder staged in `world`, lowest first: none for a world with none. */
export const rungsOf = (world: World) => (stagingOf(world)?.nodes.get('ladder') ?? []) as Mesh[]

/** Where `ragdoll`'s hands take hold of `row`'s bar as a hanging start does (`holdsOf`): each under
 *  its shoulder on the bar's line, `up` heights over its soles and `front` heights ahead of them. */
export function barHolds(ragdoll: Ragdoll, row: RagdollBehaviour) {
  const { up, front } = needOf(row, 'bar')
  const middle = pointOf(ragdoll, frameOf(ragdoll), ragdoll.measures, { right: 0, up, front })
  return holdsOf(ragdoll as RagdollHandle, middle as Vector3)
}

/** `world`'s ground taken from under `ragdoll`: laid again, as wide, a hanging start's drop
 *  (`RAGDOLL_STAGING.start.hangDrop`) of its height lower. */
export function lowerGround(world: World, ragdoll: Ragdoll) {
  const { ground } = world
  const drop = RAGDOLL_STAGING.start.hangDrop.default * ragdoll.measures.height
  world.scene.remove(ground)
  block(world, GROUND, [0, ground.position.y - drop, 0])
  world.touch()
}

/**
 * `ragdoll`, settled on its feet in `world`, hung by its hands: it takes hold of `left` and
 * `right` overhead, each hand its own (`grab`, with `options`), and once both grip, the ground
 * goes lower (`lowerGround`): it hangs — else `what` fails.
 */
export function hang(
  world: World,
  ragdoll: Ragdoll,
  [left, right]: readonly Vector3[],
  options: RagdollGrabOptions = {},
  what = 'it',
) {
  ragdoll.grab(left, { ...options, hands: -1 })
  ragdoll.grab(right, { ...options, hands: 1 })
  const gripping = () => ragdoll.is('gripLeft') && ragdoll.is('gripRight')
  assert.ok(until(world, gripping, 3), `${what}: it took hold with both hands first`)
  lowerGround(world, ragdoll)
  assert.ok(
    until(world, () => ragdoll.is('hanging'), 2),
    `${what}: it hung by its hands first`,
  )
}
