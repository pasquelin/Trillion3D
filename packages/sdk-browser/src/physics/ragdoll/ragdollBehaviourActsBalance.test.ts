// The acts on its feet (`ragdollActs.h` law 10) measured as a person's, on the test humanoid: on
// one leg its weight comes over the foot before the other lifts, a light shove is taken and a
// harder one puts the foot down; a hop crouches and flies as high as its legs push it — a weaker
// body lower, its legs as strong on the Moon, never higher than a drop its legs take —, on both feet, on one, along a way, its flight never a fall; of the three gaits a drunk sways and
// steps unevenly, a worn-out body walks slower on dragging feet, a limp stands short on the leg it
// spares (the beam: `ragdollBehaviourActsBalanceBeam.test.ts`). Each row's proof first
// (`BALANCE_PROOFS`). Lengths in metres, a frame one fixed step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { maxOf, minOf } from '../../../../math/src/sequence/lists.ts'
import { GRAVITY_PRESETS } from '../../../../sdk-core/src/physics/options.ts'
import {
  ragdollBehaviour,
  type RagdollBehaviourId,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { centreOf, HUMANOID, lowestOf } from './ragdollBehaviour.fixture.ts'
import { frames, n, seconds } from './ragdollBehaviourBody.fixture.ts'
import { prove } from './ragdollBehaviourProof.fixture.ts'
import { BALANCE_PROOFS } from './ragdollBehaviourProofsBalance.fixture.ts'
import {
  flatGap,
  LIFT,
  motionOf,
  solesHeight,
  solesOf,
  staged,
  stepsOf,
} from './ragdollBehaviourStand.fixture.ts'
import { heard, shove } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { massOf } from './ragdollBehaviourObjects.fixture.ts'

prove(BALANCE_PROOFS)

/** The humanoid on its feet in the scene of row `id`: the height its soles stand at, its soles
 *  (left, right) and what it tells. */
async function standing(id: RagdollBehaviourId) {
  const { world, ragdoll } = await staged(ragdollBehaviour(id))
  const [ground, soles, told] = [solesHeight(ragdoll), solesOf(ragdoll), heard(ragdoll)]
  return { world, ragdoll, ground, soles, told }
}
/** How high part `k`'s lowest point stands over `ground`. */
const over = (ragdoll: Ragdoll, k: number, ground: number) => lowestOf(ragdoll, k) - ground
/** A push of `speed` legs a second on the humanoid, N·s. */
const push = (ragdoll: Ragdoll, speed: number) => speed * HUMANOID.leg * massOf(ragdoll)

test('on one leg: its weight over the foot before the other lifts, the other held up, a light shove taken, and on both feet once let go', async () => {
  const { world, ragdoll, ground, soles, told } = await standing('oneLeg')
  const [left, right] = soles
  const motion = motionOf(ragdoll)
  ragdoll.act('oneLeg', { side: -1 })
  let lifted = -1,
    off = Infinity
  for (let f = 0; f < frames(2) && lifted < 0; f++) {
    world.run(1)
    motion.read()
    if (over(ragdoll, right, ground) <= LIFT) continue
    lifted = f
    off = flatGap(motion.capture(ground), centreOf(ragdoll, left))
  }
  assert.ok(lifted >= 0, 'its right foot left the ground within 2 s')
  // A person brings their weight over the foot first, some 0.3 to 0.6 s.
  const shifted = seconds(lifted)
  assert.ok(shifted >= 0.2, `its weight came over the foot first: the other up ${n(shifted)} s on`)
  assert.ok(off < 0.06, `its capture point ${n(off)} m off the foot it stands on as the other rose`)
  world.run(frames(1))
  const up = over(ragdoll, right, ground)
  assert.ok(up > 0.1, `the foot held ${n(up)} m up`)
  shove(ragdoll, [0, 0, -1], push(ragdoll, 0.08))
  world.run(frames(2))
  assert.ok(!told.includes('lostBalance'), `a light shove taken on one leg (${told})`)
  assert.ok(over(ragdoll, right, ground) > LIFT, 'on one leg again, or still')
  ragdoll.act('oneLeg', null)
  world.run(frames(1))
  const down = over(ragdoll, right, ground)
  assert.ok(down < 0.02, `let go of, its foot came down: ${n(down)} m up`)
  assert.ok(ragdoll.is('standing') && !told.includes('lostBalance'), `on its feet (${told})`)
})

test('on one leg, shoved past what its ankle and hips hold, it puts the foot in the air down and keeps its balance, then lifts it again', async () => {
  const { world, ragdoll, ground, soles, told } = await standing('oneLeg')
  const [left, right] = soles
  ragdoll.act('oneLeg', { side: -1 })
  world.run(frames(2))
  assert.ok(over(ragdoll, right, ground) > 0.1, 'on one leg first')
  const stood = centreOf(ragdoll, left)
  shove(ragdoll, [0, 0, -1], push(ragdoll, 0.35))
  world.run(frames(1))
  assert.ok(told.includes('stumbled'), `the foot in the air stepped down (${told})`)
  assert.ok(!told.includes('lostBalance'), `its balance kept (${told})`)
  const moved = flatGap(stood, centreOf(ragdoll, left))
  assert.ok(moved < 0.3, `the foot it stood on stayed or stepped once: ${n(moved)} m`)
  world.run(frames(2.5))
  assert.ok(!told.includes('lostBalance'), `still on its feet (${told})`)
  const up = maxOf(soles.map((k) => over(ragdoll, k, ground)))
  assert.ok(up > 0.1, `steady again, a foot is up again: ${n(up)} m`)
})

/** How a hop is asked: on one side, along a way. */
type Hop = { side?: -1 | 1; toward?: { x: number; y: number; z: number } }

/** The world a row is staged in (`staged`). */
type Stage = Awaited<ReturnType<typeof staged>>['world']

/** Hops as `asked` watched for `time` s, `setup` done to the body and its world a second before —
 *  its tuning, its acts, the world's gravity —: each flight's time — every sole it hops on off the
 *  ground —, how far its pelvis dipped before the first and rose over where it stood, whether the
 *  foot held up rose and came down again, how far it went ahead, and what it told. */
async function hopped(asked: Hop, time = 3, setup?: (ragdoll: Ragdoll, world: Stage) => void) {
  const { world, ragdoll, ground, soles, told } = await standing('hop')
  if (setup) {
    setup(ragdoll, world)
    world.run(frames(1))
  }
  const pelvis = ragdoll.parts[0].position
  const [stood, from] = [pelvis.y, pelvis.z]
  const on = asked.side ? [soles[asked.side < 0 ? 0 : 1]] : soles
  const held = asked.side ? soles[asked.side < 0 ? 1 : 0] : -1
  ragdoll.act('hop', asked)
  const flights: number[] = []
  let air = 0,
    dip = 0,
    rise = 0,
    raised = false,
    dropped = false
  for (let f = 0; f < frames(time); f++) {
    world.run(1)
    if (on.every((k) => over(ragdoll, k, ground) > LIFT)) air++
    else if (air) {
      flights.push(seconds(air))
      air = 0
    }
    if (!flights.length && !air) dip = Math.max(dip, stood - pelvis.y)
    rise = Math.max(rise, pelvis.y - stood)
    const up = held >= 0 && over(ragdoll, held, ground) > LIFT
    dropped = dropped || (raised && !up)
    raised = raised || up
  }
  return { flights, dip, rise, raised, dropped, ahead: from - pelvis.z, told }
}

test('hopping in place: crouched, then off the ground at the speed its legs push it to, its flight waited out, landed and off again, never a fall', async () => {
  const { flights, dip, rise, told } = await hopped({})
  // `hop.height` 0.08 legs: u = √(2·g·0.072) = 1.19 m/s, 0.24 s in the air, within what its legs
  // push over its crouch (`roll.brake` 3.5: up to 2.1 m/s from 9 cm).
  const height = 0.08 * HUMANOID.leg
  assert.ok(flights.length >= 2, `${flights.length} hops in 3 s`)
  assert.ok(dip > 0.04, `crouched ${n(dip)} m before it pushed off`)
  assert.ok(rise > 0.5 * height && rise < 2 * height, `its pelvis rose ${n(rise)} m`)
  for (const t of flights) assert.ok(t > 0.08 && t < 0.3, `a flight of ${n(t)} s`)
  assert.ok(!told.includes('lostBalance'), `never a fall (${told})`)
})

test('asked a high hop, it rises as far as its legs push it past its weight: a body with half its health rises measurably lower, one whose legs carry no more than its weight not at all, and a flight longer than a fall it lands from is never told as a lost balance', async () => {
  // `hop.height` 0.3 legs asks 2.3 m/s: its legs push it past its weight (`roll.brake` 3.5, less
  // 1) to 2.1 m/s at most over its 9 cm crouch, some 22 cm up, 0.43 s in the air — past the 0.30 s
  // a fall from `fall.land` lasts —; at half its health its strength is 0.675 (`health.floor`),
  // its push 3.5·0.675 − 1 = 1.36 weights: the speed squared some half. With no health (0.35) and
  // `roll.brake` 2.5, 2.5·0.35 < 1: no push past its weight, no hop.
  const high = (ragdoll: Ragdoll, health = 1) => {
    ragdoll.tuning = { hop: { height: 0.3 }, roll: { brake: health ? 3.5 : 2.5 } }
    if (health < 1) ragdoll.act('health', { value: health })
  }
  const [whole, weak, spent] = [
    await hopped({}, 3, (r) => high(r)),
    await hopped({}, 3, (r) => high(r, 0.5)),
    await hopped({}, 3, (r) => high(r, 0)),
  ]
  const told = `rose ${n(whole.rise)} m whole, ${n(weak.rise)} m at half health, ${n(spent.rise)} m spent; flights ${whole.flights.map((t) => n(t)).join(', ')} s`
  assert.ok(whole.flights.length >= 1 && weak.flights.length >= 1, `both hopped (${told})`)
  assert.ok(weak.rise < 0.7 * whole.rise, `the weaker body rose lower (${told})`)
  assert.equal(
    spent.flights.length,
    0,
    `legs that carry no more than its weight never leave the ground (${told})`,
  )
  assert.ok(maxOf(whole.flights) > 0.3, `a flight longer than a fall from fall.land (${told})`)
  for (const t of [whole, weak, spent])
    assert.ok(!t.told.includes('lostBalance'), `never a fall (${t.told})`)
})

test('on the Moon its legs push with their own strength, not a sixth of it: the high hop its legs cap on Earth rises as high as asked', async () => {
  // `hop.height` 0.3 legs, 27 cm: on Earth its legs cap it some 22 cm up (above). On the Moon its
  // legs push 3.5 of its weight under standard gravity, less its weight there (`legsPush`), and lift
  // it the whole 27 cm — legs read at the Moon's pull would cap it at the Earth's 22 cm.
  const tall = (ragdoll: Ragdoll) => {
    ragdoll.tuning = { hop: { height: 0.3 } }
  }
  const moon = (ragdoll: Ragdoll, world: Stage) => {
    tall(ragdoll)
    world.writer.gravity([0, -GRAVITY_PRESETS.moon, 0])
  }
  const [earth, there] = [await hopped({}, 4, tall), await hopped({}, 4, moon)]
  const told = `rose ${n(earth.rise)} m on Earth, ${n(there.rise)} m on the Moon`
  assert.ok(there.flights.length >= 1, `it hopped on the Moon (${told})`)
  assert.ok(there.rise > 1.1 * earth.rise, `its legs lifted it higher on the Moon (${told})`)
})

test('asked a hop higher than a drop its legs take (`fall.land`), it hops no higher than that drop', async () => {
  // `fall.land` 0.1 legs: a hop asked 0.3 legs — some 22 cm its legs reach (above) — is held to it.
  const low = (height: number) => (ragdoll: Ragdoll) => {
    ragdoll.tuning = { hop: { height }, fall: { land: 0.1 } }
  }
  const [asked, held] = [await hopped({}, 3, low(0.3)), await hopped({}, 3, low(0.1))]
  const told = `rose ${n(asked.rise)} m asked 0.3 legs, ${n(held.rise)} m asked 0.1 legs`
  assert.ok(asked.flights.length >= 1, `it hopped (${told})`)
  assert.ok(asked.rise <= held.rise + 0.02, `no higher than a drop its legs take (${told})`)
})

test('hopping on one leg: the other held up throughout, off the ground and down on the one it hops on; along a way, it goes that way; never a fall', async () => {
  const one = await hopped({ side: 1 }, 4)
  assert.ok(one.raised && !one.dropped, 'its left foot held up throughout')
  assert.ok(one.flights.length >= 2, `${one.flights.length} hops on its right foot in 4 s`)
  assert.ok(!one.told.includes('lostBalance'), `never a fall (${one.told})`)
  const along = await hopped({ toward: { x: 0, y: 0, z: -1 } })
  assert.ok(along.flights.length >= 2, `${along.flights.length} hops ahead in 3 s`)
  assert.ok(along.ahead > 0.2, `${n(along.ahead)} m ahead`)
  assert.ok(!along.told.includes('lostBalance'), `never a fall (${along.told})`)
})

/** Row `id`'s gait shown on the humanoid for its row's time: its pace, m/s, how far it swayed
 *  across, how high its soles rose, each step's time off the ground and each foot's mean time on
 *  it between its steps (left, right), s, and whether it fell. */
async function walked(id: RagdollBehaviourId) {
  const { world, ragdoll, ground, soles, told } = await standing(id)
  const steps = stepsOf(ragdoll, ground)
  const pelvis = ragdoll.parts[0].position
  const [from, across, time] = [pelvis.z, [] as number[], ragdollBehaviour(id).within]
  let lift = 0
  ragdoll.show(id)
  for (let f = 0; f < frames(time); f++) {
    world.run(1)
    steps.read(f)
    across.push(pelvis.x)
    for (const k of soles) lift = Math.max(lift, over(ragdoll, k, ground))
  }
  const landed = steps.steps.filter((step) => step.down !== undefined)
  const stance = soles.map((k) => {
    const own = landed.filter((step) => step.sole === k)
    return mean(own.slice(1).map((step, i) => seconds(step.up - own[i].down!)))
  })
  return {
    pace: (from - pelvis.z) / time,
    sway: maxOf(across) - minOf(across),
    lift,
    times: landed.map((step) => seconds(step.down! - step.up)),
    stance,
    lost: told.includes('lostBalance'),
  }
}

test('three gaits, one law: a drunk sways and steps unevenly, a worn-out body walks slower on dragging feet, a limp stands short on the leg it spares; none falls', async (t) => {
  const [drunk, tired, limp] = [
    await walked('staggerWalk'),
    await walked('exhaustedWalk'),
    await walked('limpWalk'),
  ]
  for (const [id, gait] of Object.entries({ drunk, tired, limp })) {
    t.diagnostic(`${id}: ${n(gait.pace)} m/s, sways ${n(gait.sway)} m, feet up ${n(gait.lift)} m`)
    assert.ok(!gait.lost, `${id}: never a fall`)
  }
  // A person's walk: 1.2 to 1.4 m/s; a drunk's slower, some 0.5 to 1 m/s.
  assert.ok(drunk.pace > 0.25 && drunk.pace < 1.5, `a drunk walks ${n(drunk.pace)} m/s`)
  assert.ok(tired.pace < drunk.pace, `worn out, slower: ${n(tired.pace)} m/s`)
  // Worn out or limping, a person still walks some 0.4 to 1 m/s: never a creep.
  assert.ok(tired.pace > 0.2, `worn out, it still walks: ${n(tired.pace)} m/s`)
  assert.ok(limp.pace > 0.2, `limping, it still walks: ${n(limp.pace)} m/s`)
  assert.ok(tired.lift < drunk.lift, `worn out, its feet drag: ${n(tired.lift)} m up`)
  const sways = `a drunk sways ${n(drunk.sway)} m, ${n(tired.sway)} worn out`
  assert.ok(drunk.sway > tired.sway + 0.03, sways)
  const times = drunk.times.map((s) => n(s, 2)).join(', ')
  assert.ok(drunk.times.length >= 4, `a drunk's steps: ${times}`)
  assert.ok(maxOf(drunk.times) >= 1.25 * minOf(drunk.times), `a drunk's steps uneven: ${times}`)
  const [left, right] = limp.stance
  assert.ok(right < left, `limping on its right: ${n(right)} s on it, ${n(left)} on the left`)
})
