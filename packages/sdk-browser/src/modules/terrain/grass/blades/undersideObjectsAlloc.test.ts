// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as geometry from '../../../../../../sdk-core/src/world/geometry/basic.ts'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../../../../sdk-core/src/world/object/mesh.ts'
import type { LoadedModel } from '../../../../session/world/models/loadedModel.ts'
import { createUndersideObjects } from './undersideObjects.ts'
import { Object3D } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { RevisedSet } from '../../../../../../sdk-core/src/runtime/revisedSet.ts'
import type { SceneLink } from '../../../../../../sdk-core/src/world/object/sceneLink.ts'

/** A model of one unit triangle standing at x `x`, its surface landed at once. */
function model(x: number) {
  const node = {
    _alive: true,
    visible: true,
    parent: null,
    _worldVersion: 1,
    _dressVersion: 0,
    materials: [],
    matrixWorld: { elements: Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]) },
    record: { scene: { source: new Mesh(undefined, material.meshStandard({})) } },
    surface: async () => ({
      positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 0, 1]),
      indices: Uint32Array.from([0, 1, 2]),
    }),
  }
  return node as unknown as LoadedModel
}

/** Asserts a hundred images change none of `objects`' shapes over `models` and `meshes`, `step`
 *  run before each, and that the images after allocate nothing. */
function assertStillFree(
  objects: ReturnType<typeof createUndersideObjects>,
  models: Iterable<LoadedModel>,
  meshes: Iterable<Mesh>,
  step: (i: number) => void = () => {},
) {
  let changed = 0
  const frame = (i: number) => {
    step(i)
    if (objects.update(models, meshes)) changed++
  }
  for (let i = 0; i < 100; i++) frame(i)
  assert.equal(changed, 0)
  const bytes = grown(frame, [frame, objects.update])
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
}

// A world's models and a page's meshes, none changing: what an image of a still world costs.
test('an image where no object changed allocates nothing', async () => {
  const models = new Set([model(0), model(2), model(4)])
  const meshes = new Set(
    [0, 3, 6].map((x) => {
      const mesh = new Mesh(geometry.box(1, 0.2, 1), material.meshStandard({}))
      mesh.position.set(x, 0, 5)
      mesh.updateMatrixWorld()
      return mesh
    }),
  )
  const objects = createUndersideObjects()
  objects.update(models, meshes)
  await new Promise((done) => setTimeout(done, 0))
  objects.update(models, meshes)
  assert.equal(objects.auto.shapes.length, 6)
  assertStillFree(objects, models, meshes)
})

// A world's meshes in its list that counts its changes, an eye moving among them: what an image of a
// still world costs where the journals are followed.
test('an image of a still world followed by the journals allocates nothing, its eye moving', () => {
  const link: SceneLink = { pose() {}, posed() {}, structure() {}, content() {} }
  const root = new Object3D()
  root._link = link
  const meshes = new RevisedSet<Mesh>(),
    models = new RevisedSet<LoadedModel>()
  for (const x of [0, 3, 6]) {
    const mesh = new Mesh(geometry.box(1, 0.2, 1), material.meshStandard({}))
    mesh.position.set(x, 0, 5)
    root.add(mesh)
    meshes.add(mesh)
  }
  const eye = new Object3D()
  root.add(eye)
  root.updateMatrixWorld()
  const objects = createUndersideObjects()
  objects.update(models, meshes)
  assert.equal(objects.auto.shapes.length, 3)
  assertStillFree(objects, models, meshes, (i) => {
    eye.position.x = i
    root.updateMatrixWorld()
  })
})
