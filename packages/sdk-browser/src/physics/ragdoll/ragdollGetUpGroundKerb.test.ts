// What an arm alone, laid along the ground as a hand lies, sent set on its ground
// (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`) and its targets written raw, stands on, at the
// module's own level: a kerb under it, a board taken from under it or left there, a platform
// rising and a block set under a part of it held still, which it rises on — set on each, the part
// that bears it touching it, never held over it. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { block, lowestOf, STEP, type World } from './ragdollBehaviour.fixture.ts'
import {
  boxAt,
  HAND,
  KERB,
  laidArm,
  raisePose,
  runOn,
  setOnGround,
  topOf,
  underMiddle,
  watchArm,
} from './ragdollGetUpGroundArm.fixture.ts'
import {
  assertSetOn,
  bearingDepth,
  capsuleIn,
  capsuleNow,
  capsulesOf,
  castsOf,
  FIRST_FALL,
  mm,
  SINK,
  type Surface,
  surfaceOf,
} from './ragdollGetUpGround.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'

/** A static box `height` tall under the whole of part `k` of `ragdoll` as it stands, reaching past
 *  it every way as far as it is tall — the part lies more over it than beside it —: its mesh and
 *  its surface. */
function boxUnder(world: World, ragdoll: Ragdoll, k: number, height: number) {
  const { centre, line, halfHeight, radius } = capsuleNow(ragdoll, k)
  const reach = (along: number) => Math.abs(along) * halfHeight + radius + height
  const size = [2 * reach(line.x), height, 2 * reach(line.z)]
  return boxAt(world, size, [centre.x, height / 2, centre.z])
}

test('a kerb under a hand lying lower than its top — a hand carried onto it from beside, a kerb set under it —: set on its ground, the arm rises onto it and is set on it, risen by what puts its hand on the kerb’s top at least and its lowest part at most, no part of it in it', async () => {
  const { world, ragdoll, arm, pose } = await laidArm()
  const top = topOf(capsuleNow(ragdoll, HAND))
  assert.ok(top < KERB, `its hand's top lies under the kerb's (${mm(top)} mm)`)
  // The kerb reaches under its hand and under the end of its upper arm, which lies lower.
  const hand = KERB - lowestOf(ragdoll, HAND)
  const lowest = KERB - Math.min(lowestOf(ragdoll, 0), lowestOf(ragdoll, HAND))
  const kerb = boxUnder(world, ragdoll, HAND, KERB)
  setOnGround(world, arm)
  const watched = watchArm(world, ragdoll, pose, [kerb.surface], 30)
  const { written, most, deepest, part, frame, bears } = watched
  assert.ok(written, 'its bodies are written, set on its ground')
  assert.ok(
    most > hand - SINK && most < lowest + SINK,
    `it rose ${mm(most)} mm: its hand set on the kerb's top asks ${mm(hand)} mm, its lowest part ${mm(lowest)} mm`,
  )
  assert.ok(
    deepest < SINK,
    `its ${part} went ${mm(deepest)} mm into the kerb, ${frame - 1} frames after it was set on its ground`,
  )
  assertSetOn(bears, 'kerb')
})

/** A board under the hand, m thick: under the forearm's top, over its lowest point — what it comes
 *  down on, as any ground. */
const BOARD = 0.05

/** How far its root stands in `bodies` over where `pose` holds it, m. */
const raised = (bodies: Float32Array | null, pose: Float32Array) => bodies![1] - pose[1]

/** Asserts that `ragdoll`, its bodies as `bodies` holds them, its root's target in `pose`, stands
 *  on the board `board`: risen onto it by more than half its thickness, and set on it. */
function standsOnBoard(
  ragdoll: Ragdoll,
  bodies: Float32Array | null,
  pose: Float32Array,
  board: Surface,
) {
  assert.ok(bodies, 'its bodies are written, set on its ground')
  const by = raised(bodies, pose)
  assert.ok(by > BOARD / 2, `it rose onto the board (${mm(by)} mm)`)
  assertSetOn(bearingDepth(capsulesOf(ragdoll, bodies), [board]), 'board')
}

/** The arm of `laidArm`, a board under its hand (`boxUnder`), set on its ground ten frames since:
 *  risen onto the board and set on it (`standsOnBoard`), its bodies as the last of them wrote them
 *  (`runOn`). */
async function onBoard() {
  const laid = await laidArm()
  const board = boxUnder(laid.world, laid.ragdoll, HAND, BOARD)
  setOnGround(laid.world, laid.arm)
  const bodies = runOn(laid.world, 10)
  standsOnBoard(laid.ragdoll, bodies, laid.pose, board.surface)
  return { ...laid, board, bodies: bodies! }
}

test('raised onto a board under its hand, its targets still, the board taken away: it comes down onto the ground — then, raised by none and still, it casts nothing', async () => {
  const { world, pose, board, bodies: risen } = await onBoard()
  board.mesh.removeFromParent()
  const down = runOn(world, 30, risen)
  assert.ok(
    raised(down, pose) < SINK,
    `the board taken away, its targets still, it came down onto the ground: still ${mm(raised(down, pose))} mm over its pose`,
  )
  const casts = castsOf(world)
  const before = casts()
  runOn(world, 10, down)
  assert.equal(casts() - before, 0, 'down on the ground, raised by none, its targets still')
})

test('raised onto a board under its hand, its targets still and the board left where it is: it stands on it and reads its ground no more — no cast while nothing it stands on moves, wakes or goes', async () => {
  const { world, ragdoll, pose, board, bodies: risen } = await onBoard()
  const casts = castsOf(world)
  const before = casts()
  const still = runOn(world, 10, risen)
  assert.equal(
    casts() - before,
    0,
    'on the board where it was, its targets still: casts over 10 frames',
  )
  standsOnBoard(ragdoll, still, pose, board.surface)
})

/** How fast its pose rises off the board, m/s, for half a second: slower than a body let go falls
 *  at its first step — what lifts it shrinks slowly, the board holding it up. */
const RISING = 0.02

test('standing on a board as its pose rises slowly off it, the board taken away: it comes down from rest, no speed kept from the while the board held it', async () => {
  const { world, ragdoll, arm, pose: targets, board, bodies: risen } = await onBoard()
  let bodies: Float32Array | null = risen
  const rise = (frames: number) => {
    for (let f = 0; f < frames; f++) {
      raisePose(world, arm, targets, targets, RISING * STEP)
      bodies = runOn(world, 1, bodies)
    }
  }
  rise(Math.round(0.5 / STEP))
  standsOnBoard(ragdoll, bodies, targets, board.surface)
  const stood = bodies![1]
  board.mesh.removeFromParent()
  rise(1)
  const drop = stood - bodies![1]
  assert.ok(
    drop <= FIRST_FALL,
    `the board taken away, its root came down ${mm(drop)} mm in one step: more than the ${mm(FIRST_FALL)} mm a body let go falls from rest in one`,
  )
})

/** A platform's deck under the upper arm, m thick, how fast it rises, m/s, and for how long, s: a
 *  lift's, half a millimetre a step — under the depth a part may be in what it is over (`SINK`):
 *  its ground read before the step, the deck goes on by that step's rise —, past the upper arm's
 *  lowest point, raised onto the board — 4 cm over the ground, the board's 5 cm less the forearm's
 *  1.5 cm plus the upper arm's 5 mm —, by 3 cm: the deck's top ends 7 cm up. */
const DECK = 0.01
const LIFTING = 0.03
const LIFTED = 2

test('raised onto a board under its hand, its targets still, a platform rising under its upper arm: it rises on the platform and is set on it — no part of it in it', async () => {
  const { world, ragdoll, bodies: risen } = await onBoard()
  const { size, at } = underMiddle(ragdoll, risen, 0, DECK)
  const deck = block(world, size, at)
  deck.physics = { type: 'kinematic' }
  let bodies: Float32Array | null = risen
  let [deepest, bears] = [-Infinity, -Infinity]
  for (let f = 0; f < Math.round(LIFTED / STEP); f++) {
    // Raised as a page raises one: its node each frame, the simulation moving its body there.
    deck.position.y += LIFTING * STEP
    bodies = runOn(world, 1, bodies)
    const surface = surfaceOf('platform', size, [at[0], deck.position.y, at[2]])
    bears = bearingDepth(capsulesOf(ragdoll, bodies!), [surface])
    deepest = Math.max(deepest, bears)
  }
  assert.ok(
    deepest < SINK,
    `its targets still, a part of it went ${mm(deepest)} mm into the platform rising under it`,
  )
  assertSetOn(bears, 'platform')
})

/** How far a block set down under the upper arm, raised onto the board, reaches up into it, m: a
 *  centimetre over its lowest point. */
const REACHING = 0.01

test('raised onto a board under its hand, its targets still, a block set down under its upper arm reaching into it: it rises onto the block and is set on it — no part of it in it', async () => {
  const { world, ragdoll, pose, bodies: risen } = await onBoard()
  const upper = capsuleIn(ragdoll, risen, 0)
  const lowest = upper.centre.y - Math.abs(upper.line.y) * upper.halfHeight - upper.radius
  const { size, at } = underMiddle(ragdoll, risen, 0, lowest + REACHING)
  const added = boxAt(world, size, at, 'block')
  const { written, deepest, bears } = watchArm(world, ragdoll, pose, [added.surface], 10)
  assert.ok(written, 'its bodies are written, set on its ground')
  assert.ok(
    deepest < SINK,
    `its targets still, a part of it went ${mm(deepest)} mm into the block set under it`,
  )
  assertSetOn(bears, 'block')
})
