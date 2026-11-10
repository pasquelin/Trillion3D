// Forces a page holds on bodies of a world at rest, as Unreal's `AddForce` wakes a body (Chaos's
// `FChaosStateOps::AddForce`): one held each frame wakes the body it pushes and steps the world,
// however late the worker answers; a zero one, through the centre of mass, wakes nothing, through a
// point it does. Run whole, page and worker, on the committed module (`liveWorld.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { ground, liveWorld } from './liveWorld.fixture.ts'

const GRAVITY = 9.81

/** A crate of 20 kg standing on the ground at `x`, 10 m ahead of the eye. */
function crate(x: number) {
  const mesh = new Mesh(box(0.6, 0.6, 0.6), new Material('meshStandard'))
  mesh.position.set(x, 0.3, -10)
  mesh.physics = { type: 'dynamic', mass: 20 }
  return mesh
}

test('a world at rest: a zero force wakes nothing, a force held each frame lifts what it pushes', async () => {
  const world = await liveWorld()
  try {
    const [still, lifted, slid] = [crate(-2), crate(2), crate(5)]
    world.scene.add(ground(), still, lifted, slid)
    world.frames(240)
    assert.ok(
      [still, lifted, slid].every((c) => c.physics!.asleep),
      'all at rest',
    )
    const zero = { x: 0, y: 0, z: 0 }
    const held = { x: 0, y: 1.5 * 20 * GRAVITY, z: 0 }
    let asked = 0
    for (let f = 0; f < 120; f++) {
      if (world.frame(undefined, () => still.physics!.applyForce(zero))) asked++
      assert.ok(still.physics!.asleep, `frame ${f}: the zero force woke the crate`)
    }
    assert.equal(asked, 0, 'the world rests: no frame asks for the next')
    // A frame late, at 144 Hz, a second: half the gravity's worth upward lifts one some 2.5 m; the
    // other slides, pushed along x one frame and along z the next, each force on one axis alone.
    world.late = true
    let frame = 0
    world.frames(
      144,
      () => {
        lifted.physics!.applyForce(held)
        slid.physics!.applyForce(frame++ % 2 ? { x: 0, y: 0, z: -600 } : { x: 600, y: 0, z: 0 })
        still.physics!.applyForce(zero)
      },
      1 / 144,
    )
    assert.ok(lifted.position.y > 2, `lifted to ${lifted.position.y.toFixed(2)} m`)
    const [x, , z] = slid.position.toArray()
    assert.ok(x > 6 && z < -11, `slid to x ${x.toFixed(2)}, z ${z.toFixed(2)}`)
    assert.ok(still.physics!.asleep, 'the zero force woke nothing as the world stepped')
    // Through a point, it wakes the body, as Unreal's AddForceAtPosition does.
    world.late = false
    world.frames(2, () => still.physics!.applyForce(zero, still.position))
    assert.equal(still.physics!.asleep, false)
  } finally {
    world.restore()
  }
})
