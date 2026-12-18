// The objects of a world that clear its grass followed by the engine's journals (`undersideObjects.ts`):
// an image where nothing moved looks at no object, and every change — a move, a parent hidden, a
// material or a geometry replaced or written, copies written, an object added, removed or destroyed,
// a switch, a mark, waves or a skeleton set, a body, a pose of its own storage, a surface landing —
// makes the very sets a walk of every object at each image makes, image after image.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as geometry from '../../../../../../sdk-core/src/world/geometry/basic.ts'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../../../../sdk-core/src/world/object/mesh.ts'
import { Object3D } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { createUndersideObjects } from './undersideObjects.ts'
import { landed } from './undersideObjects.fixture.ts'
import { world, counted, box, model, image } from './undersideObjectsJournals.fixture.ts'

test('an image where nothing moved looks at no object; one moved is looked at alone', async () => {
  const { root, meshes, models } = world()
  const group = new Object3D()
  root.add(group)
  const all = [0, 1, 2, 3, 4, 5].map((x) => box(group, meshes, x))
  model(group, models, 0)
  const objects = createUndersideObjects(),
    walked = createUndersideObjects()
  const step = (what: string) => image(objects, walked, meshes, models, root, what)
  step('first')
  await landed()
  step('landed')
  for (let k = 0; k < 10; k++) assert.equal(step(`still ${k}`), 0, 'no object looked at')
  all[2].position.x = 9
  assert.equal(step('one moved'), 1)
  assert.equal(step('still again'), 0)
})

test('a camera and an unrelated node moving every image look at no object', () => {
  const { root, meshes, models } = world()
  for (let x = 0; x < 8; x++) box(root, meshes, x)
  const eye = new Object3D()
  root.add(eye)
  const objects = createUndersideObjects(),
    walked = createUndersideObjects()
  image(objects, walked, meshes, models, root, 'first')
  for (let k = 0; k < 5; k++) {
    eye.position.z = k
    eye.visible = k % 2 === 0
    assert.equal(image(objects, walked, meshes, models, root, `eye ${k}`), 0)
  }
})

test("a mesh out of a world, one whose matrix was handed out, and a model's surface on its way are looked at at each image", async () => {
  const { root, meshes, models } = world()
  const outside = counted(new Mesh(geometry.box(1, 0.2, 1), material.meshStandard({})))
  meshes.add(outside)
  const pulled = box(root, meshes, 3)
  void pulled.matrix
  const objects = createUndersideObjects(),
    walked = createUndersideObjects()
  const step = (what: string) => image(objects, walked, meshes, models, root, what)
  step('first')
  assert.equal(step('still'), 2, 'the two looked at again')
  // Out of a world, its geometry is heard by none: read at the next image all the same.
  const position = outside.geometry.attributes.position
  ;(position.array as Float32Array)[0] = -4
  position.needsUpdate = true
  step('a mesh out of a world written')
  // Storage of its own, written unannounced: taken in by the read of its world.
  const own = Float64Array.from(pulled.matrix.elements)
  pulled.matrixAutoUpdate = false
  pulled.matrix.elements = own
  own[12] = 30
  step('a matrix of its own storage written')
  const rock = model(root, models, 0)
  step('a model added')
  assert.ok(step('its surface on its way') >= 3)
  await landed()
  step('its surface landed')
  void rock
})

test('a journal overrun walks every object, and makes the same sets', () => {
  const { root, meshes, models } = world()
  const moved = box(root, meshes, 0)
  box(root, meshes, 2)
  const objects = createUndersideObjects(),
    walked = createUndersideObjects()
  image(objects, walked, meshes, models, root, 'first')
  const spin = new Object3D()
  root.add(spin)
  for (let k = 0; k < 40000; k++) {
    spin.position.x = k
    spin.updateMatrixWorld()
  }
  moved.position.x = 7
  assert.equal(image(objects, walked, meshes, models, root, 'past the ring'), 2, 'walked whole')
})
