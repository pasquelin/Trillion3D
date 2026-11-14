// A joint breaks by its bone, not by its capsule (`ragdollFracture.cpp`, `fracture.density`, which
// the `fracture` row sets): the row's blow on the hand breaks the right elbow alone of the test
// humanoid drawn with every capsule half as thick again — a forearm's 4 cm a 6.2 cm one, as a
// heavier build or a coat fits it — at the same masses, as it does of the plain humanoid
// (`ragdollLimitsInPlace.test.ts`): its capsules hold their mass more thinly than a person's, its
// bones are no thicker. The humanoid's own hand, a light part on a wide capsule, has its bone
// narrowed so: the same blow across its forearm, whose hand lags it, breaks its wrist, which its
// capsule's would stand.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { RagdollAsset } from '../../../../sdk-core/src/physics/ragdoll/ragdollAsset.ts'
import {
  ragdollBehaviour,
  type RagdollStimulus,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { withPerson } from './ragdollBehaviour.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'

/** How much wider the thick body's capsules are. */
const THICK = 1.55

/** `asset` with every capsule `THICK` times as wide and as long from end to end — its ends where they
 *  were —, each part's mass its own. */
const thickened = (asset: RagdollAsset): RagdollAsset => ({
  parts: asset.parts.map((part) => ({
    ...part,
    radius: part.radius * THICK,
    halfHeight: Math.max(0, part.halfHeight + part.radius * (1 - THICK)),
  })),
})

/** The joints the `fracture` row's showing — its blow `stimulus`, else its own — breaks, `role side`
 *  each, on the humanoid of `asset` staged as the row stages it, and whether it stands after. */
async function broken(asset: (a: RagdollAsset) => RagdollAsset, stimulus?: RagdollStimulus) {
  const { world, ragdoll } = await staged(ragdollBehaviour('fracture'), asset)
  ragdoll.show('fracture', {}, stimulus)
  world.run(60)
  const parts = ragdoll.parts.filter((part) => part.broken).map((p) => `${p.role} ${p.side}`)
  return { parts, standing: ragdoll.is('standing') }
}

test("the fracture row's blow breaks the elbow alone of a humanoid drawn half as thick again, its bone no thicker", async () => {
  const { parts, standing } = await broken((a) => thickened(withPerson(a)))
  assert.deepEqual(parts, ['lowerArm 1'], 'its right elbow alone')
  assert.ok(standing, 'on its feet')
})

test("the same blow across the humanoid's forearm breaks its wrist alone: a light hand's bone is narrower than its capsule", async () => {
  const { parts } = await broken(withPerson, {
    kind: 'hit',
    role: 'lowerArm',
    side: 1,
    toward: 'back',
    speed: 0.45,
  })
  assert.deepEqual(parts, ['hand 1'], 'its right wrist alone')
})
