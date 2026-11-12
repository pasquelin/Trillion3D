import { Object3D } from '../../../../../sdk-core/src/world/object/object3d.ts'
import { Matrix4 } from '../../../../../sdk-core/src/world/math/matrix4.ts'
import type { SceneLink } from '../../../../../sdk-core/src/world/object/sceneLink.ts'
import { createWorldModels } from './models.ts'
import { createWorldRanks } from '../ranks.ts'
import { loadedModel, meshLinks } from './models.fixture.ts'
import { ModelInstances } from './modelInstances.ts'

/** `count` copies of a model of one mesh in a scene, copy `i` `i` metres along x, each run written
 *  told to its world (`told`); a world's models that draw them, and their rows, none posed yet. */
export function placedCopies(count: number) {
  const { loaded } = loadedModel(meshLinks(1))
  const copies = new ModelInstances(loaded, count)
  for (let at = 0; at < count; at++) copies.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  const scene = new Object3D()
  scene.add(copies)
  scene.updateMatrixWorld(true)
  const told: [number, number][] = []
  copies._link = {
    instances: (_, from, to) => void told.push([from, to]),
  } as Partial<SceneLink> as SceneLink
  const models = createWorldModels(createWorldRanks())
  const { rows } = models.drawsOf(copies).rowed[0]!
  return { copies, models, rows, told }
}
