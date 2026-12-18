// The objects of a world that clear its grass, read with the foliage module (`undersideObjects.ts`): a
// surface refused asked again ever more seldom, the module off, a list replaced, a body that moves, a
// placement hidden, the copies the density leaves out.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../../../../sdk-core/src/world/object/mesh.ts'
import * as geometry from '../../../../../../sdk-core/src/world/geometry/basic.ts'
import { createUndersideObjects } from './undersideObjects.ts'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { InstancedMesh } from '../../../../../../sdk-core/src/world/object/instancedMesh.ts'
import { Matrix4 } from '../../../../../../sdk-core/src/world/math/matrix4.ts'
import { families } from '../../../../session/host/families.ts'
import { registerWorld } from '../../../../session/world/session.ts'
import { createWorldSettings } from '../../../../session/world/settings.ts'
import type { WorldParts } from '../../../../session/world/worldParts.ts'
import { placedCopies } from '../../../../session/world/models/modelCopies.fixture.ts'
import { turnFoliage } from '../../../foliage/kit.fixture.ts'
import { pageMesh, modelIn, worldScene, images } from './undersideObjects.fixture.ts'

test('a surface refused once is asked again, ever more seldom while it is refused', async () => {
  const { scene, settings } = worldScene()
  const rock = modelIn(scene, settings, 0, 3)
  const objects = createUndersideObjects()
  await images(objects, [rock], 40)
  assert.equal(objects.auto.shapes.length, 1, 'read at its fourth ask')
  assert.equal(rock.asks, 4)
  const never = modelIn(scene, settings, 1, Infinity)
  await images(objects, [never], 200)
  assert.ok(never.asks > 3 && never.asks < 12, `asked ${never.asks} times over 200 images`)
})

test('the foliage module off clears nothing, and a model is read again once it runs', async () => {
  const { scene, settings } = worldScene()
  turnFoliage(settings as never, false)
  const rock = modelIn(scene, settings)
  const objects = createUndersideObjects()
  await images(objects, [rock], 3)
  assert.equal(objects.auto.shapes.length, 0, 'off at its first look')
  const asked = rock.asks
  await images(objects, [rock], 50)
  assert.equal(rock.asks, asked, 'not asked again while the module stays off')
  turnFoliage(settings as never, true)
  await images(objects, [rock], 1)
  assert.equal(objects.auto.shapes.length, 1, 'read once it runs')
  turnFoliage(settings as never, false)
  objects.update([rock])
  assert.equal(objects.auto.shapes.length, 0, 'its surface let go as the module stops')
  turnFoliage(settings as never, true)
  await images(objects, [rock], 1)
  assert.equal(objects.auto.shapes.length, 1, 'read again as it runs again')
})

test('a material of a list replaced in place is heard', () => {
  const box = geometry.box(1, 1, 1)
  const list = [material.meshStandard({}), material.meshStandard({})]
  const mesh = new Mesh(box, list)
  mesh.updateMatrixWorld()
  const objects = createUndersideObjects()
  objects.update([], [mesh])
  assert.equal(objects.auto.shapes.length, 1)
  list[0] = material.meshStandard({ transparent: true, opacity: 0.4 })
  assert.equal(objects.update([], [mesh]), true)
  assert.equal(objects.auto.shapes.length, 0, 'see-through now')
})

test('a body that moves set on a still object, or above it, takes it out', () => {
  const holder = new Group(),
    mesh = pageMesh(0, geometry.box(1, 1, 1)),
    other = pageMesh(3, geometry.box(1, 1, 1))
  holder.add(other)
  holder.updateMatrixWorld(true)
  const objects = createUndersideObjects()
  objects.update([], [mesh, other])
  assert.equal(objects.auto.shapes.length, 2)
  const kept = objects.auto.shapes.find((s) => s.placements[12] === 3)
  mesh.physics = 'dynamic'
  assert.equal(objects.update([], [mesh, other]), true)
  assert.equal(objects.auto.shapes.length, 1, 'its own body')
  assert.equal(objects.auto.shapes[0], kept, 'the other kept as it was')
  holder.physics = { type: 'kinematic', shape: { type: 'box', halfExtents: [1, 1, 1] } }
  objects.update([], [mesh, other])
  assert.equal(objects.auto.shapes.length, 0, 'a body above it')
  mesh.physics = 'static'
  objects.update([], [mesh, other])
  assert.equal(objects.auto.shapes.length, 1, 'static again')
})

test('a placement hidden clears nothing, and clears again once shown', () => {
  const mesh = new InstancedMesh(geometry.box(1, 1, 1), material.meshStandard({}), 3)
  for (let at = 0; at < 3; at++) mesh.setMatrixAt(at, new Matrix4().makeTranslation(4 * at, 0, 0))
  mesh.updateMatrixWorld()
  const objects = createUndersideObjects()
  const xs = () => {
    const [shape] = objects.auto.shapes
    return shape ? Array.from({ length: shape.count }, (_, c) => shape.placements[16 * c + 12]) : []
  }
  objects.update([], [mesh])
  assert.deepEqual(xs(), [0, 4, 8])
  mesh.setVisibleAt(1, false)
  assert.equal(objects.update([], [mesh]), true)
  assert.deepEqual(xs(), [0, 8])
  for (let at = 0; at < 3; at++) mesh.setVisibleAt(at, false)
  objects.update([], [mesh])
  assert.equal(objects.auto.shapes.length, 0, 'none shown')
  mesh.setVisibleAt(1, true)
  objects.update([], [mesh])
  assert.deepEqual(xs(), [4])
})

test('the copies the foliage density leaves out clear nothing, as they are not drawn', async () => {
  await families.modelCopies.load()
  const { copies } = placedCopies(8)
  const settings = createWorldSettings()
  const parts = { switches: { settings } } as unknown as WorldParts
  registerWorld(
    { scene: copies.parent },
    { session: () => null, last: () => null, awaitPages: async () => {}, parts },
  )
  ;(copies as { surface: unknown }).surface = async () => ({
    positions: Float32Array.from([0, 0, 0, 1, 0, 0, 0, 0, 1]),
    indices: Uint32Array.from([0, 1, 2]),
  })
  const objects = createUndersideObjects()
  const drawn = () => objects.auto.shapes[0]?.count ?? 0
  await images(objects, [copies], 1)
  assert.equal(drawn(), 8, 'every copy, scaling with none')
  copies.enableDensityScaling = true
  settings.set('foliageDensityScale', 0, 'quality')
  objects.update([copies])
  assert.equal(drawn(), 0, 'none at a density of 0')
  settings.set('foliageDensityScale', 0.5, 'quality')
  objects.update([copies])
  const { kept } = families.modelCopies.get()!.keptCopies(copies)
  const expected = Array.from({ length: 8 }, (_, at) => at).filter(kept)
  assert.ok(expected.length > 0 && expected.length < 8)
  const [shape] = objects.auto.shapes
  assert.deepEqual(
    Array.from({ length: shape.count }, (_, c) => shape.placements[16 * c + 12]),
    expected,
    'the copies the rows draw, by the same rule',
  )
})
