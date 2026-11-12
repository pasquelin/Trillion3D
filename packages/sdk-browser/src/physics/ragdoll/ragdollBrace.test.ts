import test from 'node:test'
import assert from 'node:assert/strict'
import { bareTerrain } from '../../terrain/terrainFrame.fixture.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { personJoints } from './ragdollPerson.fixture.ts'
import { contactsOver, heard, NO_REFLEXES, shove } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { minOf } from '../../../../math/src/sequence/lists.ts'

/** The ranks of `ragdoll`'s forearms: the humanoid's hands are their tips. */
const forearms = (ragdoll: Ragdoll) =>
  ragdoll.parts.filter((p) => p.role === 'lowerArm').map((p) => p.index)

test('falling forward, its hands reach the ground before its chest and stay on it as it comes down onto them', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  // A person's shoulders and elbows: the humanoid's 45° cones hold its arms out to its sides, stiff
  // struts at their limits that touch only once its chest is down to them, the trunk pivoting on
  // them and lifting them; a person's arm reaches under its shoulder and bends at the elbow.
  ragdoll.setAsset(personJoints(ragdoll.asset))
  const told = heard(ragdoll)
  world.run(2)
  ragdoll.mode = 'active'
  world.run(20)
  shove(ragdoll, [0, 0, -1], 180)
  const chest = ragdoll.part('chest').index
  const { first, heights } = contactsOver(world, ragdoll, 150, chest)
  const hand = minOf(forearms(ragdoll).map((k) => first[k]))
  assert.ok(hand < Infinity, 'a hand reached the ground')
  assert.ok(hand < first[chest], `the hands touched first (frame ${hand}, chest ${first[chest]})`)
  const low = minOf(forearms(ragdoll).map((k) => heights[k]))
  assert.ok(
    first[chest] === Infinity || low <= 0.01,
    `when the chest touches (frame ${first[chest]}), a hand is down (the lower ${low.toFixed(3)} m up)`,
  )
  // Its hands kept down, it braced once for this fall.
  const braced = told.filter((event) => event === 'braced').length
  assert.equal(braced, 1, `it told it braced once (${told})`)
  // Come to lie, its hands brace it no more.
  world.run(60)
  assert.ok(!ragdoll.is('braced'), `lying, it is braced no more (${told})`)
})

/** The frame the head and the forearms first touch the ground, its model dropped head first with
 *  its fall's reflexes `protectHead`, and whether it told a brace. */
async function headFirst(protectHead: number) {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  // Upside down, its head 0.6 m above the ground.
  model.quaternion.set(0, 0, 1, 0)
  model.position.y = 2.45
  ragdoll.reflexes = { ...NO_REFLEXES, protectHead }
  const told = heard(ragdoll)
  world.run(2)
  ragdoll.fall()
  const { first } = contactsOver(world, ragdoll, 90)
  return {
    head: first[ragdoll.part('head').index],
    hands: minOf(forearms(ragdoll).map((k) => first[k])),
    braced: told.includes('braced'),
  }
}

test('a head-first fall keeps the head from striking first when protectHead is on', async () => {
  const bare = await headFirst(0)
  assert.ok(
    bare.head < bare.hands,
    `unprotected, the head strikes first (${bare.head}, ${bare.hands})`,
  )
  const guarded = await headFirst(1)
  assert.ok(
    guarded.hands < guarded.head,
    `guarded, the arms do (${guarded.hands}, ${guarded.head})`,
  )
  // The arms guard the head; the brace, off, never reaches for the ground.
  assert.ok(!guarded.braced, 'guarding its head alone, it braces not')
})

test('a ragdoll whose root is a limb falls limp with its brace, every part finite and whole', async () => {
  const world = await ragdollWorld()
  const { ragdoll } = world.place()
  const { parts } = ragdoll.asset
  const [upper, lower] = [ragdoll.part('upperArm', -1), ragdoll.part('lowerArm', -1)]
  // An arm alone: its upper arm the root, the reach of its brace hanging from no part.
  ragdoll.setAsset({
    parts: [
      { ...parts[upper.index], parent: -1 },
      { ...parts[lower.index], parent: 0 },
    ],
  })
  world.run(2)
  ragdoll.fall()
  world.run(120)
  for (const { position, quaternion } of ragdoll.parts)
    assert.ok(
      [...position.elements, ...quaternion.elements].every(Number.isFinite),
      'a part went non-finite',
    )
  const [shoulder, elbow] = ragdoll.parts.map(({ position }) => position)
  const arm = elbow.distanceTo(shoulder)
  assert.ok(Math.abs(arm - 0.28) < 0.02, `the elbow hangs at the upper arm's end (${arm} m)`)
  assert.ok(shoulder.y < 0.2, `the arm lies on the ground (${shoulder.y.toFixed(3)} m)`)
})

test('falling through a terrain hole, it braces for the ground below, not for the hole', async () => {
  const world = await ragdollWorld()
  // A terrain 32 m a side at 4 m, an 8 m hole in its middle over the ground at 0.
  const { terrain, frame } = bareTerrain({ components: [2, 2], grain: 16 })
  terrain.position.set(-16, 4, -16)
  terrain.writeHoles({ x: 12, z: 12, width: 8, depth: 8 }, new Array(64).fill(1))
  frame([16, 50, 16])
  world.scene.add(terrain)
  const { ragdoll, model } = world.place()
  model.position.y = 4
  const told = heard(ragdoll)
  world.run(2)
  ragdoll.fall()
  let bracedAt = Infinity
  for (let f = 0; f < 120; f++) {
    world.run(1)
    if (bracedAt === Infinity && told.includes('braced')) bracedAt = ragdoll.parts[0].position.y
  }
  const pelvis = ragdoll.parts[0].position.y
  assert.ok(pelvis < 1, `it fell through the hole (its pelvis at ${pelvis.toFixed(2)} m)`)
  assert.ok(bracedAt < 1.5, `it braced for the ground, not the hole (its pelvis at ${bracedAt} m)`)
})
