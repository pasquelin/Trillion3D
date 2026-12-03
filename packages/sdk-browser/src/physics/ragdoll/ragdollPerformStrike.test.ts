import test from 'node:test'
import assert from 'node:assert/strict'
import { RAGDOLL_STATUS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import {
  RAGDOLL_DAMPING,
  RAGDOLL_REFLEXES,
  type RagdollReflexName,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollSpec.ts'
import { GRAVITY_PRESETS } from '../../../../sdk-core/src/physics/options.ts'
import { withoutPart } from './ragdollHumanoid.fixture.ts'
import type { RagdollHandle } from './ragdoll.ts'
import { showBehaviour } from './ragdollPerform.ts'
import { crate, placed as placedOnPage } from './ragdollReach.fixture.ts'

/** A humanoid's ragdoll on the page — made, unless `unmade` —, and the strikes it queues. */
function placed(unmade = false) {
  const { ragdoll, asset } = placedOnPage({ unmade })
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
  assert.ok(point, 'struck at a point, not at its centre of mass')
  const off = Math.hypot(point[0], point[1] - 1.5, point[2] + 0.13)
  assert.ok(off < 1e-6, `struck at ${point.join(', ')}`)
  ragdoll.show('protectHead')
  assert.equal(ragdoll.parts[strikes.at(-1)!.part].role, 'head', "its showing's hit")
})

test("an earlier channel's name given a list of roles is refused under the name written, no rename said (no module)", (t) => {
  // Every option went through the channels' and responses' renames, each said before the list
  // was checked: « "pawn" is now "avatar" », then refused.
  const { ragdoll } = placed()
  const warned = t.mock.method(console, 'warn', () => {})
  assert.throws(() => ragdoll.perform('hit', { role: 'pawn' as never }), /'hit': role is one of/)
  assert.equal(warned.mock.callCount(), 0, 'nothing said of a rename the list refuses')
})

test('shown before its first frame, a row strikes where the animation holds the body, its push whole (no module)', () => {
  const { ragdoll, strikes } = placed(true)
  ragdoll.show('hit')
  const [{ part, point, impulse }] = strikes
  assert.ok(point, 'struck at a point, not at its centre of mass')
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
  ragdoll.setAsset(withoutPart(asset, ragdoll.part('lowerArm', -1).index))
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

test("a row's blow given a point strikes the part nearest it there, and tells the part it struck (no module)", () => {
  const { ragdoll, strikes } = placed()
  // Inside its head's capsule, which rises from its joint.
  const head = ragdoll.part('head')
  const at = { x: head.position.x, y: head.position.y + 0.15, z: head.position.z }
  // Compared by identity: a part told whole by a failed `equal` is the scene printed.
  assert.ok(ragdoll.perform('hit', { at }) === head, 'perform tells the part struck')
  const last = strikes.at(-1)!
  assert.deepEqual([last.part, last.point], [head.index, [at.x, at.y, at.z]])
  assert.ok(ragdoll.perform('shot', { at }) === head, 'a shot too')
  assert.ok(ragdoll.perform('crouch') === undefined, 'a row that strikes nothing tells none')
  assert.throws(() => ragdoll.perform('crouch', { at }), /takes no 'at'/, 'nor takes a point')
})

test('a row of a tuning group sets the values given and its own, leaving the others as the page set them (no module)', () => {
  const { ragdoll } = placed()
  ragdoll.tuning = { aim: { reach: 0.5 }, slip: { calm: 5 } }
  ragdoll.perform('aimSettings')
  assert.equal(ragdoll.tuning.aim.reach, 0.5, 'a value it was not given: the page’s')
  ragdoll.perform('aimSettings', { reach: 0.7 })
  assert.equal(ragdoll.tuning.aim.reach, 0.7, 'one given: set')
  ragdoll.perform('iceSlip')
  const { felt, calm } = ragdoll.tuning.slip
  assert.deepEqual([felt, calm], [1, 5], 'its own set, no other')
})

test('a hanging body is off its feet; each hand tells its own grip; asked what may wake it, it is settled no more until the simulation answers (no module)', () => {
  // The simulation's: an animated one is held by its animation, whatever its bodies told.
  const { ragdoll } = placedOnPage({ mode: 'active' })
  const handle = ragdoll as RagdollHandle
  handle._told(RAGDOLL_STATUS.hanging | RAGDOLL_STATUS.leftGripping)
  assert.deepEqual(
    [ragdoll.is('standing'), ragdoll.is('gripLeft'), ragdoll.is('gripRight')],
    [false, true, false],
  )
  handle._told(RAGDOLL_STATUS.rested)
  assert.ok(ragdoll.settled, 'at rest')
  ragdoll.act('crouch')
  assert.ok(!ragdoll.settled && !ragdoll.is('settled'), 'asked an act: not yet answered')
  handle._told(RAGDOLL_STATUS.rested)
  assert.ok(!ragdoll.settled, 'a state from before the act was written')
  handle._woken = 1
  handle._told(RAGDOLL_STATUS.rested)
  assert.ok(ragdoll.settled, 'the state after it was written: answered')
})

test('its reflexes and its damping go back to their defaults, nothing sent when they are there (no module)', () => {
  const { ragdoll } = placed()
  ragdoll.reflexes = { balance: 0, getUp: 0 }
  ragdoll.damping = { linear: 2 }
  const handle = ragdoll as RagdollHandle
  const asks = handle._asks
  ragdoll.resetReflexes()
  ragdoll.resetDamping()
  const { balance, getUp } = RAGDOLL_REFLEXES
  assert.deepEqual(
    [ragdoll.reflexes.balance, ragdoll.reflexes.getUp, ragdoll.damping.linear],
    [balance.default, getUp.default, RAGDOLL_DAMPING.linear.default],
  )
  assert.equal(handle._asks, asks + 2, 'each asked once')
  ragdoll.resetReflexes()
  assert.equal(handle._asks, asks + 2, 'at their defaults: nothing asked')
})

test('a tip on a body with no sole left — its calves torn off — is refused, nothing queued (no module)', () => {
  const { ragdoll, strikes } = placed()
  const calves = ragdoll.parts.filter((part) => part.role === 'calf')
  const torn = calves.reduce((bits, part) => bits | (1 << part.index), 0)
  ;(ragdoll as RagdollHandle)._told(RAGDOLL_STATUS.torn, 0, torn)
  const queued = strikes.length
  const tip = { kind: 'tip', toward: 'front', past: 0.1 } as const
  assert.throws(() => ragdoll.show('balance', {}, tip), /no foot or calf under its centre/)
  assert.equal(strikes.length, queued, 'nothing queued')
})

test("a showing's throw is aimed under the gravity of the world it is shown in: the same way across, its rise the fall it makes up (no module)", () => {
  const { page, ragdoll } = placedOnPage()
  const ball = crate(0, 1, -3, page)
  const thrown = (gravity: number) => {
    const throwing = { kind: 'throw', speed: 2 } as const
    showBehaviour(ragdoll as RagdollHandle, 'balance', { object: ball }, throwing, {
      gravity,
      throwAt: 0.72,
    })
    return ball.physics!.velocity.clone()
  }
  const [earth, moon] = [thrown(GRAVITY_PRESETS.earth), thrown(1.62)]
  assert.ok(Math.hypot(earth.x - moon.x, earth.z - moon.z) < 1e-9, 'the same way across')
  // Aloft as long — its speed across the ground the same —, it rises by half the gravity it meets
  // over that time.
  const root = ragdoll.parts[0].position
  const time = Math.hypot(root.x, root.z + 3) / Math.hypot(earth.x, earth.z)
  const more = 0.5 * (GRAVITY_PRESETS.earth - 1.62) * time
  assert.ok(
    Math.abs(earth.y - moon.y - more) < 1e-6,
    `${earth.y - moon.y} m/s more on earth, ${more}`,
  )
})
