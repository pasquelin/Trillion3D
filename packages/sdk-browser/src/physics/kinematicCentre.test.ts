// A kinematic body's velocity is its centre of mass's, as the simulation moves it
// (`Body::MoveKinematic`: the place plus the turned centre at each end) and as a dynamic body's
// reads: a door turning about the hinge its origin stands on moves, never 0 m/s — the centre the
// module built its shape about, a hull's centroid and a cooked hull's, told once it is added
// (`centred` of `joltModule.ts`), not the middle of a box nor the origin. And a slot taken
// again by a new body never reads a velocity between the body that left it and the new one, even
// after as many takes as wrap its 7-bit generation round (`GENERATIONS`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { PHYSICS_STEP } from '../../../sdk-core/src/physics/options.ts'
import type { PhysicsShape } from '../../../sdk-core/src/physics/options.ts'
import { box } from '../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../sdk-core/src/world/object/mesh.ts'
import { hasBody } from './bodies/bodied.ts'
import { pushRig } from './bodyPushes.fixture.ts'
import { startModule } from './module.fixture.ts'
import { cooked, declared, fixture, hull, streamedModel } from './tiles/tiles.fixture.ts'

/** How fast the door turns about y, rad/s, and the frames it turns. */
const RATE = 1.2
const FRAMES = 30

/** The speed of `door`'s centre of mass, turning about its origin at `RATE` in a rig, and its
 *  vertical and angular velocities' strays from a turn about y. */
async function turning(door: Mesh) {
  const rig = await pushRig()
  door.physics = { ...door.physics, type: 'kinematic' }
  rig.scene.add(door)
  rig.frame(PHYSICS_STEP)
  let angle = 0
  for (let f = 0; f < FRAMES; f++)
    rig.frame(PHYSICS_STEP, () => {
      angle += RATE * PHYSICS_STEP
      door.rotation.set(0, angle, 0)
    })
  const v = door.physics!.velocity,
    w = door.physics!.angularVelocity
  return { speed: Math.hypot(v.x, v.z), off: Math.abs(v.y), spin: w.y }
}

test("a kinematic door turning about its hinge reads its centre of mass's speed, a hull's and a compound's", async () => {
  // Its leaf 1 m wide, its origin on the edge: a hull, its centre 0.5 m out.
  const leaf = new Mesh(box(1, 2, 0.1).translate(0.5, 0, 0), new Material('meshStandard'))
  // Two parts 3 m out, one twice as heavy as the other: its centre 3 m out, 1/3 m along z.
  const parts: PhysicsShape = {
    type: 'compound',
    parts: [
      { type: 'box', halfExtents: [0.5, 0.5, 0.5], position: [3, 0, 0] },
      { type: 'box', halfExtents: [0.5, 0.5, 1], position: [3, 0, 0.5] },
    ],
  }
  const compound = new Mesh(box(1, 1, 1), new Material('meshStandard'))
  compound.physics = { type: 'kinematic', shape: parts }
  // A wedge 3 m long, 1 m high at its foot, the corner of its right angle on the origin: its
  // centroid a third of the way along, 1 m out — the middle of its box, 1.5 m.
  const shape = box(3, 1, 1)
  const at = shape.attributes.position.array
  for (let i = 0; i < at.length; i += 3) if (at[i] > 0 && at[i + 1] > 0) at[i + 1] = -0.5
  const wedge = new Mesh(shape.translate(1.5, 0.5, 0), new Material('meshStandard'))
  for (const [door, arm, said] of [
    [leaf, 0.5, 'hull'],
    [compound, Math.hypot(3, 1 / 3), 'compound'],
    [wedge, 1, 'wedge'],
  ] as const) {
    const { speed, off, spin } = await turning(door)
    assert.ok(Math.abs(speed / (RATE * arm) - 1) < 1e-3, `${said}: ${speed} m/s`)
    assert.ok(off < 1e-12, `${said}: ${off} m/s up`)
    // The node's world matrix is float32: its turn rounded so far.
    assert.ok(Math.abs(spin / RATE - 1) < 1e-6, `${said}: ${spin} rad/s`)
  }
})

test("a cooked kinematic door turning about its hinge reads its cooked hull's centroid speed", async () => {
  // A unit cube's hull from its corner on the origin, the hinge: its centroid at (0.5, 0.5, 0.5),
  // which no mass frame names — a kinematic body is cooked unweighed.
  const door = declared(0, [0, 0, 0], { isKinematic: true }, hull())
  const file = { ...cooked([], []), bodies: [door] }
  const streamed = await streamedModel(file, new Uint8Array(await fixture('cube-hull.bin')))
  const { model, tiles, writer, bodies, errors } = streamed
  assert.deepEqual(errors, [])
  const jolt = await startModule()
  /** The page's commands run over a step, the centres the module tells read back. */
  const step = () => {
    jolt.step(writer.take(), PHYSICS_STEP)
    const centred = jolt.centred()
    if (centred) bodies.centred(centred.bodies, centred.centres)
  }
  step()
  let angle = 0
  for (let f = 0; f < FRAMES; f++) {
    bodies.kinematic.frame(PHYSICS_STEP, 0)
    angle += RATE * PHYSICS_STEP
    model.rotation.set(0, angle, 0)
    model.updateMatrixWorld(true)
    tiles.moved(model)
    bodies.kinematic.settle()
    bodies.kinematic.stepped(PHYSICS_STEP)
    step()
  }
  const slot = bodies.slots.meshes.findIndex((_, i) => !!bodies.slots.at(i))
  assert.equal(bodies.count.bodies, 1, 'the door alone')
  const v = bodies.state.velocity.subarray(slot * 6, slot * 6 + 6)
  const speed = Math.hypot(v[0], v[2])
  assert.ok(Math.abs(speed / (RATE * Math.SQRT1_2) - 1) < 1e-3, `${speed} m/s`)
  assert.ok(Math.abs(v[1]) < 1e-12, `${v[1]} m/s up`)
  assert.ok(Math.abs(v[4] / RATE - 1) < 1e-6, `${v[4]} rad/s`)
})

test('a slot taken again after its generation wraps reads no velocity from the body that left it', async () => {
  const rig = await pushRig()
  const slab = new Mesh(box(4, 0.5, 4), new Material('meshStandard'))
  slab.physics = { type: 'kinematic' }
  assert.ok(hasBody(slab), 'a body is asked of it')
  rig.scene.add(slab)
  rig.frame(PHYSICS_STEP)
  for (let f = 0; f < 5; f++) rig.frame(PHYSICS_STEP, () => (slab.position.x += 1.5 * PHYSICS_STEP))
  const slot = slab.physics!._index
  const generation = rig.bodies.generation[slot]
  // Taken out and in again 64 times: two generations a time, 128 of them, round to the same.
  for (let n = 0; n < 64; n++) {
    rig.bodies.removeAt(slab.physics!._index, true)
    rig.frame(PHYSICS_STEP)
    if (n === 63) slab.position.x = 50
    rig.bodies.add(slab)
    rig.frame(PHYSICS_STEP)
  }
  assert.equal(slab.physics!._index, slot)
  assert.equal(rig.bodies.generation[slot], generation, 'the same generation again')
  // Its node set 50 m on while its body was out: the new body's first move, from no pose known
  // of it, is none — not 50 m over a step from where the body that left stood.
  assert.equal(slab.physics!.velocity.x, 0)
  rig.frame(PHYSICS_STEP, () => (slab.position.x += 1.5 * PHYSICS_STEP))
  assert.ok(Math.abs(slab.physics!.velocity.x / 1.5 - 1) < 1e-6, `${slab.physics!.velocity.x} m/s`)
})
