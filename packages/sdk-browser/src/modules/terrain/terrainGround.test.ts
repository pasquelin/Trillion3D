// A terrain's ground at a point of the world: the height its meshes draw there (`heightAt`), the
// terrain moved, turned and scaled, and the wait for its collision there (`solidAt`).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { bareTerrain } from './terrainFrame.fixture.ts'
import { hills } from './terrain.fixture.ts'
import { localHeight } from './ground.ts'
import { stateOf } from './terrain.ts'

/** Samples a side of a terrain of 2 × 2 components of 16 quads. */
const SIDE = 33

/** A terrain of 2 × 2 components of 16 quads of 0.5 m over `hills`, of `options` beside. */
const hilly = (options: { loadingRange?: number; collision?: boolean } = {}) =>
  bareTerrain({
    components: [2, 2],
    grain: 16,
    quad: 0.5,
    heights: Float32Array.from({ length: SIDE * SIDE }, (_, k) =>
      hills(k % SIDE, Math.floor(k / SIDE)),
    ),
    ...options,
  })

/** The height of sample `(i, j)` of the hilly terrain. */
const h = (i: number, j: number) => Math.fround(hills(i, j))

/** Whether `promise` settled at the next turn, and how. */
async function settled(promise: Promise<void>) {
  let state = 'pending'
  promise.then(
    () => (state = 'resolved'),
    () => (state = 'rejected'),
  )
  await new Promise((resolve) => setTimeout(resolve, 0))
  return state
}

test('heightAt is the surface its meshes draw: each quad two triangles cut from its first sample to its last', () => {
  const { terrain } = hilly()
  // Quad (3, 5), at 0.5 m a quad: below its diagonal (u 0.75 over v 0.25), then above it.
  const below = h(3, 5) + 0.75 * (h(4, 5) - h(3, 5)) + 0.25 * (h(4, 6) - h(4, 5))
  const above = h(3, 5) + 0.75 * (h(3, 6) - h(3, 5)) + 0.25 * (h(4, 6) - h(3, 6))
  assert.ok(Math.abs(terrain.heightAt(1.875, 2.625)! - below) < 1e-9)
  assert.ok(Math.abs(terrain.heightAt(1.625, 2.875)! - above) < 1e-9)
  assert.equal(terrain.heightAt(2, 3), h(4, 6), 'on a sample, its height')
  assert.equal(terrain.heightAt(16, 16), h(32, 32), 'on the far corner, its height')
})

test('heightAt is undefined off the terrain, over a hole and over an absent component', () => {
  const { terrain } = hilly()
  assert.equal(terrain.heightAt(-0.1, 4), undefined)
  assert.equal(terrain.heightAt(4, 16.1), undefined)
  terrain.writeHoles({ x: 2, z: 2, width: 1, depth: 1 }, [1])
  assert.equal(terrain.heightAt(1.25, 1.25), undefined, 'over the hole')
  assert.notEqual(terrain.heightAt(1.75, 1.25), undefined, 'beside it')
  terrain.setComponent(1, 0, false)
  assert.equal(terrain.heightAt(12, 2), undefined, 'over the absent component')
  terrain.writeHeights({ x: 0, z: 0, width: 1, depth: 1 }, [7])
  assert.equal(terrain.heightAt(0, 0), 7, 'a write read at once, nothing loaded')
})

test('heightAt follows the terrain moved, turned about y and scaled', () => {
  const { terrain, state } = hilly()
  terrain.position.set(10, 2, -5)
  terrain.rotateY(0.6)
  terrain.scale.set(2, 3, 2)
  const local = new Vector3(5.3, 0, 7.1)
  local.y = localHeight(state.data, local.x, local.z)
  const world = terrain.localToWorld(local.clone())
  assert.ok(Math.abs(terrain.heightAt(world.x, world.z)! - world.y) < 1e-9)
})

test('heightAt on a terrain turned about x meets the surface on the world vertical', () => {
  const { terrain, state } = hilly()
  terrain.position.set(-3, 1, 4)
  terrain.rotateX(0.3)
  terrain.rotateZ(-0.2)
  const y = terrain.heightAt(2, 9)!
  assert.ok(Number.isFinite(y))
  const local = terrain.worldToLocal(new Vector3(2, y, 9))
  assert.ok(Math.abs(local.y - localHeight(state.data, local.x, local.z)) < 1e-6)
})

test('solidAt resolves once the collision of the component under the point is in the scene', async () => {
  const { terrain, frame, state } = hilly({ loadingRange: 2 })
  frame([1, 5, 1])
  // Component (0, 0) held and solid: at once. Component (1, 1), out of reach: waited for.
  assert.equal(await settled(terrain.solidAt(1, 1)), 'resolved')
  const far = terrain.solidAt(12, 12)
  assert.equal(await settled(far), 'pending')
  assert.equal(stateOf(terrain).solid?.size, 1)
  frame([12, 5, 12])
  assert.equal(await settled(far), 'resolved')
  const held = state.held[3]!
  assert.equal(held.collider!.parent, terrain, 'its collision in the scene')
  assert.equal(state.solid, null, 'nothing left waiting')
})

test('solidAt is refused off the terrain, without collision, and on dispose before it is solid', async () => {
  const { terrain } = hilly({ loadingRange: 2 })
  await assert.rejects(terrain.solidAt(-1, 4), { code: 'INVALID_TERRAIN' })
  const waiting = terrain.solidAt(12, 12)
  terrain.dispose()
  await assert.rejects(waiting, { code: 'INVALID_TERRAIN' })
  const { terrain: bare } = hilly({ collision: false })
  await assert.rejects(bare.solidAt(4, 4), { code: 'INVALID_TERRAIN' })
})

test('solidAt after dispose or destroy is refused at once, as a wait it cut short is', async () => {
  for (const leave of ['dispose', 'destroy'] as const) {
    const { terrain } = hilly({ loadingRange: 2 })
    const waiting = terrain.solidAt(12, 12)
    terrain[leave]()
    const refused = { code: 'INVALID_TERRAIN', message: /disposed before its collision was loaded/ }
    await assert.rejects(waiting, refused)
    await assert.rejects(terrain.solidAt(12, 12), refused, `asked after ${leave}`)
    await assert.rejects(terrain.solidAt(1, 1), refused, `asked after ${leave}, nothing held`)
    assert.equal(stateOf(terrain).solid, null, 'nothing left waiting')
  }
})

test('heightAt on a steep terrain turned about x is a point of its surface wherever it is a number', () => {
  // Ridges 2 m high every other row of samples, 0.5 m apart, turned 0.3 rad about x: the vertical
  // crosses slopes where secant steps alone wander without meeting the ground.
  const { terrain, state } = bareTerrain({
    components: [2, 2],
    grain: 16,
    quad: 0.5,
    heights: Float32Array.from({ length: SIDE * SIDE }, (_, k) => (Math.floor(k / SIDE) % 2) * 2),
  })
  terrain.rotateX(0.3)
  let met = 0
  for (let x = 0.3; x < 16; x += 1.7)
    for (let z = -10; z < 20; z += 0.37) {
      const y = terrain.heightAt(x, z)
      if (y === undefined) continue
      met++
      const local = terrain.worldToLocal(new Vector3(x, y, z))
      const off = Math.abs(local.y - localHeight(state.data, local.x, local.z))
      assert.ok(off < 1e-6, `(${x}, ${z}): ${off} m off its surface`)
    }
  assert.ok(met > 400, `${met} points met`)
})
