// What its soles grip by (`ragdollReflexes.h` law 14, `ragdollGround.cpp` gripGround), measured as
// a person's on the test humanoid: on ice a shove the plain floor's feet hold slides them, and it
// answers lower, its arms out, in short quick steps, standing; a harder one fells it on ice where the
// plain floor's steps catch it; standing still on ice, nothing slides; on a slope steeper than its
// grip it slides down, on one its grip holds it stands; on plain ground its footing's numbers, its
// laws on, change nothing, bit for bit, and ask no cast more; and on a floor that gives, it stands
// pressing it with its whole weight (`pushOffGround`); an act's push off it, a dodge's, no further than
// its soles grip, whatever it feels of its slip. Each row's proof first
// (`BALANCE_GROUND_PROOFS`).
// Lengths in metres, a frame one fixed step; its front -z, its right +x.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mean } from '../../../../math/src/scalar/quantile.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import {
  ragdollBehaviour,
  type RagdollBehaviourId,
  type RagdollStimulus,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { RAGDOLL_STATUS as S } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import type { RagdollTuningPatch } from '../../../../sdk-core/src/physics/ragdoll/ragdollTuning.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import {
  centreOf,
  HUMANOID,
  lowestOf,
  made,
  STEP,
  tune,
  withPerson,
} from './ragdollBehaviour.fixture.ts'
import { at, frames, n, reader, stepCasts } from './ragdollBehaviourBody.fixture.ts'
import { sceneOf, slope } from './ragdollBehaviourGround.fixture.ts'
import { prove } from './ragdollBehaviourProof.fixture.ts'
import { BALANCE_GROUND_PROOFS } from './ragdollBehaviourProofsBalanceGround.fixture.ts'
import { flatGap, solesHeight, solesOf, staged, stepsOf } from './ragdollBehaviourStand.fixture.ts'
import { heard } from './ragdollReflexes.fixture.ts'
import type { RagdollPerformParams } from './ragdollTypes.ts'

prove(BALANCE_GROUND_PROOFS)

/** How near the ground a sole stands to be down on it, m. */
const DOWN = 0.005

/** Row `id` shown with `params` in its scene for `time` s, its own stimulus or `stimulus`: what it
 *  told, its steps landed — their length and their time off the ground —, the farthest a sole slid
 *  while down, how far its pelvis came down and its hands' widest spread across. */
async function shown(
  id: RagdollBehaviourId,
  stimulus?: RagdollStimulus,
  time = 4,
  params: RagdollPerformParams = {},
) {
  const { world, ragdoll } = await staged(ragdollBehaviour(id))
  const [told, ground, soles] = [heard(ragdoll), solesHeight(ragdoll), solesOf(ragdoll)]
  const steps = stepsOf(ragdoll, ground)
  const pelvis = ragdoll.parts[0].position
  const hands = ([-1, 1] as const).map((side) => ragdoll.part('hand', side))
  const stood = pelvis.y
  let [low, spread, slid] = [stood, 0, 0]
  const runs = soles.map(() => 0),
    last = soles.map((k) => centreOf(ragdoll, k))
  ragdoll.show(id, params, stimulus)
  for (let f = 0; f < frames(time); f++) {
    world.run(1)
    steps.read(f)
    low = Math.min(low, pelvis.y)
    spread = Math.max(spread, Math.abs(hands[1].position.x - hands[0].position.x))
    soles.forEach((k, s) => {
      const now = centreOf(ragdoll, k)
      runs[s] = lowestOf(ragdoll, k) - ground < DOWN ? runs[s] + flatGap(now, last[s]) : 0
      slid = Math.max(slid, runs[s])
      last[s] = now
    })
  }
  const landed = steps.steps.filter((step) => step.down !== undefined)
  return {
    told,
    lengths: landed.map((step) => flatGap(step.from, step.to!)),
    times: landed.map((step) => (step.down! - step.up) * STEP),
    slid,
    dip: stood - low,
    spread,
    lost: told.includes('lostBalance'),
  }
}

test('on ice, the shove the plain floor holds its soles under slides them: it answers lower, its arms out, in short quick steps — where the same body on the same ice, its slip unfelt, does not —, and keeps its feet', async (t) => {
  const [ice, plain, unfelt] = [
    await shown('iceSlip'),
    await shown('balance'),
    await shown('iceSlip', undefined, 4, { felt: 0 }),
  ]
  for (const [name, s] of Object.entries({ ice, plain, unfelt }))
    t.diagnostic(
      `${name}: slid ${n(s.slid)} m, steps ${s.lengths.map((l) => n(l, 2)).join(', ')} m in ${s.times.map((d) => n(d, 2)).join(', ')} s, down ${n(s.dip)} m, hands ${n(s.spread)} m apart`,
    )
  assert.ok(plain.slid < 0.01, `the plain floor held its soles: ${n(plain.slid)} m`)
  assert.ok(ice.slid > 0.02, `on ice its soles slid ${n(ice.slid)} m`)
  assert.ok(!ice.lost && !plain.lost, `it kept its feet (ice ${ice.told}; plain ${plain.told})`)
  // Wary of its footing: knees bent some 5 cm, arms out some 45° — the slip law's, not the ice's.
  assert.ok(ice.dip > unfelt.dip + 0.02, `lower: ${n(ice.dip)} m, ${n(unfelt.dip)} unfelt`)
  assert.ok(
    ice.spread > unfelt.spread + 0.1,
    `arms out: ${n(ice.spread)} m, ${n(unfelt.spread)} unfelt`,
  )
  // A person on ice steps short and quick, its feet under it.
  assert.ok(ice.lengths.length >= unfelt.lengths.length, 'as many steps or more, its slip felt')
  assert.ok(mean(ice.lengths) < mean(unfelt.lengths), 'its steps shorter, its slip felt')
  assert.ok(mean(ice.times) < mean(unfelt.times), 'its steps quicker, its slip felt')
})

test('shoved harder, it falls on ice where the plain floor’s steps catch it', async () => {
  const hard: RagdollStimulus = { kind: 'shove', toward: 'front', speed: 1.3 }
  const [ice, plain] = [await shown('iceSlip', hard), await shown('balance', hard)]
  assert.ok(!plain.lost, `on the plain floor its steps caught it (${plain.told})`)
  assert.ok(ice.lost, `on ice its steps could not (${ice.told})`)
})

test('standing still on ice nothing pushes it: its soles stay where they stand', async () => {
  const { world, ragdoll } = await staged(ragdollBehaviour('iceSlip'))
  const soles = solesOf(ragdoll)
  const from = soles.map((k) => centreOf(ragdoll, k))
  world.run(frames(2))
  const moved = maxOf(soles.map((k, s) => flatGap(centreOf(ragdoll, k), from[s])))
  assert.ok(moved < 0.002, `its soles moved ${n(moved, 4)} m`)
  assert.ok(ragdoll.is('standing'), 'it stands')
})

/** The humanoid made on a slope of `friction` (the ground's by default) rising 0.26 rad ahead of
 *  it, active, run 2 s: how far its soles went down the slope — toward its back, +z — and whether
 *  it kept its balance. */
async function onSlope(friction?: number) {
  const world = await ragdollWorld()
  const rise = slope(world, 0.26, friction)
  const { ragdoll, id } = made(world, [0, rise, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  const run = reader(world, id)
  run.run(10)
  const soles = solesOf(ragdoll)
  const from = soles.map((k) => centreOf(ragdoll, k).z)
  run.run(frames(2))
  const down = maxOf(soles.map((k, s) => centreOf(ragdoll, k).z - from[s]))
  return { down, lost: run.rose.get(S.lost) }
}

test('on a slope steeper than its soles’ grip it slides down; on one they grip it stands', async () => {
  // tan 0.26 = 0.27: past the 0.12 its soles grip ice by, within the 0.45 they grip the ground by.
  const [icy, grippy] = [await onSlope(0.03), await onSlope()]
  const told = `down the icy one ${n(icy.down)} m (lost ${at(icy.lost)}), the other ${n(grippy.down)} m (lost ${at(grippy.lost)})`
  assert.ok(icy.down > 0.1, `its soles slid down the icy slope: ${told}`)
  assert.ok(grippy.down < 0.03 && grippy.lost === undefined, `it stood on the other: ${told}`)
})

/** The humanoid on plain ground, its footing's numbers `patch`, shoved into a step (`stepCasts`). */
const plainStep = (patch: RagdollTuningPatch) =>
  stepCasts((ragdoll, world, id) => {
    tune(world, id, patch)
    ragdoll.reflexes = { getUp: 0 }
  })

/** Its footing's laws on (law 14): its soles' grip felt, its feet laid on a slope, its swinging
 *  foot's lag felt, its steps up held to what its sole stands on. */
const FOOTING = { slip: { felt: 1, slope: 1 }, trip: { felt: 1 }, step: { onto: 1 } }

test('on plain ground what its footing’s numbers say, its laws on, changes nothing, bit for bit, and asks no cast more: its soles never slip, no step is caught', async () => {
  const [usual, extreme] = [
    await plainStep(FOOTING),
    await plainStep({
      ...FOOTING,
      slip: { ...FOOTING.slip, crouch: 0.3, arms: 1.6, quick: 0.3, lift: 0, calm: 20 },
      trip: { ...FOOTING.trip, lower: 0.5, quick: 0.3, lift: 4 },
    }),
  ]
  const told = `${usual.casts} casts, then ${extreme.casts}`
  assert.ok(
    usual.stepped !== undefined && usual.lost === undefined,
    `it stepped and stood: ${told}`,
  )
  assert.equal(extreme.digest, usual.digest, `the same step: ${told}`)
  assert.equal(extreme.casts, usual.casts, `no cast more: ${told}`)
})

/** How far a trampoline's bed gives under the test humanoid's weight, legs (`sceneOf`). */
const GIVE = 0.08

test('standing on a floor that gives, it presses it with its whole weight, not its soles’ alone, and stands', async () => {
  const world = await ragdollWorld()
  const need = { kind: 'trampoline', height: 0.05, give: GIVE, bounce: 0.3 } as const
  const { stand, nodes } = sceneOf(world, [need])
  const bed = nodes.get('trampoline')![0] as Mesh
  const { ragdoll, id } = made(world, [0, stand, 0], { asset: withPerson })
  ragdoll.mode = 'active'
  const run = reader(world, id, [bed])
  const rest = run.poses[0].position.y
  // Its last second's mean, the bed settled under it.
  let sank = 0
  run.run(frames(3), (f) => {
    if (f > frames(2)) sank += (rest - run.poses[0].position.y) / frames(1)
  })
  // Its soles' weight alone would press it a few millimetres; the bed's own adds 5 kg's share.
  const weight = GIVE * HUMANOID.leg
  assert.ok(
    sank > 0.6 * weight && sank < 1.4 * weight,
    `the bed sank ${n(sank)} m, ${n(weight)} m under its weight`,
  )
  assert.ok(ragdoll.is('standing'), 'it stands on the bed')
})

/** The `dodge` row shown on `ground`'s scene — the plain floor's (`balance`), or ice its soles grip
 *  by some 0.12 (`iceSlip`) —, its slip unfelt as made (`slip.felt` 0): the farthest its pelvis went
 *  its way, to its left (−x), over 1.5 s. */
async function dodged(ground: RagdollBehaviourId) {
  const { world, ragdoll } = await staged(ragdollBehaviour(ground))
  const pelvis = ragdoll.parts[0].position
  const from = pelvis.x
  let far = 0
  ragdoll.show('dodge')
  for (let f = 0; f < frames(1.5); f++) {
    world.run(1)
    far = Math.max(far, from - pelvis.x)
  }
  return far
}

test('an act’s push off the ground is held to what its soles grip, whatever it feels of its slip: a dodge on ice throws it less than half as far as on the plain floor', async () => {
  const [ice, plain] = [await dodged('iceSlip'), await dodged('balance')]
  const told = `on ice ${n(ice)} m, on the plain floor ${n(plain)} m`
  assert.ok(plain > 0.1, `it dodged on the plain floor: ${told}`)
  // Its legs' push on ice no more than its soles' grip, some 0.12 of its weight against 0.45.
  assert.ok(ice < 0.5 * plain, `its soles held its push on ice: ${told}`)
})
