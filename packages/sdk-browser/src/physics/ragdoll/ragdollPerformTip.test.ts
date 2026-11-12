// A tip (the stimulus `Ragdoll.show` gives the 'teeter' row) is sized by the body's capture point
// over its soles: a body with no foot or calf under its centre of mass has none, and is refused
// before anything of it changes — never a push that is not a number, which would poison the
// simulation's bodies.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { placed } from './ragdollReach.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The strikes `ragdoll` queued and not yet written. */
const strikesOf = (ragdoll: Ragdoll) => (ragdoll as RagdollHandle)._strikes

test('a tip shown on a body standing on its calves strikes its trunk, every push a number (no module)', () => {
  const { ragdoll } = placed(true)
  ragdoll.show('teeter')
  const strikes = strikesOf(ragdoll)
  assert.equal(strikes.length, 3, 'its pelvis, spine and chest')
  for (const { impulse, point } of strikes)
    assert.ok([...impulse, ...point].every(Number.isFinite), `${impulse} at ${point}`)
})

test('a tip shown on a body with no leg, or upside down, is refused: no strike queued, its reflexes as they were (no module)', () => {
  const legless = placed(true)
  const legs = new Set(['thigh', 'calf'])
  legless.ragdoll.setAsset({ parts: legless.asset.parts.filter(({ role }) => !legs.has(role)) })
  const upturned = placed(true)
  upturned.model.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), Math.PI)
  for (const [what, { ragdoll }] of [
    ['legless', legless],
    ['upside down', upturned],
  ] as const) {
    ragdoll.reflexes = { teeter: 0.25 }
    assert.throws(() => ragdoll.show('teeter'), /no foot or calf under its centre of mass/, what)
    assert.deepEqual([strikesOf(ragdoll).length, ragdoll.reflexes.teeter], [0, 0.25], what)
  }
})
