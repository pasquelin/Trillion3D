// On one foot — its animation holds the other leg up —, a ragdoll pushed past its foot steps with
// the leg in the air: the foot it stands on stays where it stands.
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../../sdk-core/src/physics/options.ts'
import { advanceMixers, Mixer } from '../../../../sdk-core/src/world/animation/index.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { centreOf, lineOf, lowestOf } from './ragdollBehaviour.fixture.ts'
import { flatGap } from './ragdollBehaviourStand.fixture.ts'
import { heard, holdClip, shove } from './ragdollReflexes.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** The left thigh's turn its animation holds: out to its side by 30° about its front, its sole
 *  some 0.17 m over its model's place, 0.55 m left of its middle. */
const RAISED = [0, 0, -Math.sin(Math.PI / 12), Math.cos(Math.PI / 12)]
/** The shove forward on its trunk, N·s: its capture point past the foot it stands on. */
const PUSH = 45
/** Frames after the shove through which its feet are watched: a reaction, then the step it asks
 *  for, some 0.4 m long. */
const WATCHED = 30
/** How far across the ground the foot it stands on may move meanwhile, and the least the foot
 *  that steps does, metres. */
const STAYS = 0.05
const STEPS = 0.2
/** How near the ground the stepping sole is once it has landed, m: from then the foot it stood on
 *  may step in turn — a step, not a slide. */
const LANDED = 0.01

/** The lower end of part `k`'s capsule's line as it stands now: a calf's, its ankle. */
function lowEndOf(ragdoll: Ragdoll, k: number) {
  const axis = lineOf(ragdoll, k)
  const down = -Math.sign(axis.y) * ragdoll.asset.parts[k].halfHeight
  return centreOf(ragdoll, k).addScaledVector(axis, down)
}

test('on one foot, pushed, it steps with the leg in the air: the foot it stands on stays where it stands', async () => {
  const world = await ragdollWorld()
  const { ragdoll, model } = world.place()
  // A hit takes no hold away: the balance alone answers the push.
  ragdoll.reflexes = { stagger: 0, getUp: 0 }
  new Mixer(model).clipAction(holdClip('thighL', RAISED, 1)).play()
  // A frame's clips advance before its physics, as a world's loop runs them.
  const clips = () => advanceMixers(world.scene, PHYSICS_STEP)
  const told = heard(ragdoll)
  world.run(2, clips)
  ragdoll.mode = 'active'
  world.run(10, clips)
  const [left, right] = [-1, 1].map((side) => ragdoll.part('calf', side as -1 | 1).index)
  const stands = lowestOf(ragdoll, right),
    raised = lowestOf(ragdoll, left)
  assert.ok(
    raised > stands + 0.08,
    `its left foot is up (its sole ${raised.toFixed(3)} m high, the right's ${stands.toFixed(3)})`,
  )
  const [stood, held] = [lowEndOf(ragdoll, right), lowEndOf(ragdoll, left)]
  shove(ragdoll, [0, 0, -1], PUSH)
  let stayed = 0,
    stepped = 0,
    landed = -1
  for (let f = 0; f < WATCHED && !told.includes('lostBalance'); f++) {
    world.run(1, clips)
    if (landed < 0) stayed = Math.max(stayed, flatGap(stood, lowEndOf(ragdoll, right)))
    stepped = Math.max(stepped, flatGap(held, lowEndOf(ragdoll, left)))
    if (landed < 0 && stepped > STEPS && lowestOf(ragdoll, left) < stands + LANDED) landed = f
  }
  assert.ok(told.includes('stumbled'), `it stepped (${told})`)
  assert.ok(stepped > STEPS, `the foot in the air stepped ${stepped.toFixed(3)} m, over ${STEPS}`)
  assert.ok(
    stayed < STAYS,
    `the foot it stands on moved ${stayed.toFixed(3)} m across the ground till its step landed (frame ${landed}), at most ${STAYS}`,
  )
})
