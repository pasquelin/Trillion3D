// A get-up by its clip plays where its clip's author put it, raised as one by what the world's
// ground asks over the ground its clip was made on — never by how deep a part's capsule reaches
// under that ground (`ragdollGetUp.ts`, `ragdollMade.ts`, `RAGDOLL_GROUNDED`,
// `ragdollGrounded.cpp`). Its clip is made on a floor of its own, the plane through its model's
// origin; its get-up sets that model on the one height its body lay at — its lowest point, sunk
// into what it lies on as a body at rest is —; on all fours, the clip presses its hands 3 to 9 cm
// and lays its shins up to 6 cm under its floor, as a fitted ragdoll's capsules, fatter than the
// body a clip is made for, reach under its floor where it plants them. Raised onto the highest
// ground any capsule is asked under, its whole body would float over its clip by their depth. On
// flat ground each body stands where its target holds it, raised by what the floor asks of a part
// read on its clip's floor — its model's depth under the floor while a part is held on or under
// its own —; felled across a mat's edge, its legs on the floor and its model set there, its hands
// planted over the mat's raised top, by the mat's height over its model's floor; its model let
// down 5 cm more, by those 5 cm more. Up, it stands. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_PENETRATION_SLOP } from '../../../../sdk-core/src/physics/options.ts'
import { PART_POSE_WORDS } from '../../../../sdk-core/src/physics/ragdoll/ragdollLayout.ts'
import { gap } from './ragdoll.fixture.ts'
import { once, STEP, type World } from './ragdollBehaviour.fixture.ts'
import { castsOf, madeOf, mm, nameOf, SINK } from './ragdollGetUpGround.fixture.ts'
import {
  assertOnFloor,
  felledOn,
  floorAsks,
  LONGEST,
  MAT_HEIGHT,
  offRaised,
  sunkDeeper,
  underMat,
  type Under,
} from './ragdollGetUpGroundRise.fixture.ts'
import type { Ragdoll } from './ragdollTypes.ts'
import { maxOf } from '../../../../math/src/sequence/lists.ts'

/** How far its model is let down under where its get-up set it, m, after its first step set on
 *  its ground: a model read 5 cm low. */
const LOWERED = 0.05
/** How long it is watched once up, s, and how far its pelvis may stand from its standing height
 *  then, m. */
const STANDS = 2
const STOOD = 0.05
/** How many times its even share of the blend a step may carry a body: the eased blend's quickest
 *  step is one and a half (`smoothstep`'s), and the whole pose rises as fast again as a part the
 *  blend takes down onto its clip's floor over a mat goes down. */
const EASED = 3

/** The farthest a body stood off where its ground sets it, or a step carried one: by how much, m,
 *  which part, when — seconds into its get-up. */
interface Mark {
  by: number
  part: string
  at: number
}
const mark = (): Mark => ({ by: -Infinity, part: '', at: 0 })
/** `kept` made the farther of it and `by`, of `part`, at `at`: a number — one that is not would
 *  pass every bound read off it. */
function keep(kept: Mark, by: number, part: string, at: number) {
  assert.ok(Number.isFinite(by), `its ${part} read ${by} m, ${at.toFixed(2)} s into its get-up`)
  if (by > kept.by) Object.assign(kept, { by, part, at })
}

/** Over its blend or its clip: how many of its steps were read in it, and the farthest its bodies
 *  stood off where their targets held them raised by what its ground asks. */
interface Held {
  read: number
  far: Mark
}
const held = (): Held => ({ read: 0, far: mark() })

/** What its get-up's steps held (`readStep`): over its blend and its clip (`Held`); the most a
 *  step carried a body past its target's own move and the change of what its ground asks
 *  (`leap`); over its blend, the highest its bodies stood over where their targets held them
 *  raised by what its ground asks (`high`), on the mat the deepest a part held over its clip's
 *  floor stood in what lies under it past how deep it lay or `SINK` (`over`), each part's path and
 *  the longest step a part made. */
interface Watch {
  readonly blend: Held
  readonly clip: Held
  readonly leap: Mark
  readonly high: Mark
  readonly over: Mark
  readonly paths: number[]
  readonly longest: Mark
}
const watchOf = (parts: number): Watch => ({
  blend: held(),
  clip: held(),
  leap: mark(),
  high: mark(),
  over: mark(),
  paths: new Array<number>(parts).fill(0),
  longest: mark(),
})

/** What a step left: its bodies and its targets (`PART_POSE_WORDS` a part), and what its ground
 *  asked of them, m. */
interface Read {
  bodies: Float32Array
  targets: Float32Array
  asks: number
}

/** One frame of `world`, its clips advanced by `clips` first, read as its step left it — where
 *  `World.run` draws it once more after. */
function frameOn(world: World, clips: () => void) {
  clips()
  world.frame()
  world.step()
  world.receive()
}

/** Reads `world`'s ragdoll as its step `s` set on its ground left it — its frame blended or not
 *  (`blends`: its blend not done as the frame began, `Made.recovery`) —, `last` what the one
 *  before left — before its first, where its bodies lay, its targets taken there, asked nothing —,
 *  into `seen`: how far its bodies stand off where their targets hold them raised by what its
 *  ground asks — on flat ground what the floor asks (`floorAsks`), on the mat (`under`) its raised
 *  top's height over its model's floor, which its hands held under that floor over it ask —, in
 *  its blend (its frame blended) or its clip (its blend done after it), the step counted there —
 *  the step its blend ends in, in both —; how far a step carried a body past its target's own move
 *  and the change of what its ground asks — its first puts its pose up at once from none to what
 *  its ground asks, no body carried past its target's move by more —; over its blend, how far each
 *  body moved, how high one stood over its target so raised and, on the mat, how deep a part held
 *  over its clip's floor stood in what lies under it past how deep it lay, or `SINK`. What this
 *  step left. */
function readStep(
  world: World,
  ragdoll: Ragdoll,
  { under, s, last, blends }: { under: Under | null; s: number; last: Read; blends: boolean },
  seen: Watch,
): Read {
  const made = madeOf(world),
    at = s * STEP
  const bodies = made.to.slice(),
    targets = made.pose.targets.slice(),
    plane = ragdoll.model.position.y
  const asks = under ? MAT_HEIGHT - plane : floorAsks(ragdoll, targets, plane)
  const { far, high } = offRaised(world, ragdoll, asks)
  for (const phase of [blends && seen.blend, made.recovery.left <= 0 && seen.clip]) {
    if (!phase) continue
    phase.read++
    keep(phase.far, far.by, far.part, at)
  }
  if (blends) keep(seen.high, high.by, high.part, at)
  for (let k = 0; k < ragdoll.parts.length; k++) {
    const o = k * PART_POSE_WORDS,
      part = nameOf(ragdoll.parts[k])
    const moved = gap(bodies.subarray(o), last.bodies.subarray(o))
    const past = moved - gap(targets.subarray(o), last.targets.subarray(o))
    keep(seen.leap, past - Math.abs(asks - last.asks), part, at)
    if (!blends) continue
    seen.paths[k] += moved
    keep(seen.longest, moved, part, at)
    // Held over its clip's floor, a part asks what lies under it (`sunkDeeper`).
    const sunk = under && sunkDeeper(ragdoll, under, { bodies, targets }, k, plane)
    if (sunk) keep(seen.over, sunk.by, `${part} (in the ${sunk.surface})`, at)
  }
  return { bodies, targets, asks }
}

/** The humanoid of `felledOn(onMat)` from its first step set on its ground — the frame after it
 *  rose — to its last, each step read after it ran, its model let down `lowered` after the first:
 *  whether it rose and got up, what it told, its model's height as its get-up set it, what its
 *  steps held (`readStep`) — from where its bodies lay, their targets with them
 *  (`takeFromBodies`), raised by none; whether a frame blends read before it runs —, its blend's
 *  steps, the casts of its steps — the step that let go of its ground with them, which casts
 *  none —, how many steps were set on its ground, and its parts. */
const gettingUp = once(async (onMat: boolean, lowered: number) => {
  const { world, ragdoll, told, clips, model, lay, mat } = await felledOn(onMat)
  const rose = ragdoll.mode === 'animated',
    placed = model.position.y,
    parts = ragdoll.parts.length
  const seen = watchOf(parts),
    under = mat ? underMat(ragdoll, lay, mat.position.toArray()) : null,
    casts = castsOf(world),
    before = casts()
  let last: Read = { bodies: lay, targets: lay, asks: 0 }
  let steps = 0
  while (rose && steps < LONGEST) {
    const blends = madeOf(world).recovery.left > 0
    frameOn(world, clips)
    if (!madeOf(world).grounded) break
    steps++
    last = readStep(world, ragdoll, { under, s: steps, last, blends }, seen)
    if (steps === 1) model.position.y -= lowered
  }
  const up = told.includes('gotUp'),
    blendSteps = Math.round(ragdoll.tuning.getUp.blend / STEP)
  return { rose, up, told, placed, seen, blendSteps, cast: casts() - before, steps, parts }
})

/** `gettingUp(onMat, lowered)`, asserted to have risen by its clip and got up, and to have read
 *  steps set on its ground in its blend and in its clip: no bound on a phase holds of none. */
async function risenUp(onMat: boolean, lowered = 0) {
  const got = await gettingUp(onMat, lowered)
  assert.ok(got.rose, `at rest after its fall, it rose by its clip (${got.told})`)
  assert.ok(got.up, `it got up (${got.told})`)
  const { blend, clip } = got.seen
  assert.ok(
    blend.read > 0 && clip.read > 0,
    `set on its ground, ${blend.read} of its steps read in its blend and ${clip.read} in its clip: a phase never read`,
  )
  return got
}

/** Asserts that over `when`, its bodies stood within `SINK` of where their targets held them raised
 *  by what its ground asks (`far`). */
function assertOnIt({ by, part, at }: Mark, when: string) {
  assert.ok(
    by <= SINK,
    `${when}, its ${part} stood ${mm(by)} mm off where its target held it raised by what its ground asks, ${at.toFixed(2)} s into its get-up`,
  )
}

test('rising by a clip that presses its hands and lays its shins under its own floor, on plain flat ground, its model set on it: from its first step to its clip’s end each body stands where its target holds it, raised by what the floor asks of its parts read on its clip’s floor, never by its capsules’ depth, and no step carries one past its target’s own move', async () => {
  const { placed, seen } = await risenUp(false)
  assertOnFloor(placed)
  assertOnIt(seen.blend.far, 'over its blend')
  assertOnIt(seen.clip.far, 'over its clip')
  const { by, part, at } = seen.leap
  assert.ok(
    by <= SINK,
    `its ${part} moved ${mm(by)} mm past its target's own move and what its ground asked more, in one step ${at.toFixed(2)} s into its get-up`,
  )
})

test('rising by that clip felled across a mat’s edge, its model set on the floor its legs lie on, its hands planted over the mat’s raised top: over its clip each body stands where its target holds it raised by the mat’s height over its model’s floor — its 4 cm and the slop its legs lay sunk in, never how deep its hands are held under that floor —, and over its blend never higher, nor a part held over its clip’s floor deeper in what lies under it than it lay', async () => {
  const { placed, seen } = await risenUp(true)
  // Its legs lie on the floor beside the mat, 4 cm under its top (`MAT`): its lowest part.
  assertOnFloor(placed)
  assertOnIt(seen.clip.far, 'over its clip')
  const { by, part, at } = seen.high
  assert.ok(
    by <= SINK,
    `over its blend, its ${part} stood ${mm(by)} mm over where its target held it raised by the mat's height over its model's floor, ${at.toFixed(2)} s into its get-up`,
  )
  // Held over its clip's floor — its chest lying on the mat as its blend begins, its hands coming
  // down onto it —, a part asks what lies under it: none stands deeper in the floor or the mat
  // than it lay as its get-up began, or `SINK`.
  const { over } = seen
  assert.ok(Number.isFinite(over.by), 'over its blend, no part was read held over its clip’s floor')
  assert.ok(
    over.by <= 0,
    `over its blend, its ${over.part}, held over its clip's floor, stood ${mm(over.by)} mm deeper in it than it lay as its get-up began or ${mm(SINK)} mm, ${over.at.toFixed(2)} s into its get-up`,
  )
})

test('from the pose it lay in into its clip with a mat’s raised top under its hands, no body leaps: no step carries one past three times its even share of the longest path a part takes over the blend, and the slop it lay sunk in', async () => {
  const { seen, blendSteps } = await risenUp(true)
  const path = maxOf(seen.paths)
  const most = (EASED * path) / blendSteps + DEFAULT_PENETRATION_SLOP
  const { by, part, at } = seen.longest
  assert.ok(
    by <= most,
    `its ${part} moved ${mm(by)} mm in one step (${(by / STEP).toFixed(2)} m/s), ${at.toFixed(2)} s into its get-up: more than ${mm(most)} mm, its longest path over the blend ${path.toFixed(3)} m spread over ${blendSteps} steps`,
  )
})

test('its model let down 5 cm under where its get-up set it — a model read low —, its pose is raised by those 5 cm: each body stands where its target holds it raised by what the floor asks, its clip on its own height over the world’s floor', async () => {
  const { seen } = await risenUp(false, LOWERED)
  assertOnIt(seen.blend.far, 'its model let down, over its blend')
  assertOnIt(seen.clip.far, 'its model let down, over its clip')
})

test('set on its ground as it rises with a mat’s raised top under its hands, its casts over its whole get-up come to no more than a sweep a part a step, and as many readings more in all as it has parts — one each, should every part be carried onto the mat’s raised top', async () => {
  const { cast, steps, parts } = await risenUp(true)
  const sweeps = steps * parts
  const readings = parts
  assert.ok(cast > 0, 'it looked at the ground under it')
  // A reading is how high a body lying over a part is, cast to tell something overhead from a top
  // to stand on: the mat's edge lies over a thigh carried across it. A part swept twice a step
  // still fails, at about twice `sweeps`.
  assert.ok(
    cast <= sweeps + readings,
    `${cast} casts over its ${steps} steps set on its ground of ${parts} parts: more than a sweep a part a step (${sweeps}) and a reading for each of its parts in all (${readings})`,
  )
})

test('risen by a clip that goes on from all fours onto its feet, it stands: on its feet for two seconds once up, its pelvis at its standing height over the floor', async () => {
  const { world, ragdoll, told, clips } = await felledOn(false, { stands: true })
  assert.equal(ragdoll.mode, 'animated', `at rest after its fall, it rose by its clip (${told})`)
  for (let f = 0; f < LONGEST && ragdoll.mode === 'animated'; f++) world.run(1, clips)
  assert.ok(told.includes('gotUp'), `it got up (${told})`)
  let off = -1
  for (let f = 0; f < STANDS / STEP; f++) {
    world.run(1, clips)
    if (off < 0 && !ragdoll.is('standing')) off = f
  }
  assert.equal(off, -1, `up, it was off its feet ${(off * STEP).toFixed(2)} s on (${told})`)
  const [pelvis, stand] = [ragdoll.parts[0].position.y, ragdoll.measures.stand]
  assert.ok(
    Math.abs(pelvis - stand) <= STOOD,
    `its pelvis stood ${mm(pelvis)} mm over the floor, ${mm(stand)} mm over its soles at rest`,
  )
})
