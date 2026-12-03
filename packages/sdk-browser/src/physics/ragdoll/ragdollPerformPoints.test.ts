import test from 'node:test'
import assert from 'node:assert/strict'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { crate, placed } from './ragdollReach.fixture.ts'
import { ofOp, taken } from './ragdollWords.fixture.ts'

test("'weapon' given an `at` that is no point of the world, or one not finite: a RangeError, and no weapon held (no module)", () => {
  const { page, ragdoll } = placed()
  const gun = crate(0.6, 1.4, 0, page)
  for (const at of [3, 'here', { x: Number.NaN, y: 1, z: 2 }])
    assert.throws(
      () => ragdoll.perform('weapon', { object: gun, at: at as never }),
      /'weapon': at is a point of the world/,
      `at ${String(at)}`,
    )
  page.frame()
  assert.equal(ofOp(taken(page.writer), OP.ragdollWeapon).length, 0, 'a weapon was written')
})

test("rolled onto its side, a row's push to its right goes the same way across the ground, either side of lying flat on it (no module)", () => {
  for (const degrees of [80, 90, 100]) {
    const { model, ragdoll } = placed()
    // Rolled about its front: its hips' line stands up, its chest still faces -z.
    model.quaternion.setFromAxisAngle(new Vector3(0, 0, 1), (degrees * Math.PI) / 180)
    ragdoll.perform('hit', { toward: 'right' })
    const [x, y, z] = (ragdoll as RagdollHandle)._strikes.at(-1)!.impulse
    const way = new Vector3(x, y, z).normalize()
    assert.ok(
      way.distanceTo(new Vector3(1, 0, 0)) < 0.05,
      `rolled ${degrees}°: pushed along ${way.toArray().map((v) => v.toFixed(3))}`,
    )
  }
})

test('a row on a ragdoll not made yet reads its measures once at most, each read measuring it anew; one that needs none reads none (no module)', () => {
  const { ragdoll } = placed({ unmade: true })
  const measures = ragdoll.measures
  let reads = 0
  Object.defineProperty(ragdoll, 'measures', {
    get() {
      reads++
      return measures
    },
  })
  const calls = [
    ["perform('hit')", () => ragdoll.perform('hit'), 1],
    ["perform('grab')", () => ragdoll.perform('grab'), 1],
    ["show('stagger')", () => ragdoll.show('stagger'), 1],
    ["perform('stagger')", () => ragdoll.perform('stagger'), 0],
  ] as const
  const counted = calls.map(([name, call]) => {
    reads = 0
    call()
    return `${name}: ${reads}`
  })
  assert.deepEqual(
    counted,
    calls.map(([name, , count]) => `${name}: ${count}`),
  )
})
