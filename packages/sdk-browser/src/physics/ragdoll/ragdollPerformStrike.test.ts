import test from 'node:test'
import assert from 'node:assert/strict'
import {
  RAGDOLL_REFLEXES,
  type RagdollReflexName,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import { ragdollPage } from './ragdoll.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'

/** A humanoid's ragdoll on the page — made, unless `unmade` —, and the strikes it queues. */
function placed(unmade = false) {
  const page = ragdollPage()
  const { ragdoll, asset } = page.place()
  if (!unmade) page.frame()
  return { ragdoll, asset, strikes: (ragdoll as RagdollHandle)._strikes }
}

test("a row's hit and shot strike the part of their role, on its capsule's side the push comes from (no module)", () => {
  const { ragdoll, strikes } = placed()
  for (const [id, role, side] of [
    ['hit', 'chest', 1],
    ['hit', 'head', 1],
    ['hit', 'lowerArm', -1],
    ['shot', 'chest', 1],
  ] as const) {
    ragdoll.perform(id, { role, side })
    const struck = ragdoll.parts[strikes.at(-1)!.part]
    assert.deepEqual([struck.role, struck.side], [role, role === 'lowerArm' ? side : 0], id)
  }
  // The chest's capsule is 0.15 m above its joint, 0.13 m round; the row's push goes to its back
  // (+z), so it strikes its front.
  const { point } = strikes[0]
  const off = Math.hypot(point[0], point[1] - 1.5, point[2] + 0.13)
  assert.ok(off < 1e-6, `struck at ${point.join(', ')}`)
  ragdoll.show('protectHead')
  assert.equal(ragdoll.parts[strikes.at(-1)!.part].role, 'head', "its showing's hit")
})

test('shown before its first frame, a row strikes where the animation holds the body, its push whole (no module)', () => {
  const { ragdoll, strikes } = placed(true)
  ragdoll.show('hit')
  const [{ part, point, impulse }] = strikes
  const push = Math.hypot(impulse[0], impulse[1], impulse[2])
  assert.equal(ragdoll.parts[part].role, 'chest')
  assert.ok(push > 10, `a push of ${push} N·s`)
  assert.ok(Math.abs(point[1] - 1.5) < 1e-6, `at the chest's height (${point[1]} m)`)
})

test("'limits' scales a role's joints from the asset the page gave: twice is once, 1 gives it back (no module)", () => {
  const { ragdoll, asset } = placed()
  const calf = ragdoll.part('calf', -1).index
  const cone = () => ragdoll.asset.parts[calf].joint.planeHalfCone
  const given = cone()
  ragdoll.perform('limits', { role: 'calf', scale: 0.5 })
  ragdoll.perform('limits', { role: 'calf', scale: 0.5 })
  ragdoll.perform('limits', { role: 'thigh', scale: 2 })
  assert.equal(cone(), given / 2, 'half, whatever was set since')
  ragdoll.perform('limits', { role: 'calf', scale: 1 })
  assert.equal(cone(), given)
  // A calf's cone turned 1.2 rad from the rest pose: scaled up, it stays within a half turn of it.
  const turned = { planeCentre: 1.2, planeHalfCone: 1 }
  const parts = asset.parts.map((part) =>
    part.role === 'calf' ? { ...part, joint: { ...part.joint, ...turned } } : part,
  )
  ragdoll.setAsset({ parts })
  ragdoll.perform('limits', { role: 'calf', scale: 2 })
  const half = cone()
  assert.ok(half <= Math.PI - 1.2 && half > Math.PI - 1.2 - 1e-12, `a half cone of ${half}`)
})

test('shown on a body without the part its row strikes, it throws and the ragdoll is as it was (no module)', () => {
  const { ragdoll, asset } = placed()
  const gone = ragdoll.part('lowerArm', -1).index
  const rank = (k: number) => (k > gone ? k - 1 : k)
  const parts = asset.parts
    .filter((_, k) => k !== gone)
    .map((part) => ({ ...part, parent: part.parent < 0 ? -1 : rank(part.parent) }))
  ragdoll.setAsset({ parts })
  const names = Object.keys(RAGDOLL_REFLEXES) as RagdollReflexName[]
  const reflexes = () => names.map((name) => ragdoll.reflexes[name])
  const before = reflexes()
  // 'activePose' turns every reflex off and makes it active, then hits the left forearm.
  assert.throws(() => ragdoll.show('activePose'), /no part lowerArm on side -1/)
  assert.deepEqual([ragdoll.mode, reflexes()], ['animated', before])
  // A setting on a role the body lacks would set nothing: refused the same.
  assert.throws(() => ragdoll.perform('partStrength', { role: 'foot' }), /no part of role 'foot'/)
})

test("a state or a param named as every object's own is none of them: a RangeError (no module)", () => {
  const { ragdoll } = placed()
  assert.throws(() => ragdoll.is('constructor' as never), /no state 'constructor'/)
  assert.throws(() => ragdoll.perform('hit', { toString: 1 }), /takes no 'toString'/)
})
