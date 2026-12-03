// What an arm alone, laid along the ground as a hand lies, sent set on its ground
// (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`) and its targets written raw, is never set on, at the
// module's own level: the top of a wall it is carried into — a side rising more than the part's
// own height over where its sweep starts, which rising does not take it out of. Carried into it, it
// goes into it as into any body a kinematic part meets. On the committed module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { carriedInto } from './ragdollGetUpGroundArm.fixture.ts'
import { mm, SINK } from './ragdollGetUpGround.fixture.ts'

/** A wall the arm is carried into, m: 40 cm square, half a metre tall — its top far over where the
 *  forearm's sweep onto a side's top starts, the forearm's lowest point 18.5 cm up there: a
 *  centimetre over its top (9.5 cm), and its own height (8 cm) higher. */
const WALL = [0.4, 0.5, 0.4] as const

test('carried along the ground into the side of a wall rising more than its forearm’s own height over where its sweep starts, the arm is never set on the wall’s top: never raised', async () => {
  const { written, most } = await carriedInto(WALL)
  assert.ok(written, 'its bodies are written, set on its ground')
  assert.ok(
    most < SINK,
    `carried into a wall ${mm(WALL[1])} mm tall, it rose ${mm(most)} mm toward its top`,
  )
})
