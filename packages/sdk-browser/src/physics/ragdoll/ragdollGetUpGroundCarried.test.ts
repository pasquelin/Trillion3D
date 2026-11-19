// What an arm alone, laid along the ground as a hand lies, sent set on its ground
// (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`) and its targets written raw, is carried along the
// ground over, at the module's own level: a light box and a heavy one it is carried over; a kerb
// it is carried into, a mat laid on that kerb, or two laid one on the other, which are its ground
// — set on each, the part that bears it touching it —; a thin rug it comes down through in a step,
// which it is set on. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { centreOf } from './ragdollBehaviour.fixture.ts'
import {
  boxAt,
  carriedInto,
  HAND,
  KERB,
  laidArm,
  raisePose,
  setOnGround,
  watchArm,
} from './ragdollGetUpGroundArm.fixture.ts'
import { assertSetOn, mm, SINK, surfaceOf } from './ragdollGetUpGround.fixture.ts'

/** A box the arm is carried over, m: 10 cm square, 5 cm high — under its forearm's top, over its
 *  lowest point: what it comes down on. */
const BOX = [0.1, 0.05, 0.1] as const

test('carried over a box lighter than the body, a hand pushes it aside: the body is not raised onto it; over one heavier than the body, it is', async () => {
  const light = await carriedInto(BOX, { weight: 1 / 4 })
  assert.ok(light.written, 'its bodies are written, set on its ground')
  assert.ok(
    light.most < SINK,
    `over a box a quarter of its weight, the arm rose ${mm(light.most)} mm onto it`,
  )
  const heavy = (await carriedInto(BOX, { weight: 3 })).most
  assert.ok(
    heavy > BOX[1] / 2,
    `over a box three times its weight, it rose onto it (${mm(heavy)} mm)`,
  )
})

/** The kerb the arm is carried into, m: 40 cm square, `KERB` tall. */
const KERB_BOX = [0.4, KERB, 0.4] as const

test('carried along the ground into the side of a kerb taller than its hand lies, the arm is set on the kerb at its first touch: no part of it goes into the kerb’s side, the part that bears it on the kerb’s top', async () => {
  const { most, deepest, bears } = await carriedInto(KERB_BOX)
  assert.ok(most > KERB / 2, `it rose onto the kerb (${mm(most)} mm)`)
  assert.ok(deepest < SINK, `a part of it went ${mm(deepest)} mm into the kerb`)
  assertSetOn(bears, 'kerb')
})

/** A mat laid on the kerb as a body of its own, m thick — a tread on a stair's riser, a plank on a
 *  step —: its top within the forearm's height over where its sweep starts, the kerb's own top a
 *  mat's thickness under it. */
const KERB_MAT = 0.02

test('carried along the ground into the side of a kerb a mat lies on — a body of its own —, the arm is set on the mat: no part of it goes into the kerb nor into the mat, the part that bears it on the mat', async () => {
  const { most, deepest, into, bears } = await carriedInto(KERB_BOX, { topped: KERB_MAT })
  assert.ok(most > KERB / 2, `it rose onto the kerb (${mm(most)} mm)`)
  assert.ok(deepest < SINK, `a part of it went ${mm(deepest)} mm into the ${into}`)
  assertSetOn(bears, 'mat on the kerb')
})

test('carried along the ground into the side of a kerb two mats lie on, one on the other — each a body of its own —, the arm is set on the upper mat: no part of it goes into the kerb nor into either mat, the part that bears it on the upper mat', async () => {
  const { most, deepest, into, bears } = await carriedInto(KERB_BOX, {
    topped: KERB_MAT,
    mats: 2,
  })
  assert.ok(most > KERB + KERB_MAT, `it rose onto the upper mat (${mm(most)} mm)`)
  assert.ok(deepest < SINK, `a part of it went ${mm(deepest)} mm into the ${into}`)
  assertSetOn(bears, 'upper mat')
})

/** A thin rug of triangles laid on the ground under the arm, m thick: 4 mm, under its upper arm's
 *  lowest point, laid `LAID` over the ground. */
const RUG = 0.004
/** How far its targets are let down in one step, m: 3.4 cm — the rug's thickness and the slop a
 *  body at rest sinks into what it lies on, and a centimetre past —, 2 m/s at the physics' 60 steps
 *  a second, as fast as a get-up's hands come down: its upper arm is asked under the rug's
 *  underside by more than the slop. */
const DROP = 0.034

test('laid on a thin rug of triangles, its targets let down in one step past the rug’s thickness and the slop a body at rest sinks: the arm is set on the rug, no part of it in it', async () => {
  const { world, ragdoll, arm, pose } = await laidArm()
  const [root, hand] = [centreOf(ragdoll, 0), centreOf(ragdoll, HAND)]
  const middle = [(root.x + hand.x) / 2, RUG / 2, (root.z + hand.z) / 2]
  const rug = boxAt(world, [1, RUG, 1], middle, 'rug')
  rug.mesh.physics = { type: 'static', shape: { type: 'triangles' } }
  // Of triangles, its edges are sharp.
  const surface = surfaceOf('rug', [1, RUG, 1], middle, 0)
  setOnGround(world, arm)
  const targets = pose.slice()
  // Set on its ground two steps first, then let down in one.
  const { written, deepest, bears } = watchArm(world, ragdoll, targets, [surface], 10, (f) => {
    if (f === 3) raisePose(world, arm, targets, pose, -DROP)
  })
  assert.ok(written, 'its bodies are written, set on its ground')
  assert.ok(
    deepest < SINK,
    `let down ${mm(DROP)} mm in one step, a part of it went ${mm(deepest)} mm into the rug`,
  )
  assertSetOn(bears, 'rug')
})
