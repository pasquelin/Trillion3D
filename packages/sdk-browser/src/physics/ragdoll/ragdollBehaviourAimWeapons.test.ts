// Weapons aimed (`aim`, `weapon`; `ragdollReflexes.h` law 10, `ragdollAim.cpp`): the line of fire
// through the point; a supported weapon shouldered and held level, the other hand on its support;
// a weapon in each hand, each on its own point. Realism: a person aims a pistol at arm's length on
// the eye line and a rifle from the shoulder, upright, the other hand under its fore-end, both
// steady under the weapon's weight; with two pistols each hand takes its own target; aiming does
// not unbalance the body; floating, nothing bearing it, the weapon's weight turns the body.
import test from 'node:test'
import assert from 'node:assert/strict'
import { joint } from '../../../../sdk-core/src/physics/joint/joint.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import {
  block,
  centreOf,
  HUMANOID,
  lineOf,
  pointOf,
  STEP,
  tipOf,
} from './ragdollBehaviour.fixture.ts'
import { at, DEG, deg, n, placed, rankOf, tuned, wayTo } from './ragdollBehaviourBody.fixture.ts'
import {
  aimBody,
  aiming,
  armed,
  FAR,
  LEFT_PISTOL,
  most,
  muzzleOff,
  PISTOL,
  RIFLE,
  settledAfter,
  xyz,
} from './ragdollBehaviourAim.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How far the centre of mass of the body and its weapon may move across the ground as it aims,
 *  metres: its stance moves its hips to keep it over its feet as the arm and the weapon come
 *  forward. */
const CENTRE_DRIFT = 0.03
/** How far a shouldered rifle may roll off upright, radians: a canted rifle throws its shots. */
const CANT_MOST = 5 * DEG
/** Seconds it aims, read by the tests that run their own body. */
const AIMED = 3

/** Asserts the weapon held still and the body standing as `aimed` ran: over its last second the
 *  hand turning under 1 rad/s — the weapon does not jerk the arm —, no stumble, and the centre of
 *  mass of the body and its weapon within `CENTRE_DRIFT` of where it stood. */
function standsSteady({ frames, run }: Awaited<ReturnType<typeof aiming>>) {
  const spin = most(frames.slice(-60), 'spin')
  assert.ok(spin < 1, `settled, its hand turned at ${n(spin)} rad/s at most: the weapon jerks it`)
  assert.ok(!run.rose.has(S.stumbling), `it stumbled at ${at(run.rose.get(S.stumbling))}`)
  const drift = most(frames, 'drift')
  assert.ok(drift <= CENTRE_DRIFT, `with its weapon its centre moved ${n(drift)} m`)
}

test('a pistol in the hand: its muzzle line within 2° of the point, the hand still, the body standing 3 s', async () => {
  const aimed = await aiming(wayTo(Math.PI / 4, 0), PISTOL)
  const muzzle = most(aimed.frames.slice(settledAfter(aimed.sweep)), 'muzzle')
  assert.ok(muzzle <= 2 * DEG, `its muzzle line ${deg(muzzle)} off at most`)
  standsSteady(aimed)
})

// The right arm asked alone, or both arms asked one point as `aim(p)` asks them: either way the
// bare left hand holds the fore-end.
for (const [asked, side] of [
  ['aim(p, 1)', 1],
  ['aim(p), both arms', 0],
] as const)
  test(`a rifle shouldered, ${asked}, the left hand under its fore-end: its muzzle line within 2°, upright within 5°, the left tip within 5 cm of the support, the wrist at aim.shouldered`, async () => {
    const aimed = await aiming(wayTo(0, 0), RIFLE, 0, side)
    const after = aimed.frames.slice(settledAfter(aimed.sweep))
    const [muzzle, cant] = [most(after, 'muzzle'), most(after, 'cant')]
    assert.ok(muzzle <= 2 * DEG, `its muzzle line ${deg(muzzle)} off at most`)
    assert.ok(cant <= CANT_MOST, `the rifle rolled ${deg(cant)} off upright at most`)
    const support = most(after, 'support')
    assert.ok(support <= 0.05, `the left hand's tip ${n(support)} m from the fore-end at most`)
    const shouldered = tuned('aim.shouldered') * HUMANOID.arm
    for (const frame of after)
      assert.ok(
        Math.abs(frame.out - shouldered) <= 0.1 * shouldered,
        `the wrist ${n(frame.out)} m from the shoulder, ${n(shouldered)} ±10 % asked`,
      )
    standsSteady(aimed)
  })

/** A bag the left hand carries, jointed to it: its size, m, and mass, kg; how far from the rifle's
 *  fore-end that hand stays, at least, metres. */
const BAG = { size: [0.2, 0.25, 0.1], mass: 2 }
const OFF_FORE_END = 0.15

test('a rifle shouldered while the left hand carries a bag jointed to it: that hand keeps to its joint, off the fore-end', async () => {
  const body = await aimBody()
  const { world, ragdoll, run } = body
  const left = rankOf(ragdoll, 'hand', -1)
  const bag = block(world, BAG.size, pointOf(ragdoll, left, [-0.2, 0, 0]).toArray(), BAG.mass)
  world.wanted.add(joint.fixed(ragdoll.part(left), bag, { collide: false }))
  world.touch()
  const rifle = armed(body, 1, RIFLE)
  ragdoll.aim(centreOf(ragdoll, rankOf(ragdoll, 'head')).add(wayTo(0, 0).multiplyScalar(FAR)), 1)
  let [nearest, frame] = [Infinity, 0]
  run.run(Math.round(AIMED / STEP), () => {
    if (++frame < settledAfter(Math.PI / 2)) return
    const support = placed(run.poses[rifle], xyz(RIFLE.support ?? [0, 0, 0]))
    nearest = Math.min(nearest, tipOf(ragdoll, left).distanceTo(support))
  })
  assert.ok(nearest >= OFF_FORE_END, `the carrying hand came ${n(nearest)} m from the fore-end`)
})

/** Two points 30° either side of straight ahead, `FAR` from its eyes. */
const SPREAD = Math.PI / 6

/** The two points `SPREAD` either side of straight ahead, `FAR` from `ragdoll`'s eyes now. */
function spread(ragdoll: Ragdoll) {
  const eye = centreOf(ragdoll, rankOf(ragdoll, 'head'))
  return [-SPREAD, SPREAD].map((aside) => eye.clone().add(wayTo(aside, 0).multiplyScalar(FAR)))
}

test('two pistols, aim(P1, -1) then aim(P2, 1) in one frame: each muzzle line within 2° of its own point', async () => {
  const body = await aimBody()
  const { ragdoll, run } = body
  const guns = [LEFT_PISTOL, PISTOL]
  const held = [armed(body, -1, guns[0]), armed(body, 1, guns[1])]
  const points = spread(ragdoll)
  ragdoll.aim(points[0], -1)
  ragdoll.aim(points[1], 1)
  const [from, off] = [settledAfter(Math.PI / 2), [0, 0]]
  let frame = 0
  run.run(Math.round(AIMED / STEP), () => {
    if (++frame < from) return
    for (const s of [0, 1])
      off[s] = Math.max(off[s], muzzleOff(run.poses[held[s]], guns[s], points[s]))
  })
  for (const s of [0, 1])
    assert.ok(
      off[s] <= 2 * DEG,
      `the ${s ? 'right' : 'left'} muzzle line ${deg(off[s])} off its own point at most`,
    )
})

// One pistol named for both hands, each arm asked its own point: one hand holds it, the right; the
// left, its hand turned for a line it does not hold and stopped by its wrist, pulls it nowhere.
test('one pistol named for both hands, aim(P1, -1) then aim(P2, 1): held once, by the right hand, its muzzle line within 2° of P2', async () => {
  const body = await aimBody()
  const { ragdoll, run, meshes } = body
  const held = armed(body, 1, PISTOL)
  const line = { muzzle: { x: PISTOL.muzzle, y: 0, z: 0 }, direction: { x: 1, y: 0, z: 0 } }
  ragdoll.weapon(-1, { object: meshes[held], ...line })
  const points = spread(ragdoll)
  ragdoll.aim(points[0], -1)
  ragdoll.aim(points[1], 1)
  let [off, frame] = [0, 0]
  run.run(Math.round(AIMED / STEP), () => {
    if (++frame >= settledAfter(Math.PI / 2))
      off = Math.max(off, muzzleOff(run.poses[held], PISTOL, points[1]))
  })
  assert.ok(off <= 2 * DEG, `its muzzle line ${deg(off)} off the right hand's point at most`)
})

/** How far a floating body's chest may turn from upright as its bare arm aims, rad; how much
 *  further a pistol's 1 kg at arm's length turns it, at least: the weight's some 7 N·m about their
 *  centre, on some 12 kg·m², turns a free body some 2.7 rad over the aim's 3 s. */
const BARE_TURN = 0.3
const PISTOL_TURN = 1

// What the body is asked to weigh is its own: the world's gravity still pulls what it holds, and a
// body that floats has nothing to bear that weight against — its holds give it no turn of its whole
// (`takeBack`): the weight turns the two about their centre, as a diver's held weight turns him.
test("weightless, a pistol in its hand weighs as the world makes it: the floating body turns under it, the pistol's side down, where it aims bare upright", async () => {
  /** The floating body aiming 45° aside, with the pistol or bare: its chest's most turn from
   *  upright, and how far its up leans to its right at the end. */
  const turned = async (pistol: boolean) => {
    const body = await aimBody()
    const { ragdoll, run } = body
    ragdoll.act('weightless')
    run.run(30)
    if (pistol) armed(body, 1, PISTOL)
    const chest = rankOf(ragdoll, 'chest')
    const eye = centreOf(ragdoll, rankOf(ragdoll, 'head'))
    ragdoll.aim(eye.add(wayTo(Math.PI / 4, 0).multiplyScalar(FAR)), 1)
    let most = 0
    run.run(Math.round(AIMED / STEP), () => {
      most = Math.max(most, Math.acos(Math.min(1, lineOf(ragdoll, chest).y)))
    })
    return { most, right: lineOf(ragdoll, chest).x }
  }
  const [bare, held] = [await turned(false), await turned(true)]
  assert.ok(bare.most <= BARE_TURN, `bare, its chest turned ${deg(bare.most)} from upright`)
  assert.ok(
    held.most >= bare.most + PISTOL_TURN && held.right > 0,
    `with the pistol, its chest turned ${deg(held.most)}, its up ${n(held.right)} to its right`,
  )
})
