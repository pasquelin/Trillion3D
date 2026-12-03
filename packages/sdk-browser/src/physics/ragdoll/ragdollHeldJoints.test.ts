// A ragdoll held to what the solve never moves has its joints closed after each step
// (`ragdollHeld.cpp`): the person-jointed humanoid with hands, limp, hung by one hand or by both
// from static blocks where they were made, comes to rest with every joint on its place — where
// its light hand between the hold and its whole weight stood 13 mm off its wrist. The closing
// crosses each joint of its walk once a step — every joint, but the one where the walks from two
// holds meet —, none of a ragdoll held by nothing. Each showing prints its step's cost. Lengths
// in metres, a frame one fixed step.
import test from 'node:test'
import assert from 'node:assert/strict'
import { maxOf } from '../../../../math/src/sequence/lists.ts'
import { ragdollWorld } from './ragdoll.fixture.ts'
import { centreOf, made, STEP, withPerson } from './ragdollBehaviour.fixture.ts'
import { frames, n } from './ragdollBehaviourBody.fixture.ts'
import { gapOf, holdHands, jointsOf, type Made } from './ragdollJoints.fixture.ts'
import { NO_REFLEXES } from './ragdollReflexes.fixture.ts'

/** How fast its fastest part may move with the body at rest, m/s, and how far off its joint a
 *  part may stand then, m: a few millimetres, what the eye does not see (`ragdollStability`). */
const STILL = 0.1
const APART = 0.005

/** The humanoid made with its soles 1.2 m up, limp, no reflex, its hands of `sides` held where
 *  they were made, watched `seconds`: its part count; the widest any joint stood apart at rest —
 *  no part faster than `STILL` — and at which part, and the frames at rest; the joints the
 *  closing crossed at each step, each count seen; and what a step of its world took, ms. */
async function hung(sides: readonly (-1 | 1)[], seconds: number) {
  const world = await ragdollWorld()
  let joints: Made[] = []
  const { ragdoll } = made(world, [0, 1.2, 0], {
    asset: withPerson,
    patch: (c) => (joints = jointsOf(c)),
  })
  ragdoll.reflexes = NO_REFLEXES
  ragdoll.mode = 'limp'
  holdHands(world, ragdoll, sides)
  const visits = world.jolt.raw.exports.jolt_held_visits as () => number
  const joined = ragdoll.parts.slice(1).map((_, k) => k + 1)
  const was = ragdoll.parts.map((_, k) => centreOf(ragdoll, k))
  const still = { apart: 0, at: 'none', frames: 0 }
  const crossed = new Set<number>()
  let spent = 0
  for (let f = 0; f < frames(seconds); f++) {
    const [before, from] = [visits(), performance.now()]
    world.run(1)
    spent += performance.now() - from
    crossed.add(visits() - before)
    const speeds = ragdoll.parts.map((_, k) => {
      const now = centreOf(ragdoll, k)
      const speed = now.distanceTo(was[k]) / STEP
      was[k] = now
      return speed
    })
    if (maxOf(speeds) > STILL) continue
    still.frames++
    for (const k of joined) {
      const gap = gapOf(ragdoll, joints, k)
      if (gap <= still.apart) continue
      const { role, side } = ragdoll.asset.parts[k]
      still.apart = gap
      still.at = side ? `${role} ${side}` : role
    }
  }
  return { parts: ragdoll.parts.length, still, crossed, ms: spent / frames(seconds) }
}

/** What a showing read, printed. */
const told = ({ still, crossed, ms }: Awaited<ReturnType<typeof hung>>) =>
  `at rest ${still.frames} frames, ${n(still.apart * 1000)} mm off its joint at its ${still.at}; ` +
  `joints crossed a step ${[...crossed].sort((a, b) => a - b).join(', ')}; ` +
  `${ms.toFixed(3)} ms a step`

for (const [name, sides] of [
  ['one hand', [-1]],
  ['both hands', [-1, 1]],
] as const)
  test(`hung limp by ${name} from what never moves, every joint stands on its place at rest, each crossed once a step but where two holds' walks meet`, async (t) => {
    const got = await hung(sides, 6)
    t.diagnostic(`${name}: ${told(got)}`)
    const { parts, still, crossed } = got
    assert.ok(still.frames > 0, 'it came to rest')
    assert.ok(
      still.apart <= APART,
      `at rest, its ${still.at} ${n(still.apart * 1000)} mm off its joint`,
    )
    // Awake, every joint but those where two walks meet; asleep, none.
    const each = parts - sides.length
    assert.ok(crossed.has(each), `no step crossed its ${each} joints: ${[...crossed].join(', ')}`)
    assert.ok(
      [...crossed].every((c) => c === each || c === 0),
      `a step crossed ${[...crossed].join(', ')}`,
    )
  })

test('a ragdoll held by nothing has none of its joints crossed', async (t) => {
  const got = await hung([], 1)
  t.diagnostic(`held by nothing: ${told(got)}`)
  assert.deepEqual([...got.crossed], [0])
})
