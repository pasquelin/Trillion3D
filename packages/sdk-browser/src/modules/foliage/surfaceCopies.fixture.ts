// A model's instances whose surface the queries read, as their tests build them: copies of a model
// of one floor collider along x, and the ray and the box the tests ask, each through its door.
import type { TestContext } from 'node:test'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Ray } from '../../../../sdk-core/src/world/math/volumes.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { ModelInstances } from '../../session/world/models/modelInstances.ts'
import { loadedModel, meshLinks } from '../../session/world/models/models.fixture.ts'
import { modelSurface } from './modelSurface.ts'
import { boxQuery, rayQuery } from './surfaceInputs.ts'
import { floorAt, served } from './surface.fixture.ts'

/** `count` copies of a model of one floor collider — placed by `instances`, by default 2 and 4 up —
 *  in a scene, copy `k` `20 k` metres along x, their surface read. */
export async function copiesOf(
  t: TestContext,
  count: number,
  instances?: ReturnType<typeof floorAt>[],
) {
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
export const down = (x: number) => rayQuery(new Ray(new Vector3(x, 10, 0), new Vector3(0, -1, 0)))

/** A box of half a metre a side about `(x, y, 0)`, `wide` times as long along x. */
export const boxAt = (x: number, y: number, wide = 1) =>
  boxQuery({ center: { x, y, z: 0 }, halfExtents: { x: 0.25 * wide, y: 0.25, z: 0.25 } })
