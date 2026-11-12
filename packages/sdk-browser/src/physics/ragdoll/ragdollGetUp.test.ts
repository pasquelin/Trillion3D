import test from 'node:test'
import assert from 'node:assert/strict'
import { OP } from '../../../../sdk-core/src/physics/layout.ts'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import {
  RAGDOLL_POSE_WORDS,
  RAGDOLL_STATUS,
} from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { advanceMixers, Mixer } from '../../../../sdk-core/src/world/animation/mixer.ts'
import { ragdollPage, ragdollWorld } from './ragdoll.fixture.ts'
import { block, lowestOf, made, watch } from './ragdollBehaviour.fixture.ts'
import { heard, holdClip, shove } from './ragdollReflexes.fixture.ts'
import { ofOp, taken } from './ragdollWords.fixture.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** A hand's turn each get-up clip holds, told apart by it: the hands move no part. */
const FACE_UP = [Math.SQRT1_2, 0, 0, Math.SQRT1_2],
  FACE_DOWN = [0, Math.SQRT1_2, 0, Math.SQRT1_2]

test('settled face down, it gets up by the face-down clip where it lies, then stands active', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  const told = heard(ragdoll)
  ragdoll.reflexes = { writhe: 0, getUp: 1 }
  ragdoll.getUpClips = {
    faceUp: holdClip('handL', FACE_UP, 0.5),
    faceDown: holdClip('handL', FACE_DOWN, 0.5),
  }
  // A frame's clips advance before its physics, as a world's loop runs them.
  const clips = () => advanceMixers(world.scene, PHYSICS_STEP)
  world.run(2, clips)
  ragdoll.mode = 'active'
  world.run(20, clips)
  shove(ragdoll, [0, 0, -1], 180)
  const hand = model.bone('handL')!
  let rising = -1,
    rested = -1
  const lay = ragdoll.parts[0].position.clone()
  for (let f = 0; f < 600 && rising < 0; f++) {
    world.run(1, clips)
    if (rested < 0 && told.includes('settled')) rested = f
    if ((ragdoll.mode as string) === 'animated') rising = f
    else lay.copy(ragdoll.parts[0].position)
  }
  assert.ok(rising >= 0, `it rose (${told})`)
  assert.equal(rising, rested, 'its get-up at 1, it rises as it comes to rest')
  assert.deepEqual(
    told.filter((e) => e !== 'stumbled' && e !== 'braced'),
    ['lostBalance', 'fallen', 'settled'],
  )
  assert.deepEqual(
    [...hand.quaternion.elements].map((v) => +v.toFixed(5)),
    FACE_DOWN.map((v) => +v.toFixed(5)),
    'by the face-down clip',
  )
  const off = Math.hypot(model.position.x - lay.x, model.position.z - lay.z)
  assert.ok(off < 0.02, `its model stands where its pelvis lay (${off.toFixed(3)} m off)`)
  assert.ok(model.position.z < -0.3, `moved there (${model.position.z.toFixed(2)} m)`)
  world.run(70, clips)
  assert.equal(ragdoll.mode, 'active', 'risen, it is active again')
  // Up, it tells it, once; standing still after, it settles again as any active ragdoll at rest.
  const after = told.slice(told.indexOf('settled') + 1)
  assert.equal(after[0], 'gotUp', `up, it tells it (${told})`)
  assert.equal(after.filter((e) => e === 'gotUp').length, 1)
})

test('fallen off a ledge, it gets up on the ground it landed on: its model set down there, and it stands', async () => {
  const world = await ragdollWorld()
  // A ledge 1 m high, its edge 0.25 m before its soles; let go 0.4 m over it, it lands on it and
  // stands that far under its model.
  block(world, [2, 1, 2], [0, 0.5, 0.75])
  const { ragdoll } = made(world, [0, 1.4, 0])
  const told = heard(ragdoll)
  ragdoll.reflexes = { writhe: 0, getUp: 1 }
  ragdoll.mode = 'active'
  world.run(90)
  assert.ok(!told.includes('lostBalance'), `it landed on the ledge on its feet (${told})`)
  shove(ragdoll, [0, 0, -1], 180)
  for (let f = 0; f < 900 && !told.includes('gotUp'); f++) world.run(1)
  assert.ok(told.includes('gotUp'), `it got up (${told})`)
  world.run(120)
  const [model, pelvis] = [ragdoll.model.position.y, ragdoll.parts[0].position.y]
  assert.ok(
    Math.abs(model) < 0.03,
    `its model stands on the ground (${model.toFixed(3)} m over it)`,
  )
  assert.ok(pelvis > 0.8 && pelvis < 1.1, `it stands there (its pelvis ${pelvis.toFixed(3)} m)`)
  const after = told.slice(told.indexOf('gotUp'))
  assert.ok(!after.includes('lostBalance'), `up, its feet stand on that ground (${after})`)
})

/** An active ragdoll made on the page, its get-up at 1, its bodies at rest 2 m along z from where
 *  the animation stands: it rises at the next frame, which it is handed to. */
function lyingActive() {
  const page = ragdollPage()
  const placed = page.place()
  const { ragdoll } = placed
  const told = heard(ragdoll)
  ragdoll.reflexes = { getUp: 1 }
  ragdoll.mode = 'active'
  page.frame()
  const id = ofOp(taken(page.writer), OP.ragdoll)[0].words[1]
  page.tick(id, ragdoll, RAGDOLL_STATUS.fallen | RAGDOLL_STATUS.rested, [0, 0, 2])
  return { page, told, ...placed }
}

test('rising, the targets it sends are where its model now stands, never where it stood before its fall (no module)', () => {
  const { page, ragdoll, model } = lyingActive()
  page.frame()
  assert.equal(ragdoll.mode, 'animated', 'it rose')
  assert.ok(Math.abs(model.position.z - 2) < 1e-6, `its model moved there (${model.position.z})`)
  const [pose] = ofOp(taken(page.writer), OP.ragdollPose)
  const pelvis = pose.floats[RAGDOLL_POSE_WORDS + 2]
  assert.ok(Math.abs(pelvis - 2) < 1e-6, `its pelvis is aimed where it lies (z ${pelvis})`)
})

test("set 'animated' while it rises, its get-up stops there: it never turns 'active' by itself (no module)", () => {
  // Left alone, it is up and active once its blend is done.
  const alone = lyingActive()
  for (let f = 0; f < 60; f++) alone.page.frame()
  assert.deepEqual([alone.ragdoll.mode, alone.told.at(-1)], ['active', 'gotUp'])
  const { page, ragdoll, told } = lyingActive()
  page.frame()
  assert.equal(ragdoll.mode, 'animated', 'it rose')
  // The editor stops its simulation.
  ragdoll.mode = 'animated'
  for (let f = 0; f < 120; f++) page.frame()
  assert.equal(ragdoll.mode, 'animated', 'still animated')
  assert.ok(!told.includes('gotUp'), `no get-up told (${told})`)
})

test('made again while it rises (setAsset), its get-up goes on to its end: active again, told so (no module)', () => {
  const { page, ragdoll, asset, told } = lyingActive()
  page.frame()
  assert.equal(ragdoll.mode, 'animated', 'it rose')
  ragdoll.setAsset(asset)
  for (let f = 0; f < 60; f++) page.frame()
  assert.deepEqual([ragdoll.mode, told.at(-1)], ['active', 'gotUp'])
})

test('its get-up waits and blends as its tuning says: getUp.wait by 1 - getUp, then getUp.blend (no module)', () => {
  const { page, ragdoll, told } = lyingActive()
  ragdoll.reflexes = { getUp: 0.5 }
  ragdoll.tuning = { getUp: { wait: 0.2, blend: 0.1 } }
  let rose = -1,
    up = -1
  for (let f = 0; f < 120 && up < 0; f++) {
    page.frame()
    if (rose < 0 && ragdoll.mode === 'animated') rose = f
    if (told.includes('gotUp')) up = f
  }
  // A tenth of a second's wait and a tenth's blend at 60 frames a second; the defaults', 60 and 30.
  assert.ok(rose >= 4 && rose <= 8, `it rose at frame ${rose}`)
  assert.ok(up - rose >= 4 && up - rose <= 8, `up ${up - rose} frames after it rose`)
})

/** The angle between two turns, radians. */
const turnBetween = (a: ArrayLike<number>, b: ArrayLike<number>) =>
  2 * Math.acos(Math.min(1, Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3])))

test("its get-up plays over the model's own animation, and blends out into it at its end", async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  const told = heard(ragdoll)
  ragdoll.reflexes = { writhe: 0, getUp: 1 }
  ragdoll.getUpClips = {
    faceUp: holdClip('handL', FACE_UP, 0.5),
    faceDown: holdClip('handL', FACE_DOWN, 0.5),
  }
  // The page's animation: a clip holding the hand unturned, on the model's mixer.
  const STILL = [0, 0, 0, 1]
  new Mixer(model).clipAction(holdClip('handL', STILL, 1)).play()
  const clips = () => advanceMixers(world.scene, PHYSICS_STEP)
  world.run(2, clips)
  ragdoll.mode = 'active'
  world.run(20, clips)
  shove(ragdoll, [0, 0, -1], 180)
  const hand = model.bone('handL')!
  for (let f = 0; f < 600 && ragdoll.mode === 'active'; f++) world.run(1, clips)
  assert.equal(ragdoll.mode, 'animated', `it rose (${told})`)
  const turns = [[...hand.quaternion.elements]]
  for (let f = 0; f < 90 && !told.includes('gotUp'); f++) {
    world.run(1, clips)
    turns.push([...hand.quaternion.elements])
  }
  assert.ok(told.includes('gotUp'), `it got up (${told})`)
  const whole = turnBetween(FACE_DOWN, STILL)
  assert.ok(turnBetween(turns[0], FACE_DOWN) < 1e-4, 'it rose by its clip')
  assert.ok(turnBetween(turns.at(-1)!, STILL) < 1e-4, 'up, the hand is the animation’s again')
  const steps = turns.slice(1).map((turn, k) => turnBetween(turn, turns[k]))
  const jump = maxOf(steps)
  assert.ok(jump < whole / 4, `blended out, no frame turns it by ${jump.toFixed(3)} of ${whole}`)
})

test("up, a bone its get-up turns that the model's animation does not is the animation's again, never as it lay", async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  const told = heard(ragdoll)
  ragdoll.reflexes = { writhe: 0, getUp: 1 }
  // The get-up turns the left upper arm down and back to its rest; the model's own animation holds
  // the head alone, never the arm.
  const arm = model.bone('upperArmL')!,
    rest = [...arm.quaternion.elements]
  const getUp = holdClip('upperArmL', [0, 0, Math.SQRT1_2, Math.SQRT1_2], 0.5, rest)
  ragdoll.getUpClips = { faceUp: getUp, faceDown: getUp }
  new Mixer(model).clipAction(holdClip('head', [0, 0, 0, 1], 1)).play()
  const clips = () => advanceMixers(world.scene, PHYSICS_STEP)
  world.run(2, clips)
  ragdoll.mode = 'active'
  world.run(20, clips)
  shove(ragdoll, [0, 0, -1], 180)
  let lay = rest
  for (let f = 0; f < 600 && ragdoll.mode === 'active'; f++) {
    lay = [...arm.quaternion.elements]
    world.run(1, clips)
  }
  assert.equal(ragdoll.mode, 'animated', `it rose (${told})`)
  const fell = turnBetween(lay, rest)
  assert.ok(fell > 0.1, `it lay with its arm turned from its rest (${fell.toFixed(3)} rad)`)
  for (let f = 0; f < 90 && !told.includes('gotUp'); f++) world.run(1, clips)
  assert.ok(told.includes('gotUp'), `it got up (${told})`)
  // Given back to the animation, its bones are the animation's: the arm at its rest, as Unreal's
  // anim graph tops up from the reference pose — never from the pose the physics drew it in.
  ragdoll.mode = 'animated'
  world.run(1, clips)
  const off = turnBetween(arm.quaternion.elements, rest)
  assert.ok(off < 1e-3, `the arm is at its rest, not as it lay (${off.toFixed(4)} rad off)`)
})

test('at rest after its fall, thrown up again, it rests no more until it stills, then tells it settled anew', async () => {
  const world = await ragdollWorld()
  const { ragdoll, id } = made(world)
  const told = heard(ragdoll)
  ragdoll.reflexes = { getUp: 0, writhe: 0 }
  ragdoll.mode = 'active'
  const run = watch(world, id)
  run.run(30)
  shove(ragdoll, [0, 0, -1], 180)
  run.run(400)
  assert.ok(run.has(RAGDOLL_STATUS.rested), `it came to rest (${told})`)
  // Thrown a quarter of a metre up off the ground it lay on.
  shove(ragdoll, [0, 1, 0], 150)
  run.run(8)
  assert.ok(!run.has(RAGDOLL_STATUS.rested), 'in the air again, it is not at rest')
  run.run(400)
  assert.ok(run.has(RAGDOLL_STATUS.rested), 'still again, it is at rest')
  assert.equal(told.filter((e) => e === 'settled').length, 2, `settled told anew (${told})`)
})

/** How far over the ground an arm alone is laid, m: its upper arm drops this, its thinner forearm
 *  a centimetre more — faster than the module's rest speed (0.08 m/s), less than a body moves while
 *  Jolt still lets it sleep (0.03 m/s over its 0.5 s). */
const LAID = 0.005
/** How far its animation is raised once it lies, m: past half its standing height over its soles
 *  (an arm's radius) it has fallen; within a metre, it is not carried there. */
const RAISED = 0.5

test('lying still from its fall on, put to sleep before its own rest time is up: at rest in the very step it sleeps, as the page hears it settled', async () => {
  const world = await ragdollWorld()
  // An arm alone, its upper arm the root, laid along the ground.
  const { ragdoll, model, id } = made(world, [0, 0, 0], {
    asset: ({ parts }) => {
      const upper = parts.findIndex((p) => p.role === 'upperArm' && p.side < 0)
      const lower = parts.findIndex((p) => p.role === 'lowerArm' && p.side < 0)
      return {
        parts: [
          { ...parts[upper], parent: -1 },
          { ...parts[lower], parent: 0 },
        ],
      }
    },
  })
  ragdoll.reflexes = { writhe: 0, getUp: 0 }
  world.run(2)
  model.position.y += LAID - Math.min(lowestOf(ragdoll, 0), lowestOf(ragdoll, 1))
  world.run(2)
  // Neither held nor moved by its muscles, it drops onto the ground: Jolt's sleep clock runs from
  // this step, the module's rest clock from the step it lies, a quarter second after it lands.
  ragdoll.strength = 0
  ragdoll.hold = 0
  ragdoll.mode = 'active'
  const run = watch(world, id)
  run.run(1)
  model.position.y += RAISED
  run.run(120)
  const [asleep, rested] = [
    run.rose.get(RAGDOLL_STATUS.asleep),
    run.rose.get(RAGDOLL_STATUS.rested),
  ]
  const told = `asleep at frame ${asleep}, at rest at frame ${rested}`
  assert.ok(
    asleep !== undefined && rested !== undefined,
    `it fell asleep and came to rest: ${told}`,
  )
  assert.equal(rested, asleep, `at rest in the frame it fell asleep: ${told}`)
})
