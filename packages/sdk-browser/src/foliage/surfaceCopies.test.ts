// A model's instances as the queries of a surface meet them (`world.raycastNow`,
// `world.overlapNow`): the real object (`ModelInstances`), whose copies are decoration to the
// physics (`collision` false) yet the surface a foliage brush places and erases by — each copy
// drawn met, the copy named: among the `count`, kept at the world's foliage density, of a scale
// that is not 0 —; found by the index of the copies' boxes (`copyIndex.ts`), which reads the
// matrices of the copies a query meets alone and follows every run written since it was built.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { Ray } from '../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../sdk-core/src/world/math/vector3.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import { ModelInstances } from '../session/world/models/modelInstances.ts'
import { loadedModel, meshLinks } from '../session/world/models/models.fixture.ts'
import { families } from '../session/host/families.ts'
import { createWorldSettings } from '../session/world/settings.ts'
import { registerWorld } from '../session/world/session.ts'
import type { WorldParts } from '../session/world/worldParts.ts'
import { modelSurface } from './modelSurface.ts'
import { raycastNow } from './surfaceQueries.ts'
import { overlapNow } from './surfaceOverlap.ts'
import { boxQuery, rayQuery } from './surfaceInputs.ts'
import { floorAt, served } from './surface.fixture.ts'

await families.modelCopies.load()

/** `count` copies of a model of one floor collider — placed by `instances`, by default 2 and 4 up —
 *  in a scene, copy `k` `20 k` metres along x, their surface read. */
async function copiesOf(t: TestContext, count: number, instances?: ReturnType<typeof floorAt>[]) {
  served(t, { instances })
  const { loaded } = loadedModel(meshLinks(1))
  const copies = new ModelInstances(loaded, count)
  const matrices = new Float32Array(16 * count)
  for (let k = 0; k < count; k++)
    matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 20 * k, 0, 0, 1], 16 * k)
  copies.setMatrices(matrices)
  const scene = new Object3D()
  scene.add(copies)
  scene.updateMatrixWorld(true)
  await modelSurface(copies)
  return { copies, scene }
}

/** A ray straight down from 10 up at `x`, through its door. */
const down = (x: number) => rayQuery(new Ray(new Vector3(x, 10, 0), new Vector3(0, -1, 0)))
/** A box of half a metre a side about `(x, y, 0)`, `wide` times as long along x. */
const boxAt = (x: number, y: number, wide = 1) =>
  boxQuery({ center: { x, y, z: 0 }, halfExtents: { x: 0.25 * wide, y: 0.25, z: 0.25 } })

test('a model’s instances are met at each copy drawn, the copy named, though they collide with nothing', async (t) => {
  const { copies } = await copiesOf(t, 3)
  assert.equal(copies.collision, false, 'decoration to the physics')
  copies.count = 2
  const at = (x: number) => raycastNow([copies], down(x))
  const hit = at(20.5)!
  assert.deepEqual([hit.object, hit.instanceId, hit.distance], [copies, 1, 6], 'copy 1, 20 along x')
  assert.equal(at(40.5), null, 'copy 2, past the count')
  copies.count = 3
  assert.equal(at(40.5)?.instanceId, 2)
  assert.equal(overlapNow([copies], boxAt(40.5, 4))?.instanceId, 2)
  copies.visible = false
  assert.equal(at(20.5), null, 'hidden, none of them')
})

test('a copy the foliage density leaves out is not met, as it is not drawn', async (t) => {
  const { copies, scene } = await copiesOf(t, 3)
  const settings = createWorldSettings()
  const parts = { switches: { settings } } as unknown as WorldParts
  const access = { session: () => null, last: () => null, awaitPages: async () => {}, parts }
  registerWorld({ scene }, access, { particles: [] })
  copies.enableDensityScaling = true
  settings.set('foliageDensityScale', 0, 'quality')
  assert.equal(raycastNow([copies], down(20.5)), null, 'none kept at a density of 0')
  settings.set('foliageDensityScale', 1, 'quality')
  assert.equal(raycastNow([copies], down(20.5))?.instanceId, 1)
})

test('a copy of a scale of 0 has no surface: a box or a ray at its place meets none of it', async (t) => {
  // The floor through the model's origin, the point a copy scaled to nothing brings every point to.
  const { copies } = await copiesOf(t, 3, [floorAt(3, 0, 1)])
  copies.setMatrices([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 20, 0, 0, 1], 1)
  assert.equal(overlapNow([copies], boxAt(20, 0)), null, 'copy 1, scaled to nothing')
  assert.equal(raycastNow([copies], down(20)), null)
  assert.equal(overlapNow([copies], boxAt(40.5, 0))?.instanceId, 2, 'copy 2 beside it')
})

test('a query reads the matrices of the copies whose boxes it meets alone, however many they are', async (t) => {
  const { copies } = await copiesOf(t, 1000)
  // Each copy whose matrix a query reads, by the numbers it reads.
  const attribute = copies.instanceMatrix as unknown as { _numbers: Float32Array }
  const read = new Set<number>()
  attribute._numbers = new Proxy(attribute._numbers, {
    get(target, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) read.add(Math.floor(Number(key) / 16))
      const value = Reflect.get(target, key)
      return typeof value === 'function' ? value.bind(target) : value
    },
  })
  assert.equal(raycastNow([copies], down(10_000.5))?.instanceId, 500, 'its index built')
  read.clear()
  assert.equal(raycastNow([copies], down(10_000.5))?.instanceId, 500)
  assert.deepEqual([...read], [500], 'copy 500 alone')
  read.clear()
  // A box over copies 499 to 501: the walk stops at the first it meets.
  assert.notEqual(overlapNow([copies], boxAt(10_000.5, 4, 120)), null)
  assert.equal(read.size, 1, 'no copy more looked at once one met it')
})

test('a copy written since the index was built is met where it stands now, and every copy written at once too', async (t) => {
  const { copies } = await copiesOf(t, 100)
  const at = (x: number) => raycastNow([copies], down(x))?.instanceId
  assert.equal(at(0.5), 0, 'the index built')
  copies.setMatrixAt(0, new Matrix4().makeTranslation(5000, 0, 0))
  assert.deepEqual([at(0.5), at(5000.5)], [undefined, 0], 'moved: met where it stands now')
  const moved = new Float32Array(16 * 100)
  for (let k = 0; k < 100; k++)
    moved.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 20 * k + 10, 0, 0, 1], 16 * k)
  copies.setMatrices(moved)
  assert.deepEqual([at(20.5), at(30.5)], [undefined, 1], 'every copy 10 along x')
})
