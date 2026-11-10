import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { advanceMixers, Mixer } from '../../../../sdk-core/src/world/animation/mixer.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { heard, holdClip, shove } from './ragdollReflexes.fixture.ts'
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
