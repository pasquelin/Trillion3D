// A standing body caught by its steps (`ragdollReflexes.h` law 1; `ragdollStep.cpp` startStep,
// bears, runsWithout, chooseLeg, closeStance, nameClosing, closedOut, followClosing, reachOf,
// caughtPlace, ownSide, stepReach, strideOf, canStep, runsFrom, closeBehind; `ragdollBalance.cpp`
// balance, landedOn, centreStance, riseFrom; `ragdollDrive.cpp` takeBack, turnedAbout).
// Realism: its holds are its muscles, which give it no momentum of its own — a shove is felt whole,
// slowed only by what the ground's push can take —; shoved as hard as a person takes a step or two
// for, it takes a step or two, whichever way it is shoved, on its calves' ends or on feet, brings
// the foot it left behind to its place beside the other — no step back after —, and stands straight
// and still within a second of its last step — no run of small steps after, no lunge held, no
// trunk left bowed. Shoved harder: ragdollStumbleStepsHard.test.ts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { G, HUMANOID, once, STEP, WAYS } from './ragdollBehaviour.fixture.ts'
import { at, frames, n, reader, tuned } from './ragdollBehaviourBody.fixture.ts'
import { shod } from './ragdollBehaviourShot.fixture.ts'
import { motionOf, needOf, solesHeight, staged } from './ragdollBehaviourStand.fixture.ts'
import { FELT, PUSH, roundingOf, SIDES, shoved } from './ragdollStumbleSteps.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'

/** The humanoid on its calves' ends shoved along `way` at `PUSH` (`shoved`): run once a process
 *  for each way, what it tells read by every test of it. */
const pushed = once(async (way: readonly [number, number, number]) => shoved(way, PUSH))

test('shoved, its holds take none of the shove: over its first frames its centre slows no more than the ground can push it', async () => {
  // Its holds are springs in the world standing for its muscles: they stopped a third of the shove
  // in the step it came — 0.89 m/s to 0.59 at a leg a second —, where the ground's force, passing
  // within its soles and its trunk's lever, half a leg from its centre at most, slows it by
  // g·(half a leg)/h at most (the pendulum's ω² times that reach).
  for (const [name, way] of SIDES) {
    const s = await pushed(way)
    const given = PUSH * HUMANOID.leg
    for (let k = 0; k < FELT; k++) {
      const most = (G * (HUMANOID.leg / 2)) / s.heights[k]
      const least = given - most * (k + 1) * STEP
      assert.ok(
        s.speeds[k] >= least,
        `${name}: ${n(s.speeds[k])} m/s ${k + 1} frames after a shove of ${n(given)} m/s, ${n(least)} at least`,
      )
    }
  }
})

test('throwing the 1.4 kg box it carries at a point before it, it stays on its feet: no step changes its centre’s speed past what the box takes from it and the ground gives it', async () => {
  // A throw is its joints' alone: across the ground its centre feels what the box takes from it
  // while its hand holds it — the box's momentum gained, the other way, over the body's mass — and
  // the ground's push, half a leg from its centre at most (`g·(half a leg)/h` a second). Held by
  // springs in the world, it was carried 0.7 m/s the other way in the step it let go, then
  // 1.2 m/s, three steps on and down.
  const row = ragdollBehaviour('throwObject')
  const { world, ragdoll, object, id } = await staged(row)
  assert.ok(object, 'its scene holds its box')
  const run = reader(world, id, [object])
  run.run(1)
  const ground = solesHeight(ragdoll)
  const mass = massOf(ragdoll),
    box = needOf(row, 'crate').mass * mass
  const motion = motionOf(ragdoll)
  const flat = (v: Vector3) => new Vector3(v.x, 0, v.z)
  let boxAt = run.poses[0].position.clone(),
    boxWas = new Vector3(),
    bodyWas = new Vector3(),
    read = 0,
    worst = 0,
    told = 'none'
  ragdoll.act('throwObject', { at: new Vector3(0, 0, -3 * HUMANOID.height) })
  run.run(frames(row.within), () => {
    motion.read()
    const boxNow = run.poses[0].position.clone()
    const boxSpeed = flat(
      boxNow
        .clone()
        .sub(boxAt)
        .multiplyScalar(1 / STEP),
    )
    const bodySpeed = flat(motion.velocity.clone())
    // Let go of, the box takes nothing more from it: where it comes down is no push on the body.
    const taken = ragdoll.is('gripping')
      ? boxSpeed
          .clone()
          .sub(boxWas)
          .multiplyScalar(-box / mass)
      : new Vector3()
    const off = bodySpeed.clone().sub(bodyWas).sub(taken).length()
    const most = ((G * (HUMANOID.leg / 2)) / (motion.centre.y - ground)) * STEP
    if (read++ > 0 && off - most > worst) {
      worst = off - most
      told = `${at(read)} into the throw its centre's speed changed ${n(off)} m/s past what the box took, ${n(most)} the ground's most`
    }
    boxAt = boxNow
    boxWas = boxSpeed
    bodyWas = bodySpeed
  })
  assert.ok(!run.rose.has(S.lost), `it stays on its feet: ${told}`)
  assert.ok(worst <= 0, told)
})

test('shoved at a leg a second toward its front, its back or either side, it catches itself in a step or two, brings its feet together, and stands straight and still within a second of its last step', async () => {
  // A person is upright and still again within about a second of its last step, its feet as
  // far apart as it stood: the foot it left behind is brought beside the other — a step of its
  // own after the catch, its last, told from the step or two that catch it. Told steady once it
  // has stood so for `balance.steadyTime`. Straight: its trunk within a fifth of the most its hips
  // bend it to catch itself (`balance.hipBend`). Together: as far apart as it stood within its
  // soles' width — closed within its sole's rounding of its place at its ankle (`closeStance`).
  const still = 1 + tuned('balance.steadyTime'),
    straight = tuned('balance.hipBend') / 5
  for (const [name, way] of SIDES) {
    const s = await pushed(way)
    const told = `${name}: ${s.told}`
    const width = 2 * roundingOf(s.ragdoll)
    assert.ok(!s.lost, `its balance kept: ${told}`)
    assert.ok(s.catches >= 1 && s.catches <= 2, `a step or two: ${told}`)
    assert.ok(
      Math.abs(s.apart - s.stood) <= width,
      `its feet ${n(s.apart)} m apart, ${n(s.stood)} as it stood, within ${n(width)}: ${told}`,
    )
    assert.ok(
      (s.stumbled - s.last) * STEP <= still,
      `steady within ${still} s of its last step: ${told}`,
    )
    // Straight from a second after its last step to the end of the watch: its trunk gives back the
    // bend that caught it only as its capture point comes back between its feet, which may outlast
    // its steps and its being told steady.
    const after = s.leans.slice(s.last + frames(1) - s.from)
    assert.ok(after.length >= frames(1), `watched a second at least after that: ${told}`)
    const leaned = maxOf(after)
    assert.ok(
      leaned <= straight,
      `straight a second after its last step, ${n(leaned)} rad at most (${n(straight)}): ${told}`,
    )
  }
})

test('shoved toward its front at a leg a second, one step catches it, and within a second the foot it left behind comes up beside it: no lunge held', async () => {
  // Left in its lunge, a 1.8 m body stood for good 0.4 m astride, its pelvis 5 cm low, its trunk
  // bowed 0.24 rad. A person brings the foot left behind up beside the other within about a
  // second, along the way it was shoved.
  const s = await pushed(WAYS.front)
  const [caught, closed] = s.steps
  assert.ok(!s.lost, `its balance kept: ${s.told}`)
  assert.ok(s.catches === 1 && s.closes, `one step to catch it, one to close its stance: ${s.told}`)
  assert.notEqual(closed.sole, caught.sole, `the foot it left behind closes: ${s.told}`)
  const along = (closed.to!.z - closed.from.z) * WAYS.front[2]
  assert.ok(along > 0, `it comes along the shove's way, ${n(along)} m: ${s.told}`)
  assert.ok(
    (closed.down! - caught.down!) * STEP <= 1,
    `beside it ${at(closed.down! - caught.down!)} after the step that caught it: ${s.told}`,
  )
})

/** How far a landed step carried its sole along `way`, metres: its middle from where it rose to
 *  where it came down. */
const alongOf = (step: { from: Vector3; to?: Vector3 }, way: readonly [number, number, number]) =>
  (step.to!.x - step.from.x) * way[0] + (step.to!.z - step.from.z) * way[2]

test('on feet, shoved aside at a leg a second, it catches itself in a step or two and closes its stance: no step goes back against the shove', async () => {
  // Its first step came down 0.95 m aside, the foot it left behind was set down beside that one as
  // its capture point came to rest 0.15 to 0.2 m short of both, and two steps went back: five in
  // all. A closing step that would leave that point past its stance as its foot comes down is the
  // catch instead (`closeStance`), and the stance it closes after holds it.
  for (const [name, way] of SIDES.slice(2)) {
    const s = await shoved(way, PUSH, undefined, shod)
    const trail = s.steps.map((step) => `sole ${step.sole} ${n(alongOf(step, way))} m along`)
    const told = `${name}: ${trail.join('; ')}; ${s.told}`
    assert.ok(!s.lost, `its balance kept: ${told}`)
    assert.ok(
      s.catches >= 1 && s.catches <= 2 && s.closes,
      `a step or two, then one closing its stance: ${told}`,
    )
    const back = s.steps.filter((step) => alongOf(step, way) < 0)
    assert.equal(back.length, 0, `no step back against the shove: ${told}`)
  }
})
