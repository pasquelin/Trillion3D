// A created material given to a drawable: worn in the variant its geometry asks for, the
// class its meshes leave taken over all of them, and what an engine lays out at open refused by
// name before any write.
import test from 'node:test'
import assert from 'node:assert/strict'
import { BufferAttribute } from '../../../sdk-core/src/world/buffer/attribute.ts'
import { meshes } from '../scene/meshes.ts'
import { drawSourceOf } from '../geometry/selection/drawSource.ts'
import { scene } from './materialApi.fixture.ts'
import { coded } from '../../../sdk-core/src/contracts/cache.fixture.ts'
import type { AlphaChange, SurfaceAssignment } from '../placement/engineSceneUpdates.ts'
import type { PageSurface } from '../geometry/pages/surface.ts'

test('a created material is worn by the drawable it is assigned to, every engine told', async () => {
  const { api, source, refreshes } = await scene()
  const made = api.createMaterial({ baseColor: [0, 0, 1] })
  const drawable = meshes(source)[1],
    floor = api.material('0')
  api.assignMaterial('1/0', made.id)
  assert.deepEqual(
    (refreshes.at(-1) as SurfaceAssignment).meshes,
    new Map([[drawSourceOf(drawable), drawable.material]]),
    'the drawable alone wears it',
  )
  assert.deepEqual(api.material('0'), floor, 'the material it wore is left as it was')
  api.setMaterial(made.id, { roughness: 0.25 })
  assert.equal(refreshes.length, 2, 'worn now: the change reaches the engines')
})

test('a vertex-coloured drawable wears the coloured variant of a created material, written with it', async () => {
  const { api, source } = await scene()
  const drawable = meshes(source)[2]
  drawable.geometry.setAttribute('color', new BufferAttribute(new Float32Array(3), 3))
  const made = api.createMaterial({ baseColor: [0, 0, 1] })
  api.assignMaterial('2/0', made.id)
  const worn = drawable.material as PageSurface
  assert.equal(worn.vertexColors, true, 'its colours kept, as the open kept them')
  api.setMaterial(made.id, { baseColor: [0, 1, 0] })
  assert.deepEqual(worn.baseColor, [0, 1, 0], 'no stale copy')
})

test('a drawable whose meshes wear several classes is asked about the one that moves', async () => {
  const asked: AlphaChange[] = []
  const { api, source } = await scene((alpha) => void asked.push(alpha))
  // The glass mesh, blended, names the floor's primitive too: an opaque material unblends it.
  drawSourceOf(meshes(source)[5], { meshes: 0 })
  api.assignMaterial('0/0', api.createMaterial().id)
  assert.deepEqual([asked[0].from, asked[0].to], ['blend', 'opaque'])
})

test('a placement dressed in its own material keeps it when the page gives the primitive another', async () => {
  const { api, draws, refreshes } = await scene()
  let worn = 0
  // The rail of one placement in red (`ModelMeshSource.variant`): the same primitive, `1/0`.
  const dressed = Object.assign(Object.create(draws[1]) as (typeof draws)[1], {
    base: draws[1],
    wear: () => void worn++,
  })
  ;(draws as typeof draws & unknown[]).push(dressed)
  api.assignMaterial('1/0', api.createMaterial({ baseColor: [0, 0, 1] }).id)
  const { meshes: assigned } = refreshes.at(-1) as SurfaceAssignment
  assert.ok(assigned.size === 1 && !assigned.has(dressed), 'the source alone wears it')
  assert.equal(worn, 0, 'the placement’s own is not written over')
})

test('a created material its drawables left is written alone again', async () => {
  const { api, refreshes } = await scene()
  const first = api.createMaterial().id,
    second = api.createMaterial().id
  api.assignMaterial('1/0', first)
  api.assignMaterial('1/0', second)
  const told = refreshes.length
  // Worn by nothing: WebGPU's blended layout is not asked, no engine told.
  api.setMaterial(first, { alphaMode: 'blend', opacity: 0.5 })
  assert.equal(refreshes.length, told)
})

test('a created material given again to the drawable that wears it writes nothing and tells no engine', async () => {
  const { api, source, refreshes } = await scene()
  const made = api.createMaterial({ baseColor: [0, 0, 1] }).id
  api.assignMaterial('1/0', made)
  const told = refreshes.length,
    worn = meshes(source)[1].material
  api.assignMaterial('1/0', made)
  assert.equal(refreshes.length, told, 'worn already: no engine told')
  assert.equal(meshes(source)[1].material, worn, 'the same surface worn')
  api.setMaterial(made, { roughness: 0.25 })
  assert.equal(refreshes.length, told + 1, 'still worn: its change reaches the engines')
})

test('an assignment is refused by name before any write, and builds nothing', async () => {
  const { api, refreshes, source } = await scene()
  const blended = api.createMaterial({ alphaMode: 'blend', opacity: 0.5 }).id,
    opaque = api.createMaterial().id
  const worn = meshes(source).map((mesh) => mesh.material)
  // WebGPU joins no node of the graph again — no rows place it —: none enters the blended pass,
  // none drawn blended takes another surface.
  assert.throws(() => api.assignMaterial('0/0', blended), coded('MATERIAL_CLASS_CHANGE'))
  assert.throws(() => api.assignMaterial('5/0', opaque), coded('MATERIAL_CLASS_CHANGE'))
  assert.throws(() => api.assignMaterial('0/0', '0'), coded('UNKNOWN_MATERIAL'))
  assert.throws(() => api.assignMaterial('9/0', opaque), coded('UNKNOWN_SCENE_NODE'))
  assert.deepEqual(
    meshes(source).map((mesh) => mesh.material),
    worn,
    'no drawable wears another',
  )
  api.setMaterial(opaque, { alphaMode: 'mask' })
  assert.equal(refreshes.length, 0, 'worn by nothing still: no engine told, no variant built')
  assert.equal(api.material(opaque).alphaMode, 'mask')
})
