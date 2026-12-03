import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { advanceMixers } from '../../../../sdk-core/src/world/animation/index.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import type { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { LoadedModel } from '../../session/world/models/loadedModel.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import type { World } from './ragdollBehaviour.fixture.ts'
import { FELLS, getUpClipsOf, heard, shove } from './ragdollReflexes.fixture.ts'
import type { Ragdoll, RagdollGetUpClips, RagdollPartControl } from './ragdollTypes.ts'
import { madeIn } from './ragdollWords.fixture.ts'

/** What `lyingActive` lays besides how its bodies lie: its asset changed first (`asset`, from its
 *  own), and its parts torn off as they lie (`torn`, a bit a part by its rank; none by default). */
export interface Lain {
  asset?: (asset: RagdollAsset) => RagdollAsset
  torn?: (ragdoll: Ragdoll) => number
}

/** An active ragdoll made on the page — of the asset `asset` makes of its own, when given —, its
 *  get-up at 1 by clips of `seconds`, its bodies at rest 2 m along z from the animation — how its
 *  bodies lie before it is told fallen, `lying` setting them when given, its parts `torn` off —: it
 *  rises at the next frame. `frame()` advances its clips first. */
export function lyingActive(
  seconds = 0.1,
  lying?: (ragdoll: Ragdoll) => void,
  { asset, torn }: Lain = {},
) {
  const page = ragdollPage()
  const placed = page.place()
  const { ragdoll } = placed
  if (asset) ragdoll.setAsset(asset(ragdoll.asset))
  const told = heard(ragdoll)
  ragdoll.reflexes = { getUp: 1 }
  ragdoll.getUpClips = getUpClipsOf(seconds)
  ragdoll.mode = 'active'
  const { id } = madeIn(page)
  lying?.(ragdoll)
  const status = RAGDOLL_STATUS.fallen | RAGDOLL_STATUS.rested
  page.tick(id, ragdoll, status, [0, 0, 2], torn?.(ragdoll))
  const frame = () => {
    advanceMixers(page.scene, PHYSICS_STEP)
    page.frame()
  }
  return { page, told, frame, ...placed }
}

/** A quarter turn about the humanoid's right (`+x`; it faces `-z`): its head, over its pelvis as it
 *  stands, behind it. */
export const ON_ITS_BACK = new Quaternion(Math.SQRT1_2, 0, 0, Math.SQRT1_2)

/** `parts` turned by `by` about `about`. */
export function turnParts(parts: readonly RagdollPartControl[], about: Vector3, by: Quaternion) {
  for (const { position, quaternion } of parts) {
    position.sub(about).applyQuaternion(by).add(about)
    quaternion.premultiply(by)
  }
}

/** `ragdoll`'s parts laid flat on its back, turned by a quarter turn about its right about its
 *  pelvis (`lyingActive`'s `lying`): a pose far from its clip's first frame, `getUpClipsOf`'s,
 *  which stands. */
export function onItsBack(ragdoll: Ragdoll) {
  turnParts(ragdoll.parts, ragdoll.parts[0].position.clone(), ON_ITS_BACK)
}

/** The humanoid placed in `world`, its writhe off and its get-up at 1 by the clips `setup` gives
 *  — which may set its model's own animation playing —, stood 20 frames active, then felled
 *  forward: its world, model, asset and ragdoll, what it told, and `clips`, which advances its
 *  clips before a frame's physics, as a world's loop runs them. */
export function felled(
  world: World,
  setup: (model: LoadedModel) => RagdollGetUpClips = () => getUpClipsOf(0.5),
) {
  const placed = world.place()
  const { ragdoll, model } = placed
  const told = heard(ragdoll)
  ragdoll.reflexes = { writhe: 0, getUp: 1 }
  ragdoll.getUpClips = setup(model)
  const clips = () => advanceMixers(world.scene, PHYSICS_STEP)
  world.run(2, clips)
  ragdoll.mode = 'active'
  world.run(20, clips)
  shove(ragdoll, [0, 0, -1], FELLS)
  return { world, told, clips, ...placed }
}
