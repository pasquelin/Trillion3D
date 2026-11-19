// What lies on an arm alone, laid along the ground as a hand lies and sent set on its ground
// (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`), as its ground raises it in one step — a block set
// under its hand —, at the module's own level: what the ground raises it by is a change of place,
// never a motion (`ragdollDrive.cpp` applyDrive). A bag lying on it is put up with it, pushed out
// of it by the solver's position correction, which gives it no speed: never thrown. On the
// committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BODY_INDEX, POSE_WORDS } from '../../../../sdk-core/src/physics/layout.ts'
import { DEFAULT_PENETRATION_SLOP } from '../../../../sdk-core/src/physics/options.ts'
import { lowestOf, STEP, type World } from './ragdollBehaviour.fixture.ts'
import { boxAt, HAND, laidArm, setOnGround, topOf } from './ragdollGetUpGroundArm.fixture.ts'
import { bodiesOf, capsuleIn, capsuleNow, mm } from './ragdollGetUpGround.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** How far the block set under the hand raises the whole arm in one step, m: 4 cm — 2.4 m/s over
 *  the physics' step of 1/60 s; carried at that speed, what lies on the arm is thrown some 30 cm
 *  up. */
const RISE = 0.04
/** A bag lying across the upper arm, m — along it, thick, across it — and kg: lighter than the
 *  arm (3.7 kg), which pushes it aside and never stands on it (`standsFirm`). Its centre 2 cm over
 *  where it touches the arm, under the upper arm's 5 cm radius, it lies on the round arm steady;
 *  the arm put 4 cm into it from under it, its shortest way out is up — under the upper arm's
 *  radius and half its own thickness, 7 cm. Laid 2 mm over the arm's top. */
const BAG = [0.14, 0.04, 0.12] as const
const BAG_MASS = 0.5
const DROPPED = 0.002
/** Frames the bag settles on the arm, and frames it is watched once the arm rose: a second. */
const SETTLE = 30
const WATCHED = 60
/** How far the bag's underside may stand off the arm's top resting on it, m: over it by 5 mm, in
 *  it by the slop a body at rest sinks into what it lies on and 5 mm more. */
const ON = 0.005

/** The bag on `ragdoll`'s upper arm (the root) as it stands — the arm lying along x —, its middle
 *  over the upper arm's: its mesh. */
function bagOn(world: World, ragdoll: Ragdoll) {
  const upper = capsuleNow(ragdoll, 0)
  const at = [upper.centre.x, topOf(upper) + BAG[1] / 2 + DROPPED, upper.centre.z]
  return boxAt(world, BAG, at, 'bag', BAG_MASS).mesh
}

/** A static block under the core of `ragdoll`'s hand as it stands — the arm lying along x —,
 *  under none of its upper arm, and across it twice its width: its top `reach` over the hand's
 *  lowest point. */
function blockUnderHand(world: World, ragdoll: Ragdoll, reach: number) {
  const { centre, halfHeight, radius } = capsuleNow(ragdoll, HAND)
  const top = lowestOf(ragdoll, HAND) + reach
  boxAt(world, [2 * halfHeight, top, 4 * radius], [centre.x, top / 2, centre.z], 'block')
}

/** What a watch of the bag left: its centre's height as the last step that wrote it left it, m,
 *  and the arm's bodies as the last step that wrote them did (`bodiesOf`) — none before any. */
interface Seen {
  readonly y: number
  readonly bodies: Float32Array | null
}

/** One frame of `world`, as `World.run` steps it: the bag's pose record in body slot `slot` — its
 *  centre's height, m, and its speed up, m/s; `null` for a step that wrote none, the bag at rest —,
 *  and the arm's bodies the step wrote (`bodiesOf`). */
function frameOf(world: World, slot: number) {
  world.frame()
  const count = world.step()
  const words = world.jolt.poses(count)
  const floats = new Float32Array(words.buffer, words.byteOffset, words.length)
  let bag: { y: number; up: number } | null = null
  for (let o = 0; o < count * POSE_WORDS; o += POSE_WORDS)
    if ((words[o] & BODY_INDEX) === slot) bag = { y: floats[o + 2], up: floats[o + 9] }
  world.receive()
  world.frame(0)
  return { bag, bodies: bodiesOf(world) }
}

/** The top of the upper arm where its body stands in `bodies`, m. */
const armTopIn = (ragdoll: Ragdoll, bodies: Float32Array) => topOf(capsuleIn(ragdoll, bodies, 0))

/** How far the bag's underside stands over the upper arm's top as `seen` left them, m: under 0,
 *  in it. */
const lying = (ragdoll: Ragdoll, { y, bodies }: Seen) => y - BAG[1] / 2 - armTopIn(ragdoll, bodies!)

/** Runs `world` `frames` frames (`frameOf`) on from `from`: the bag and the arm as the last of them
 *  left them, the fastest the bag rose, m/s — none written, it rose at none —, and the most its
 *  underside stood over the upper arm's top at a frame, m. */
function watchBag(world: World, ragdoll: Ragdoll, slot: number, frames: number, from: Seen) {
  let { y, bodies } = from
  let [fastest, over] = [0, -Infinity]
  for (let f = 0; f < frames; f++) {
    const read = frameOf(world, slot)
    bodies = read.bodies ?? bodies
    if (read.bag) {
      y = read.bag.y
      fastest = Math.max(fastest, read.bag.up)
    }
    if (bodies) over = Math.max(over, lying(ragdoll, { y, bodies }))
  }
  return { y, bodies, fastest, over }
}

test('a light bag lying on an arm set on its ground, a block set under its hand raising the whole arm 4 cm in one step: the bag is put up with it, never thrown — it rises at no more than a tenth of the rise over the step, never stands over the arm, and rests on it after', async () => {
  const { world, ragdoll, arm } = await laidArm()
  const bag = bagOn(world, ragdoll)
  world.run(1)
  const slot = bag.physics!._index
  const laid = watchBag(world, ragdoll, slot, SETTLE, { y: bag.position.y, bodies: null })
  setOnGround(world, arm)
  const before = watchBag(world, ragdoll, slot, SETTLE, laid)
  const rested = lying(ragdoll, before)
  assert.ok(
    rested < ON && rested > -(DEFAULT_PENETRATION_SLOP + ON),
    `the bag lies on the arm before it rises (${mm(rested)} mm off its top)`,
  )
  const top = armTopIn(ragdoll, before.bodies!)
  blockUnderHand(world, ragdoll, RISE)
  const risen = watchBag(world, ragdoll, slot, 1, before)
  const rose = armTopIn(ragdoll, risen.bodies!) - top
  assert.ok(rose > RISE / 2, `the arm rose onto the block in one step (${mm(rose)} mm)`)
  const after = watchBag(world, ragdoll, slot, WATCHED, risen)
  const fastest = Math.max(risen.fastest, after.fastest)
  assert.ok(
    fastest < RISE / STEP / 10,
    `the bag rose at ${fastest.toFixed(2)} m/s: the arm's rise over the step is ${(RISE / STEP).toFixed(2)} m/s`,
  )
  assert.ok(after.over < ON, `the bag's underside stood ${mm(after.over)} mm over the arm`)
  const rests = lying(ragdoll, after)
  assert.ok(
    rests < ON && rests > -(DEFAULT_PENETRATION_SLOP + ON),
    `a second on, the bag rests on the arm (${mm(rests)} mm off its top)`,
  )
})
