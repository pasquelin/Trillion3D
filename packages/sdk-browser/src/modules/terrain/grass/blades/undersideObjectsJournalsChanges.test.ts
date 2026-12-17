// Each change the engine's journals record (`undersideObjects.ts`) — a move, a parent hidden, a
// material or a geometry replaced or written, copies written, an object added, removed or destroyed,
// a switch, a mark, waves or a skeleton set, a body, a pose of its own storage, a surface landing —
// makes the very sets a walk of every object at each image makes.
import test from 'node:test'
import * as geometry from '../../../../../../sdk-core/src/world/geometry/basic.ts'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { InstancedMesh } from '../../../../../../sdk-core/src/world/object/instancedMesh.ts'
import { Object3D } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { Matrix4 } from '../../../../../../sdk-core/src/world/math/matrix4.ts'
import { assignOffsetSwitches } from '../../../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { markInternal } from '../../../../../../sdk-core/src/world/object/internalNode.ts'
import { noteContentWrite } from '../../../../../../sdk-core/src/scene/core/nodeEdits.ts'
import { Skeleton } from '../../../../../../sdk-core/src/world/animation/engine.ts'
import { WaterSurface } from '../../../../../../sdk-core/src/fluids/waterSurface.ts'
import { markHelper } from '../../../../session/world/helperMark.ts'
import { createUndersideObjects } from './undersideObjects.ts'
import { landed } from './undersideObjects.fixture.ts'
import { world, counted, box, model, image } from './undersideObjectsJournals.fixture.ts'

test('each change makes the sets a walk of every object makes', async () => {
  const { root, meshes, models } = world()
  const group = new Object3D(),
    inner = new Object3D()
  root.add(group)
  group.add(inner)
  const glass = material.meshStandard({ transparent: true, opacity: 0.5 })
  const plain = box(group, meshes, 0),
    worn = box(inner, meshes, 2),
    shaped = box(inner, meshes, 4),
    switched = box(group, meshes, 6)
  const rock = model(inner, models, 1)
  // Meshes alone under it: a model destroyed leaves its world's list at once (`members.ts`, `drop`).
  const doomed = new Object3D()
  group.add(doomed)
  box(doomed, meshes, 8)
  box(doomed, meshes, 9)
  const copies = counted(new InstancedMesh(geometry.box(1, 1, 1), material.meshStandard({}), 4))
  copies.count = 2
  group.add(copies)
  meshes.add(copies)
  const objects = createUndersideObjects(),
    walked = createUndersideObjects()
  const step = (what: string) => image(objects, walked, meshes, models, root, what)
  step('first')
  await landed()
  step('the model landed')
  const at = new Matrix4()
  const changes: [string, () => void][] = [
    ['a mesh moved', () => (plain.position.x = 11)],
    ['a parent moved', () => (group.position.z = 3)],
    ['a parent hidden', () => (inner.visible = false)],
    ['a parent shown', () => (inner.visible = true)],
    ['a material replaced', () => (worn.material = glass)],
    ['a material worn written', () => (glass.transparent = false)],
    ['a material worn written back', () => (glass.transparent = true)],
    ['a list of materials', () => (worn.material = [material.meshStandard({}), glass])],
    ['a member of the list replaced', () => ((worn.material as unknown[])[1] = plain.material)],
    ['a geometry replaced', () => (shaped.geometry = geometry.box(3, 1, 3))],
    [
      'a geometry written',
      () => {
        const position = shaped.geometry.attributes.position
        ;(position.array as Float32Array)[0] = -5
        position.needsUpdate = true
      },
    ],
    ['waves set once hung', () => (shaped.waves = new WaterSurface({ level: 0, waves: [] }))],
    ['waves unset', () => (shaped.waves = undefined)],
    ['a skeleton set once hung', () => (shaped.skeleton = new Skeleton([new Object3D()]))],
    ['no skeleton', () => (shaped.skeleton = undefined)],
    ['an exception: keep', () => assignOffsetSwitches(switched, { grassUnder: 'keep' })],
    ['forced: clear', () => assignOffsetSwitches(switched, { grassUnder: 'clear' })],
    ['movable', () => assignOffsetSwitches(plain, { mobility: 'movable' })],
    ['a copy placed', () => copies.setMatrixAt(1, at.makeTranslation(0, 0, 8))],
    ['the copies counted', () => (copies.count = 4)],
    ['a copy hidden', () => copies.setVisibleAt(3, false)],
    [
      'the copies written by hand',
      () => {
        copies.instanceMatrix.array[12] = 20
        copies.instanceMatrix.needsUpdate = true
      },
    ],
    ['a body', () => (plain.physics = 'dynamic')],
    ['no body', () => (plain.physics = null)],
    ['a model moved', () => ((rock as unknown as Object3D).position.x = 5)],
    ['a model kept', () => assignOffsetSwitches(rock, { grassUnder: 'keep' })],
    ['a model shown again', () => assignOffsetSwitches(rock, { grassUnder: 'auto' })],
    [
      'a model dressed',
      () => {
        ;(rock as unknown as { _dressVersion: number })._dressVersion++
        noteContentWrite(rock)
      },
    ],
    ['a node marked the engine’s own once hung', () => markInternal(shaped)],
    ['a parent marked a helper once hung', () => markHelper(inner)],
    [
      'a mesh added',
      () => {
        box(root, meshes, 13)
      },
    ],
    ['a mesh removed from the list', () => meshes.delete(switched)],
    [
      'a parent taken out of the scene, the lists not yet told',
      () => {
        group.removeFromParent()
      },
    ],
    ['the parent hung back', () => root.add(group)],
    [
      'a node destroyed, the lists not yet told',
      () => {
        doomed.destroy()
      },
    ],
  ]
  for (const [what, change] of changes) {
    change()
    step(what)
    step(`${what}, then still`)
  }
})
