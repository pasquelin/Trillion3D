// A get-up by its clip never takes its body through the ground, nor carries it there in a jump
// (`ragdollGetUp.ts`, `ragdollMade.ts`, `RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`). A clip is made on
// a floor of its own; its model is set down on the one height its body lay at — its lowest point,
// sunk into what it lies on by the world's penetration slop, as every body at rest is —; the ground
// it rises on is the world's: plain flat ground, or a mat's raised top under part of the body, and a
// clip whose pose presses its hands and lays its shins lower than its own floor. Kinematic on the
// clip and looked at by nothing, its forearms went into the mat as it pushed up and its shins lay
// under it; set on the clip at once, its bodies leapt 0.4 m in a step. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_PENETRATION_SLOP } from '../../../../sdk-core/src/physics/options.ts'
import { GROUND } from './ragdoll.fixture.ts'
import { centreOf, once, STEP } from './ragdollBehaviour.fixture.ts'
import {
  capsuleNow,
  depthOf,
  mm,
  nameOf,
  SINK,
  type Surface,
  surfaceOf,
} from './ragdollGetUpGround.fixture.ts'
import { felledOn, MAT } from './ragdollGetUpGroundRise.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** How many times its even share of the blend a step may carry a body: the eased blend's quickest
 *  step is one and a half (`smoothstep`'s), and the whole pose rises as fast again as a part the
 *  blend presses into the ground goes down. */
const EASED = 3

/** The world's floor, its top at 0, and the mat laid on it. */
const FLOOR = surfaceOf('floor', GROUND, [0, -GROUND[1] / 2, 0])
const MAT_TOP = surfaceOf("mat's raised top", MAT.size, MAT.at)

/** How deep part `k` of `ragdoll` is in the deepest of `surfaces` it is in, m, and which. */
function deepest(ragdoll: Ragdoll, k: number, surfaces: readonly Surface[]) {
  let most = { depth: -Infinity, surface: '' }
  for (const surface of surfaces) {
    const depth = depthOf(capsuleNow(ragdoll, k), surface)
    if (depth > most.depth) most = { depth, surface: surface.name }
  }
  return most
}

/** The humanoid of `felledOn(onMat)`, from the frame it rises in to the last it plays animated.
 *  How deep each part lay in what it is over is the solver's rest, not the get-up's, and its parts
 *  are measured from the next frame on, through its blend and its clip. Whether it rose and got up,
 *  what it told; its parts' deepest into what lies under them from its first pose on — which part,
 *  into what, how deep, how far into its get-up, s, and how deep that part lay —; over its blend,
 *  from the pose it lay in to the clip's, the longest path a part went, the blend's steps, and the
 *  longest step a part made — which, when —; the casts its steps made from its rise on
 *  (`jolt_scene_cast_visits`) — its sweeps of the scene and its readings of one body they met —,
 *  the steps they were made over and its parts' count. */
const gettingUp = once(async (onMat: boolean) => {
  const { world, ragdoll, told, clips } = await felledOn(onMat)
  const surfaces = onMat ? [FLOOR, MAT_TOP] : [FLOOR]
  const rose = ragdoll.mode === 'animated'
  const casts = world.jolt.raw.exports.jolt_scene_cast_visits as () => number
  const before = casts()
  const lay = ragdoll.parts.map((_, k) => deepest(ragdoll, k, surfaces).depth)
  const centres = () => ragdoll.parts.map((_, k) => centreOf(ragdoll, k))
  const blendSteps = Math.round(ragdoll.tuning.getUp.blend / STEP)
  const paths = ragdoll.parts.map(() => 0)
  const worst = { depth: -Infinity, part: '', surface: '', at: 0, lay: 0 }
  const longest = { step: 0, part: '', at: 0 }
  let last = centres()
  let [frame, cast, steps] = [0, 0, 0]
  for (; ragdoll.mode === 'animated' && frame < 300; frame++) {
    // The casts of the steps run since its rise, each one grounded.
    ;[cast, steps] = [casts() - before, frame]
    const now = centres()
    ragdoll.parts.forEach((part, k) => {
      if (frame === 0) return
      const { depth, surface } = deepest(ragdoll, k, surfaces)
      if (depth > worst.depth)
        Object.assign(worst, { depth, part: nameOf(part), surface, at: frame * STEP, lay: lay[k] })
      // Its blend, and the step its bodies reach its last pose in.
      if (frame > blendSteps + 1) return
      const step = now[k].distanceTo(last[k])
      paths[k] += step
      if (step <= longest.step) return
      Object.assign(longest, { step, part: nameOf(part), at: frame * STEP })
    })
    last = now
    world.run(1, clips)
  }
  const up = told.includes('gotUp')
  const path = maxOf(paths)
  return { rose, up, told, worst, longest, path, blendSteps, cast, steps, parts: lay.length }
})

/** Asserts that the humanoid of `gettingUp(onMat)` rose by its clip and got up, and that no part
 *  went into what it is over past `SINK` from its first pose on, through its blend and its clip. */
async function outOfTheGround(onMat: boolean) {
  const { rose, up, told, worst } = await gettingUp(onMat)
  assert.ok(rose, `at rest after its fall, it rose by its clip (${told})`)
  assert.ok(up, `it got up (${told})`)
  const { depth, part, surface, at, lay } = worst
  assert.ok(
    depth < SINK,
    `its ${part} went ${mm(depth)} mm into the ${surface}, ${at.toFixed(2)} s into its get-up (it lay ${mm(lay)} mm in it)`,
  )
}

test('rising by a clip that presses its hands and lays its shins under its own floor, on a floor with a mat’s raised top under part of it, no part goes under the ground it is over', async () => {
  await outOfTheGround(true)
})

test('rising by that clip on plain flat ground, no part goes under the floor, through its blend and its clip', async () => {
  await outOfTheGround(false)
})

test('from the pose it lay in into its clip, no body leaps: no step carries one past three times its even share of the longest path a part takes over the blend, and the slop it lay sunk in', async () => {
  for (const onMat of [true, false]) {
    const { rose, longest, path, blendSteps } = await gettingUp(onMat)
    assert.ok(rose, 'it rose by its clip')
    const most = (EASED * path) / blendSteps + DEFAULT_PENETRATION_SLOP
    const { step, part, at } = longest
    assert.ok(
      step <= most,
      `${onMat ? 'on the mat' : 'on flat ground'}, its ${part} moved ${mm(step)} mm in one step (${(step / STEP).toFixed(2)} m/s), ${at.toFixed(2)} s into its get-up: more than ${mm(most)} mm, its longest path over the blend ${path.toFixed(3)} m spread over ${blendSteps} steps`,
    )
  }
})

test('set on its ground as it rises, it casts one capsule a part a step at most: its sweeps of the scene and its readings of what lies over a part, all counted', async () => {
  const { cast, steps, parts } = await gettingUp(true)
  assert.ok(cast > 0, 'it looked at the ground under it')
  assert.ok(cast <= parts * steps, `${cast} casts over ${steps} steps of ${parts} parts`)
})
