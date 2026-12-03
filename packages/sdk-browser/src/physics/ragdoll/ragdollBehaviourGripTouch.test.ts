// What a reaching hand meets (`ragdollGrab.cpp` laidAt, closeOn, touched, grip;
// `ragdollTargets.cpp` ragdollHolds): it lays its end on what it reaches for and grips it where it
// touches it — a point of the world asked inside a table's top, of a box or of triangles, is
// gripped on the top; a bar's middle, on the bar, which taken away leaves the hand holding
// nothing —; another ragdoll's part, which that ragdoll's joints move, it grips by a point, which
// that part turns about in the hand.
// Realism: a hand put on a table rests on it, never in it; a hand holding another's forearm lets it
// turn as that arm rises, as fingers closed round a wrist do.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { block, tipOf } from './ragdollBehaviour.fixture.ts'
import { frames, jointOf, n, rankOf, turnBetween } from './ragdollBehaviourBody.fixture.ts'
import { standingBody } from './ragdollBehaviourShot.fixture.ts'
import { staged, stagingOf } from './ragdollBehaviourStand.fixture.ts'
import { forearmGripped, GRIP_WAIT } from './ragdollGrip.fixture.ts'

/** Seconds it holds once it grips. */
const HOLD = 1
/** A high table before its right side, its top 1.2 m up — a top 1 m up lies 0.55 m under the
 *  shoulder, past the 0.53 m arm —; the point asked `INTO` under its top, (0, −0.38, −0.3) from the
 *  right shoulder (0.18, 1.55, 0): 0.48 m, within reach; how far a tip may sink into the top — the
 *  contact's own give —, metres. */
const TABLE = { size: [0.6, 1.2, 0.4], at: [0.18, 0.6, -0.35] }
const TOP = 1.2
const INTO = 0.03
const SUNK = 0.01

test("a point of the world 3 cm into a table's top, of a box or of triangles: its tip stops on the top, never 1 cm in, and grips it", async () => {
  for (const triangles of [false, true]) {
    const { world, ragdoll, run } = await standingBody()
    const table = block(world, TABLE.size, TABLE.at)
    if (triangles) table.physics = { type: 'static', shape: { type: 'triangles' } }
    run.run(1)
    ragdoll.grab(new Vector3(0.18, TOP - INTO, -0.3), { hands: 1 })
    const lower = rankOf(ragdoll, 'lowerArm', 1)
    let deepest = -Infinity
    run.run(frames(GRIP_WAIT + HOLD), () => {
      deepest = Math.max(deepest, TOP - tipOf(ragdoll, lower).y)
    })
    const told = triangles ? 'of triangles' : 'of a box'
    assert.ok(deepest <= SUNK, `a table ${told}: its tip ${n(deepest)} m into the top`)
    assert.ok(run.has(S.gripping), `a table ${told}: it never gripped the top`)
  }
})

/** Frames run once the bar is gone: its body leaves the world at the next step, the grips on it
 *  open there. */
const GONE = 6
/** How far a trigger volume's faces stand off the bar it lies around, metres: past the 1 cm within
 *  which a hand touches what it grabs (`ragdollGrab.cpp` TOUCH), a hand laid on them touches no
 *  bar. */
const AROUND = 0.05

// A bar's point asked is its middle, inside it: closed there in the open, the hand's tip was drawn
// into the bar to its middle — 15 mm in, its whole half side — and its contact, past the world's
// slop, pushed it back out against the grip, which bore that push with the body's weight: a light
// hold tired, and a hanging one let go in 5.8 s, 10.4 s by the grip's law. A static sensor around
// the bar, even on a channel that stops a ragdoll's parts — the plain trigger only senses them,
// and no cast of theirs meets it —, stops none of them: laid on its face, in the air, a hand
// touched nothing it may grip and never closed.
test('both hands asked a bar’s middle, bare or inside a static sensor, grip the bar they touch, never the air in it nor a sensor: the bar taken out of the world, they let go', async () => {
  for (const sensor of [false, true]) {
    const { world, ragdoll } = await staged(ragdollBehaviour('holdBar'))
    const bar = stagingOf(world)!.nodes.get('bar')![0] as Mesh
    if (sensor) {
      const size = bar.geometry.computeBoundingBox().getSize().toArray()
      const volume = block(
        world,
        size.map((side) => side + 2 * AROUND),
        bar.position.toArray(),
      )
      volume.quaternion.copy(bar.quaternion)
      volume.physics = { type: 'static', sensor: true, collision: { profile: 'solid' } }
    }
    ragdoll.show('holdBar')
    world.run(frames(GRIP_WAIT))
    const told = sensor ? 'a bar inside a sensor' : 'a bare bar'
    assert.ok(
      ragdoll.is('gripLeft') && ragdoll.is('gripRight'),
      `${told}: it took hold with both hands`,
    )
    bar.removeFromParent()
    world.touch()
    world.run(GONE)
    assert.ok(
      !ragdoll.is('gripping'),
      `${told}: its bar gone, a hand still holds the air where it was`,
    )
  }
})

/** How far over its right shoulder the other aims its right arm, metres: from out sideways its
 *  forearm turns some 1.3 rad to up. The first's forearm, holding a point of it from its own
 *  shoulder, turns its own way: a quarter of that, 0.3 rad, tells a point grip from a fixed one,
 *  which keeps the two forearms' turns within the joint's give. */
const RAISED = 1
const TURNS = 0.3

test("its right hand gripping another standing ragdoll's forearm, that arm aimed upward: the forearm turns in its hand about the point it holds", async () => {
  const { a, b, run, forearm } = await forearmGripped(true)
  const own = rankOf(a.ragdoll, 'lowerArm', 1)
  const inHand = () =>
    new Quaternion()
      .copy(a.ragdoll.parts[own].quaternion)
      .invert()
      .multiply(b.ragdoll.parts[forearm].quaternion)
  const gripped = inHand()
  const shoulder = jointOf(b.ragdoll, rankOf(b.ragdoll, 'upperArm', 1))
  b.ragdoll.aim(shoulder.add(new Vector3(0, RAISED, 0)), 1)
  let turned = 0
  run.run(frames(HOLD), () => {
    turned = Math.max(turned, turnBetween(gripped.elements, inHand().elements))
  })
  assert.ok(!run.fell.has(S.gripping), 'its grip opened as the other arm rose')
  assert.ok(turned >= TURNS, `the forearm it holds turned ${n(turned)} rad in its hand`)
})
