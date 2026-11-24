// The frames a stumble on feet casts through the scene in (`jolt_scene_cast_visits`), counted
// frame by frame as `ragdollReflexCost.test.ts` counts its casts: a frame that casts is a frame of
// work besides — a step's landing looked for, a sole's ground proved (`ragdollStep.cpp` landing,
// standsOn, proofSpans, onProved) —, some 40 µs dearer for four bodies than one that casts none. A
// planted sole's end moving on is proved over the way it goes in the four world steps its proof
// casts, as far as its sole's cast reaches, not looked for by a cast at each of them; a proof that
// failed wide is tried again narrower as the end slows, and an end at rest stands on its proof. The
// shod humanoid staged on its feet by the engine (`balance` row), stood two seconds, shoved back at
// a leg a second.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ragdollBehaviour } from '../../../../sdk-core/src/physics/ragdoll/ragdollBehaviours.ts'
import { once } from './ragdollBehaviour.fixture.ts'
import { shod } from './ragdollBehaviourShot.fixture.ts'
import { staged } from './ragdollBehaviourStand.fixture.ts'

/** Frames it stands staged before the shove; frames watched after it: its steps, its stance
 *  closed, its soles come to rest. */
const STOOD = 120
const WATCHED = 180
/** The most frames its stumble casts in: its two swings look for their landing (22), its soles
 *  slide on 10 and 7.5 cm after their landings, faster than any proof pays for, each looked for by
 *  a cast a frame (13), and their ends are proved as they slow and come to rest (10). */
const MOST = 45
/** Its last frames, its soles at rest, and the most of them that cast: one proof again for each
 *  end of its soles, drifted past half its square. */
const REST = 80
const AT_REST = 4

/** The frames, from 1 to `WATCHED` after the shove, that cast, and its casts over them. */
async function stumble() {
  const { world, ragdoll } = await staged(ragdollBehaviour('balance'), shod)
  world.run(STOOD)
  const visits = world.jolt.raw.exports.jolt_scene_cast_visits as () => number
  ragdoll.show('balance', {}, { kind: 'shove', toward: 'back', speed: 1 })
  const casting: number[] = []
  let casts = 0
  for (let f = 1; f <= WATCHED; f++) {
    const before = visits()
    world.run(1)
    if (visits() > before) casting.push(f)
    casts += visits() - before
  }
  return {
    ragdoll,
    casting,
    told: `${casts} casts in ${casting.length} frames: ${casting.join(' ')}`,
  }
}

/** Its stumble (`stumble`) run once a process, what it tells read by both tests, neither changing
 *  it. */
const stumbled = once(stumble)

test('shoved back at a leg a second on its feet, its stumble casts in no more frames than its swings and its soles sliding on ask: a sole moving on is proved over its way, not cast for at each step', async () => {
  const { ragdoll, casting, told } = await stumbled()
  assert.ok(ragdoll.is('standing'), `it stood: ${told}`)
  assert.ok(casting.length <= MOST, `in ${MOST} frames at most: ${told}`)
})

test('shoved back at a leg a second on its feet, its soles at rest cast no more: a proof that failed wide is tried again narrower as its end slows, and a still end stands on it', async () => {
  const { ragdoll, casting, told } = await stumbled()
  const resting = casting.filter((f) => f > WATCHED - REST)
  assert.ok(ragdoll.is('standing'), `it stood: ${told}`)
  assert.ok(resting.length <= AT_REST, `in ${AT_REST} of its last ${REST} frames at most: ${told}`)
})
