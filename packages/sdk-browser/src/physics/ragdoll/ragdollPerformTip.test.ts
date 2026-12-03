// A tip (the stimulus `Ragdoll.show` gives the 'teeter' row) is sized by the body's capture point
// over its soles, its centre of mass weighed as the module weighs it: a body with no foot or calf
// under its centre of mass has none, and is refused before anything of it changes — never a push
// that is not a number, which would poison the simulation's bodies.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { G, lowestOf } from './ragdollBehaviour.fixture.ts'
import { placed } from './ragdollReach.fixture.ts'
import { massCentre } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The strikes `ragdoll` queued and not yet written. */
const strikesOf = (ragdoll: Ragdoll) => (ragdoll as RagdollHandle)._strikes

test('a tip shown on a body standing on its calves strikes its trunk, every push a number (no module)', () => {
  const { ragdoll } = placed({ unmade: true })
  ragdoll.show('teeter')
  const strikes = strikesOf(ragdoll)
  assert.equal(strikes.length, 3, 'its pelvis, spine and chest')
  for (const { impulse, point } of strikes) {
    assert.ok(point, 'a blow on its capsule, never a push at its centre of mass')
    assert.ok([...impulse, ...point].every(Number.isFinite), `${impulse} at ${point}`)
  }
})

test("a tip's push is sized by the centre of mass the module runs, its masses as the page makes them (no module)", () => {
  const { ragdoll } = placed({ unmade: true })
  ragdoll.show('teeter')
  const push = strikesOf(ragdoll)
    .reduce((all, { impulse }) => all.add(new Vector3(...impulse)), new Vector3())
    .length()
  // In its T pose every part stands on z = 0 and its calves straight down: the capture point starts
  // over the calves' line, a calf's radius behind their front, and is carried `past` legs beyond.
  const calf = ragdoll.part('calf', 1).index
  const { stimulus } = ragdollBehaviour('teeter')
  const past = stimulus.kind === 'tip' ? stimulus.past : Number.NaN
  const ahead = ragdoll.asset.parts[calf].radius + past * ragdoll.measures.leg
  const mass = ragdoll.asset.parts.reduce((all, part) => all + part.mass, 0)
  const omega = push / (mass * ahead)
  // Its centre's height over its soles, as the module weighs the parts (`partMasses`).
  const height = massCentre(ragdoll).y - lowestOf(ragdoll, calf)
  const sized = G / omega ** 2
  assert.ok(
    Math.abs(sized - height) < 1e-3,
    `pushed for a centre ${sized.toFixed(4)} m over its soles; the module's stands ${height.toFixed(4)} m`,
  )
})

test('a tip shown on a body with no leg, or upside down, is refused: no strike queued, its reflexes as they were (no module)', () => {
  const legless = placed({ unmade: true })
  const legs = new Set(['thigh', 'calf'])
  legless.ragdoll.setAsset({ parts: legless.asset.parts.filter(({ role }) => !legs.has(role)) })
  const upturned = placed({ unmade: true })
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
