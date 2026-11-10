// Game code reads where a body is whatever the view, as Unreal writes every awake body's transform
// to its component at each frame (`report.cpp`): a body behind the camera, and one the page hides,
// read the same pose and velocity as their twin in view. Run whole, page and worker, on the
// module built with the rule (`liveWorld.fixture.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { liveWorld } from '../session/liveWorld.fixture.ts'

/** A box at `z`, thrown up at 6 m/s and along x at 1 m/s. */
function thrown(z: number) {
  const mesh = new Mesh(box(0.5, 0.5, 0.5), new Material('meshStandard'))
  mesh.position.set(-2, 0, z)
  mesh.physics = { type: 'dynamic', mass: 4 }
  mesh.physics!.velocity.set(1, 6, 0)
  return mesh
}

test('a body behind the camera, or hidden, moves for game code as its twin in view does', async () => {
  const world = await liveWorld()
  try {
    // The eye at the origin looks down −z: the first ahead, the second behind, the third hidden.
    const [ahead, behind, hidden] = [thrown(-10), thrown(10), thrown(-13)]
    hidden.visible = false
    world.scene.add(ahead, behind, hidden)
    for (let f = 1; f <= 90; f++) {
      world.frame()
      for (const [twin, label] of [
        [behind, 'behind'],
        [hidden, 'hidden'],
      ] as const) {
        const at = `frame ${f}, ${label}`
        assert.equal(twin.position.y, ahead.position.y, `${at}: its height`)
        assert.equal(twin.position.x, ahead.position.x, `${at}: its x`)
        assert.equal(twin.physics!.velocity.y, ahead.physics!.velocity.y, `${at}: its speed`)
      }
    }
    assert.ok(
      ahead.position.y < 0,
      `it fell back past where it was thrown from (${ahead.position.y})`,
    )
  } finally {
    world.restore()
  }
})
