/**
 * The test humanoid with an object in its hands (`ragdollActs.h` law 12): its mass, its arms held
 * before its chest (`holding`), and a crate gripped between its hands there (`crateBetweenHands`).
 * Lengths in metres, its front -z.
 */
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { humanoid } from './ragdollHumanoid.fixture.ts'
import { block, tipOf, withPerson } from './ragdollBehaviour.fixture.ts'
import { AHEAD, armsForward, DOWN, frames, rankOf } from './ragdollBehaviourBody.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'
import { FOOTED, withFeet } from './ragdollFeet.fixture.ts'
import type { Ragdoll, RagdollPartControl } from './ragdollTypes.ts'

/** The total of the masses of the parts of `ragdoll`'s asset, kg. */
export const massOf = (ragdoll: { readonly asset: RagdollAsset }) =>
  ragdoll.asset.parts.reduce((sum, part) => sum + part.mass, 0)

/** The test humanoid's mass with a person's joints and hands, kg: what a crate's `mass` is a share
 *  of. */
export const BODY_MASS = massOf({ asset: withPerson(humanoid().asset) })

/** Frames the arms take to their pose before anything is held. */
export const SETTLE = 60

/** The humanoid with hands (`withPerson`) on feet (`withFeet`), tuned for its arm to its hand's
 *  tip, standing, balance on, its arms held before its chest (`armsForward`); a reader of its
 *  status and of the bodies put in `meshes`, and its hands' ranks. A person carries on its feet:
 *  what it holds before it moves its loaded centre forward — 10 kg at its hands some 5 cm —, and
 *  its stance stands that centre over its soles, its pelvis back. On its calves' ends, their
 *  rounding 2.5 cm before where its stance stands its centre, a 5 kg crate at its hands put that
 *  centre on the rim at once as its stand was taken away, and 10 kg past it: no push of the ground
 *  passes ahead of a centre there, nothing but its trunk brought it back, and it bowed and
 *  stepped. */
export async function holding() {
  const meshes: Mesh[] = []
  const body = await standingBody({
    asset: (asset) => withFeet(withPerson(asset)),
    measures: { ...FOOTED, arm: FOOTED.arm + 0.18 },
    animate: (model) => armsForward(model, DOWN, AHEAD),
    meshes,
    settle: SETTLE,
  })
  const { ragdoll, animate } = body
  const hands = [rankOf(ragdoll, 'hand', -1), rankOf(ragdoll, 'hand', 1)]
  return { ...body, animate: animate!, hands, meshes }
}

/** Between the middles of `ragdoll`'s hands `hands` now, and the gap between their inner faces —
 *  each its capsule's radius in from its middle —, m. */
export function betweenHands(ragdoll: Ragdoll, hands: readonly number[]) {
  const [l, r] = hands.map((k) =>
    ragdoll.parts[k].position.clone().add(tipOf(ragdoll, k)).multiplyScalar(0.5),
  )
  const radius = ragdoll.asset.parts[hands[0]].radius
  return { middle: l.clone().add(r).multiplyScalar(0.5), gap: l.distanceTo(r) - 2 * radius }
}

/**
 * The humanoid `holding` a crate of `mass` kg on a stand between its hands, its sides `apart`
 * narrower than the gap between them, gripped at its sides by `hands` at `strength` and `pull` —
 * the right `late` frames after the left —, held 0.6 s: the staging, the crate's side, and its
 * stand's removal.
 */
export async function crateBetweenHands(
  mass: number,
  { hands = [-1, 1] as readonly (-1 | 1)[], strength = 0, pull = 0, late = 0, apart = 0.01 } = {},
) {
  const held = await holding()
  const { world, ragdoll, run, animate, meshes } = held
  const { middle, gap } = betweenHands(ragdoll, held.hands)
  const side = gap - apart,
    high = middle.y - side / 2
  const stand = block(world, [side, high, side], [middle.x, high / 2, middle.z])
  meshes.push(block(world, [side, side, side], middle.toArray(), mass))
  for (const s of hands) {
    if (s === 1) run.run(late, undefined, animate)
    const point = middle.clone().add(new Vector3((s * side) / 2, 0, 0))
    ragdoll.grab(point, { object: meshes[0], hands: s, strength, pull })
  }
  const unstand = () => {
    world.scene.remove(stand)
    world.touch()
  }
  run.run(frames(0.6), undefined, animate)
  return { ...held, side, unstand }
}

/** `point` in `part`'s frame as it stands: where a thing held stands in a hand. */
export const inFrameOf = (part: RagdollPartControl, point: Vector3) =>
  point.clone().sub(part.position).applyQuaternion(new Quaternion().copy(part.quaternion).invert())
