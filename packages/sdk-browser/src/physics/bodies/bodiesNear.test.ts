// The moving bodies about a point along the ground (`bodiesNear`), on a world of slots made here:
// a page's dynamic and kinematic meshes, a compiled model's body moving its node and the possessed
// character — `kind = 'character'` and an avatar possessed alike drive the one physics character
// (`createPhysicsCharacter`) —, each where it is drawn, at its velocity; static and soft bodies,
// the far ones and those past the room given, left out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HUMAN_BODY } from '../../../../sdk-core/src/collision/characterSettings.ts'
import type { PhysicsOption } from '../../../../sdk-core/src/physics/options.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createCharacterPort, createPhysicsCharacter } from '../character/physicsCharacter.ts'
import type { CookedMadeBody } from '../cooked/cookedBodies.ts'
import type { Model } from '../tiles/tilePlace.ts'
import type { Bodied } from './bodied.ts'
import { bodiesNear, nearWalk, type NearSources } from './bodiesNear.ts'
import { createBodySlots, type SlotOwner } from './bodySlots.ts'
import { NEAR_BODY_FLOATS } from './nearBody.ts'

const SIZE = 16

/** A world of slots: `page` takes a mesh of `physics` at `at` reaching `reach`, moving at `v`. */
function world() {
  const slots = createBodySlots(SIZE),
    velocity = new Float32Array(SIZE * 6)
  const page = (physics: PhysicsOption, at: number[], reach: number, v: number[]) => {
    const mesh = new Mesh(box(1, 1, 1), new Material('meshStandard'))
    mesh.physics = physics
    mesh.position.set(at[0], at[1], at[2])
    const owner: SlotOwner = { mesh: mesh as Bodied, physics: mesh.physics!, reach }
    const index = slots.take(owner) & 0xff
    velocity.set(v, index * 6)
    return index
  }
  const sources: NearSources = { slots, velocity, character: null }
  return { slots, velocity, page, sources }
}

const rows = (out: Float32Array, n: number) =>
  Array.from({ length: n }, (_, k) =>
    Array.from(out.subarray(k * NEAR_BODY_FLOATS, (k + 1) * NEAR_BODY_FLOATS)),
  )

test('the dynamic and kinematic bodies within reach, at their velocity; static, soft and far ones not', () => {
  const w = world()
  w.page('dynamic', [1, 0.5, 2], 0.5, [3, -1, 4, 0, 0, 0])
  w.page('kinematic', [-2, 0, 0], 1, [0, 0, -2, 0, 0, 0])
  w.page('static', [0, 0, 0], 2, [0, 0, 0, 0, 0, 0])
  w.page({ type: 'volume' }, [0, 0, 1], 1, [1, 0, 0, 0, 0, 0])
  w.page('dynamic', [30, 0, 0], 0.5, [0, 0, 0, 0, 0, 0])
  // At 10.5 m, reaching 1 m: within 10 m of the point by its reach.
  w.page('dynamic', [10.5, 0, 0], 1, [0, 0, 0, 0, 0, 0])
  const out = new Float32Array(8 * NEAR_BODY_FLOATS)
  const n = bodiesNear(w.sources, nearWalk(), 0, 0, 10, out)
  assert.deepEqual(rows(out, n), [
    [1, 0.5, 2, 0.5, 3, 4],
    [-2, 0, 0, 1, 0, -2],
    [10.5, 0, 0, 1, 0, 0],
  ])
})

test("a compiled model's body is read where its node stands, its velocity by its slot", () => {
  const w = world(),
    node = new Group()
  node.position.set(4, 1, -3)
  const index =
    w.slots.take({
      model: {} as Model,
      body: { moves: { node, reach: 0.8, scale: [1, 1, 1] } } as unknown as CookedMadeBody,
    }) & 0xff
  w.velocity.set([0.5, 0, -0.25], index * 6)
  const out = new Float32Array(4 * NEAR_BODY_FLOATS)
  assert.equal(bodiesNear(w.sources, nearWalk(), 0, 0, 10, out), 1)
  assert.deepEqual(rows(out, 1)[0], [4, 1, -3, 0.8, 0.5, -0.25].map(Math.fround))
})

test('the possessed character first, its capsule’s lower sphere where it is drawn; none once let go', () => {
  const w = world()
  w.page('dynamic', [1, 0, 0], 0.5, [0, 0, 0, 0, 0, 0])
  // The session's port, as `world.controls` makes its body on it: `kind = 'character'`, or an
  // avatar possessed (`world.controls.possess`), whose controller drives the same body.
  const port = createCharacterPort(
    () => {},
    () => 1,
    () => -9.8,
    () => {},
    SIZE,
  )
  const settings = { ...HUMAN_BODY, capsuleRadius: 0.4 }
  const body = createPhysicsCharacter(port, settings)
  body.place(2, 3, -1)
  body.velocity.set([1.5, 0, -0.5])
  w.sources.character = port.body
  const out = new Float32Array(4 * NEAR_BODY_FLOATS)
  const walk = nearWalk()
  assert.equal(bodiesNear(w.sources, walk, 0, 0, 10, out), 2)
  assert.deepEqual(rows(out, 1)[0], [2, 3.4, -1, 0.4, 1.5, -0.5].map(Math.fround))
  // Its capsule widened live: the controller's settings are read at each frame.
  settings.capsuleRadius = 0.5
  bodiesNear(w.sources, walk, 0, 0, 10, out)
  assert.equal(out[3], 0.5)
  body.dispose!()
  assert.equal(port.body, null, 'a body let go — the controls changed kind — pushes no more')
})

test('as many as the room given: the rest left out', () => {
  const w = world()
  for (let k = 0; k < 6; k++) w.page('dynamic', [k, 0, 0], 0.5, [0, 0, 0, 0, 0, 0])
  const out = new Float32Array(4 * NEAR_BODY_FLOATS)
  assert.equal(bodiesNear(w.sources, nearWalk(), 0, 0, 20, out), 4)
  assert.deepEqual(
    rows(out, 4).map((r) => r[0]),
    [0, 1, 2, 3],
  )
})
