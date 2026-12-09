// What an arm alone, laid along a height field as a hand lies — a terrain, the world's only ground
// —, sent set on its ground (`RAGDOLL_GROUNDED`, `ragdollGrounded.cpp`) and its targets let down
// into it in one step, stands on, at the module's own level: the field, which it is set on as on
// any ground; over a hole of it, none of it — a hole's quads bear nothing. On the committed
// module.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HEIGHT_FIELD_HOLE } from '../../../../sdk-core/src/physics/layout.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { fieldOf } from '../heightField.fixture.ts'
import { centreOf } from './ragdollBehaviour.fixture.ts'
import {
  HAND,
  laidArm,
  letDownAtThird,
  setOnGround,
  watchArm,
} from './ragdollGetUpGroundArm.fixture.ts'
import { assertSetOn, mm, SINK, surfaceOf } from './ragdollGetUpGround.fixture.ts'

/** The field's samples along a side, a metre apart: 4 m a side, its middle quads, 2 m a side, about
 *  the arm. */
const SAMPLES = 5
/** How far its targets are let down in one step, m: 3.4 cm — the slop a body at rest sinks into
 *  what it lies on and more than a centimetre past, its upper arm laid 5 mm over the ground. */
const DROP = 0.034

/** The arm of `laidArm` on a flat height field at the ground's height — the world's own ground
 *  taken away —, the field's middle under the arm's, its middle quads holes where `holed`; set on
 *  its ground, its targets let down `DROP` at its third step, ten steps watched (`watchArm`)
 *  against the field read as ground: a slab under its face, its edges sharp. */
async function onTerrain(holed: boolean) {
  const { world, ragdoll, arm, pose } = await laidArm()
  const [root, hand] = [centreOf(ragdoll, 0), centreOf(ragdoll, HAND)]
  const middle = [(root.x + hand.x) / 2, (root.z + hand.z) / 2]
  const side = SAMPLES - 1
  const inside = (i: number) => i > 0 && i < side - 1
  const field = fieldOf(
    SAMPLES,
    () => 0,
    (i, j) => (holed && inside(i) && inside(j) ? HEIGHT_FIELD_HOLE : 0),
  )
  const terrain = new Mesh(undefined, new Material('meshStandard'))
  terrain.position.set(middle[0] - side / 2, 0, middle[1] - side / 2)
  terrain.physics = { type: 'static', shape: field }
  world.scene.add(terrain)
  world.ground.removeFromParent()
  const surface = surfaceOf('terrain', [side, 1, side], [middle[0], -0.5, middle[1]], 0)
  setOnGround(world, arm)
  const targets = pose.slice()
  return watchArm(
    world,
    ragdoll,
    targets,
    [surface],
    10,
    letDownAtThird(world, arm, targets, pose, DROP),
  )
}

test('on a height field, its targets let down into it in one step: the arm is set on the field, no part of it in it', async () => {
  const { written, deepest, part, bears } = await onTerrain(false)
  assert.ok(written, 'its bodies are written, set on its ground')
  assert.ok(
    deepest < SINK,
    `let down ${mm(DROP)} mm in one step, its ${part} went ${mm(deepest)} mm into the field`,
  )
  assertSetOn(bears, 'field')
})

test('over a hole of a height field, nothing under it, its targets let down through it in one step: the arm is never set on the field’s height there — never raised', async () => {
  const { written, most } = await onTerrain(true)
  assert.ok(written, 'its bodies are written, set on its ground')
  assert.ok(most < SINK, `let down ${mm(DROP)} mm over the hole, it rose ${mm(most)} mm`)
})
