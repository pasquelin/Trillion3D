// What stands under its feet beyond its grip (`ragdollReflexes.h` law 14, `ragdollGround.cpp`),
// measured as a person's on the test humanoid: on a floor that sets off, its soles — a person's
// feet — ride it, its weight leant into the floor's gathering speed and still over it at its steady
// speed, and one that sets off harder than its feet hold fells it; a step caught on a low lip it
// did not look for is set down behind it, never on it, and the other foot answers lifted over it,
// where a higher lip catches that one too and it falls onto its hands; shoved toward a kerb it
// steps up onto it; on a slope its feet lie on the ground at their ankles (`slip.slope`), its trunk
// upright. Lengths in metres, a frame one fixed step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import {
  ragdollBehaviour,
  type RagdollNeed,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import {
  angleOf,
  block,
  centreOf,
  HUMANOID,
  lowestOf,
  made,
  minus,
  personJoints,
  STEP,
  tune,
  UP,
} from './ragdollBehaviour.fixture.ts'
import { standActive } from './ragdollBehaviourBodies.fixture.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { slope } from './ragdollBehaviourGround.fixture.ts'
import { shod } from './ragdollBehaviourShot.fixture.ts'
import {
  flatGap,
  needOf,
  solesOf,
  stagingOf,
  staged,
  tiltOf,
} from './ragdollBehaviourStand.fixture.ts'
import { FOOT, FOOTED } from './ragdollFeet.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'

test('on a floor that sets off it rides it: its weight leant into the floor’s gathering speed, still over it at its steady speed, on its feet throughout', async () => {
  const row = ragdollBehaviour('movingFloor')
  // On a person's feet (`shod`): leant into the floor's gathering speed, its centre stands that far
  // ahead of its ankles, over its toes — past the calves' ends the footless humanoid stands on,
  // whose ground pushes no further ahead than those ends: it steps at once and never stops.
  const { world, ragdoll } = await staged(row, shod)
  const most = needOf(row, 'mover').speed * ragdoll.measures.leg
  const [told, soles, pelvis] = [heard(ragdoll), solesOf(ragdoll), ragdoll.parts[0].position]
  // How far its pelvis stands ahead of its soles' middle, along its front.
  const lead = () => (centreOf(ragdoll, soles[0]).z + centreOf(ragdoll, soles[1]).z) / 2 - pelvis.z
  const [rest, from] = [lead(), pelvis.z]
  // The floor as its scene drives it, along its front (−z).
  const [deck] = stagingOf(world)!.nodes.get('mover') as Mesh[]
  const start = deck.position.z
  let speed: number
  let [gone, leaned, over, last] = [0, 0, 0, pelvis.z]
  ragdoll.show('movingFloor')
  for (let f = 0; f < frames(row.within); f++) {
    const was = deck.position.z
    world.run(1)
    speed = (was - deck.position.z) / STEP
    gone = start - deck.position.z
    if (speed < most) leaned = Math.max(leaned, lead() - rest)
    // Over its last second, at the floor's steady speed: its own speed over the floor.
    if ((f + 1) * STEP > row.within - 1)
      over = Math.max(over, Math.abs((last - pelvis.z) / STEP - speed))
    last = pelvis.z
  }
  const went = from - pelvis.z
  const said = `it went ${n(went)} m, the floor ${n(gone)}; leant ${n(leaned)} m ahead of its feet; ${n(over)} m/s over the floor at the end (${told})`
  assert.ok(!told.includes('lostBalance'), `on its feet throughout: ${said}`)
  assert.ok(Math.abs(went - gone) < 0.3, `it rode the floor: ${said}`)
  // A pendulum carried at a leans a/ω² into it: some 0.1 m at 1.1 m/s² on the humanoid.
  assert.ok(leaned > 0.04, `its weight leant into the floor's gathering speed: ${said}`)
  assert.ok(over < 0.15, `at the floor's steady speed it stands still over it: ${said}`)
})

/** A turntable's spin, rad/s, and how far from its axis the body stands on it, m: its floor
 *  carries it round at 1 m/s, its feet pressed outward at 1 m/s² — a tenth of its weight. How far
 *  its planted feet may stray from that distance over `TURNING`, m: a plant moved along its
 *  circle's tangent each step would drift out some 8 cm. */
const SPIN = 1
const RADIUS = 1
const TURNING = 10
const ON_CIRCLE = 0.04

test('standing still on a turning floor, its planted feet ride it round on their circle: no farther from its axis 10 s on', async () => {
  const world = await ragdollWorld()
  const deck = block(world, [4, 0.2, 4], [0, 0.1, 0])
  deck.physics = { type: 'kinematic' }
  const { ragdoll } = made(world, [RADIUS, 0.2, 0], { asset: personJoints })
  standActive(world, [ragdoll])
  const [told, soles] = [heard(ragdoll), solesOf(ragdoll)]
  const fromAxis = () => mean(soles.map((k) => flatGap(centreOf(ragdoll, k), { x: 0, y: 0, z: 0 })))
  const was = fromAxis()
  // Turned as a page turns one: its node each frame, the simulation moving its body there.
  let turned = 0
  world.run(
    frames(TURNING),
    () => void deck.quaternion.setFromAxisAngle(UP, (turned += SPIN * STEP)),
  )
  const strayed = Math.abs(fromAxis() - was)
  assert.ok(!told.includes('stumbled'), `it stood on its feet as the floor turned (${told})`)
  assert.ok(strayed <= ON_CIRCLE, `its feet ${n(strayed)} m off the circle they stood on`)
})

test('a floor that sets off harder than its feet and its steps hold fells it', async () => {
  const row = ragdollBehaviour('movingFloor')
  // 0.7 g: past what its soles grip the floor by, and past what a person stands unheld.
  const hard: RagdollNeed = { kind: 'mover', toward: 'front', accel: 8, speed: 4 }
  const { world, ragdoll } = await staged({ ...row, needs: [hard] })
  const told = heard(ragdoll)
  ragdoll.show('movingFloor')
  world.run(frames(3))
  assert.ok(told.includes('lostBalance'), `it fell (${told})`)
})

/** Row `tripLow` shown in its scene, its lip `rise` heights high: how long a sole stood on the
 *  lip's top, whether a sole came down on the floor past it, how high a sole's lowest point rose,
 *  and what it told. */
async function tripped(rise: number) {
  const row = ragdollBehaviour('tripLow')
  const lip = { ...needOf(row, 'step'), rise }
  const { world, ragdoll } = await staged({ ...row, needs: [lip] })
  const [told, soles] = [heard(ragdoll), solesOf(ragdoll)]
  const top = lip.rise * HUMANOID.height,
    near = -(ragdoll.measures.toe + lip.ahead * HUMANOID.leg),
    far = near - lip.run * HUMANOID.leg
  let [onLip, past, highest] = [0, false, 0]
  ragdoll.show('tripLow')
  for (let f = 0; f < frames(row.within); f++) {
    world.run(1)
    for (const k of soles) {
      const [low, z] = [lowestOf(ragdoll, k), centreOf(ragdoll, k).z]
      // Its sole down on the lip's top, over it.
      if (Math.abs(low - top) < 0.015 && z < near + 0.03 && z > far - 0.03) onLip++
      past = past || (z < far - 0.05 && low < 0.02)
      highest = Math.max(highest, low)
    }
  }
  return { told, onLip: onLip * STEP, past, highest, top }
}

test('a step caught on a low lip it did not look for is set down behind it, never on it, and the other foot answers lifted over it: it stands', async () => {
  const lip = await tripped(needOf(ragdollBehaviour('tripLow'), 'step').rise)
  const said = `on the lip ${n(lip.onLip)} s, a sole past it ${lip.past}, lifted ${n(lip.highest)} m, the lip ${n(lip.top)} m (${lip.told})`
  assert.ok(lip.onLip < 0.1, `no sole stood on the lip: ${said}`)
  assert.ok(lip.highest > lip.top + 0.01, `a foot lifted over the lip: ${said}`)
  assert.ok(lip.past, `a sole came down past it: ${said}`)
  assert.ok(!lip.told.includes('lostBalance'), `it kept its feet: ${said}`)
})

test('a lip higher than the step that answers lifts its foot catches that one too: it falls forward onto its hands', async () => {
  // 0.2 m: over the 0.13 m its answering step lifts a foot (`trip.lift` of `step.lift`).
  const lip = await tripped(0.11)
  assert.ok(lip.told.includes('lostBalance'), `it fell (${lip.told})`)
  assert.ok(lip.told.includes('braced'), `onto its hands (${lip.told})`)
})

test('shoved toward a kerb it steps up onto it: a sole ends on the kerb’s top, past its edge', async () => {
  const row = ragdollBehaviour('stepUp')
  const kerb = needOf(row, 'step')
  const { world, ragdoll } = await staged(row)
  const [told, soles] = [heard(ragdoll), solesOf(ragdoll)]
  const [top, edge] = [
    kerb.rise * HUMANOID.height,
    -(ragdoll.measures.toe + kerb.ahead * HUMANOID.leg),
  ]
  ragdoll.show('stepUp')
  world.run(frames(row.within))
  const up = soles.filter(
    (k) => centreOf(ragdoll, k).z < edge && Math.abs(lowestOf(ragdoll, k) - top) < 0.02,
  )
  const at = soles.map(
    (k) => `${n(centreOf(ragdoll, k).z)} m ahead, ${n(lowestOf(ragdoll, k))} m up`,
  )
  assert.ok(told.includes('stumbled'), `it stepped (${told})`)
  assert.ok(
    up.length > 0,
    `a sole on the kerb's top (${n(top)} m), past its edge (${n(edge)}): ${at.join('; ')}`,
  )
  assert.ok(ragdoll.is('standing'), `it stands (${told})`)
})

/** The humanoid on feet made over a slope rising 0.26 rad ahead of it — its toes clear of it, its
 *  heels a little over —, its ankles turning as far as their joints' own limits let them (a stiff
 *  ankle's none), its planted feet laid on the ground as far as `laid` says (`slip.slope`: 1, the
 *  law on), active, run 2 s: each foot's tilt off level, its trunk's off upright, and whether it
 *  stands. */
async function footedOnSlope(stiff = false, laid = 1) {
  const world = await ragdollWorld()
  const rise = slope(world, 0.26) + FOOT.toes * Math.tan(0.26)
  const asset = (a: Parameters<typeof personJoints>[0]) => {
    const footed = shod(a)
    if (!stiff) return footed
    const locked = { planeHalfCone: 0, normalHalfCone: 0, twistMin: 0, twistMax: 0 }
    return {
      parts: footed.parts.map((p) =>
        p.role === 'foot' ? { ...p, joint: { ...p.joint, ...locked } } : p,
      ),
    }
  }
  const { ragdoll, id } = made(world, [0, rise, 0], { asset, measures: FOOTED })
  tune(world, id, { slip: { slope: laid } }, FOOTED)
  ragdoll.mode = 'active'
  world.run(frames(2))
  const feet = ragdoll.parts.filter((p) => p.role === 'foot').map((p) => tiltOf(ragdoll, p.index))
  const trunk = angleOf(minus(ragdoll.part('chest').position, ragdoll.parts[0].position), UP)
  return { feet, trunk, standing: ragdoll.is('standing') }
}

test('on a slope its feet lie on the ground at their ankles and its trunk stands upright; with no ankle to turn, or the law at none, its feet lie off it', async () => {
  const [fit, stiff, kept] = [
    await footedOnSlope(),
    await footedOnSlope(true),
    await footedOnSlope(false, 0),
  ]
  const off = (feet: readonly number[]) => maxOf(feet.map((tilt) => Math.abs(tilt - 0.26)))
  const said = `its feet ${fit.feet.map((t) => n(t)).join(', ')} rad off level, ${stiff.feet.map((t) => n(t)).join(', ')} with no ankle, ${kept.feet.map((t) => n(t)).join(', ')} unlaid; its trunk ${n(fit.trunk)} rad off upright`
  assert.ok(fit.standing && stiff.standing, `it stands: ${said}`)
  assert.ok(off(fit.feet) < 0.06, `its feet lie on the 0.26 rad slope: ${said}`)
  assert.ok(off(stiff.feet) > off(fit.feet) + 0.03, `with no ankle, further off it: ${said}`)
  // `slip.slope` 0: each foot keeps the turn it was planted at, some level.
  assert.ok(off(kept.feet) > off(fit.feet) + 0.05, `the law at none, further off it: ${said}`)
  assert.ok(fit.trunk < 0.15, `its trunk upright: ${said}`)
})
