/**
 * A scene of the catalogue's needs built in a test world for a body not made yet, by the engine's
 * own scenery (`ragdollScenery.ts`): at the origin, its front -z, sized by the test humanoid's
 * measures and mass, laid at once — a slope, a trampoline's bed a test then makes its body on.
 * Lengths in metres.
 */
import type { RagdollNeed } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { stagingValues } from '../../../../sdk-core/src/physics/ragdoll/ragdollStaging.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { HUMANOID, type World } from './ragdollBehaviour.fixture.ts'
import { BODY_MASS } from './ragdollBehaviourObjects.fixture.ts'
import { buildNeed, layScenery, sceneryAt } from './ragdollScenery.ts'
import { stageWorld } from './ragdollStageWorld.fixture.ts'

/** The test humanoid as a scenery is sized by: its measures, its soles' front (`toe`: its calves'
 *  ends, as round as they are), its mass. */
const BODY = { ...HUMANOID, toe: 0.05, mass: BODY_MASS }

/** `needs` built at the origin of `world` and laid, about a place heading as `turn` about up — the
 *  body's own, its front -z, by default —: how high a body stands on them (`stand`), and what each
 *  built (`nodes`). */
export function sceneOf(world: World, needs: readonly RagdollNeed[], turn = new Quaternion()) {
  const s = sceneryAt(world.scene, new Vector3(), turn, BODY, stagingValues(), stageWorld(world))
  for (const need of needs) buildNeed(s, need)
  layScenery(s)
  world.touch()
  return s
}

/** A slope under the origin rising `angle` radians toward its front (`sceneOf`) — that front
 *  turned `turn` about up —, of `friction` — the ground's own, 0.7, by default. Returns how high
 *  its top stands at the origin, m. */
export function slope(world: World, angle: number, friction?: number, turn?: Quaternion) {
  const s = sceneOf(world, [{ kind: 'slope', angle }], turn)
  const [slab] = s.nodes.get('slope')! as Mesh[]
  if (friction !== undefined) slab.physics = { type: 'static', friction }
  return s.stand
}
