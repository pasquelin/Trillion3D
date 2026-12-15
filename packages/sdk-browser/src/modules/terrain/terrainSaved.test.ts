// A terrain in a saved scene and in an export: saved as its own kind that reads back as the same
// terrain, never its meshes, keepers and collision; exported as its components at their finest,
// once each.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Scene } from '../../session/world/scene.ts'
import { registerWorld } from '../../session/world/session.ts'
import type { World } from '../../session/world/world.ts'
import { createTerrain } from './terrainCode.ts'
import { stateOf, type Terrain } from './terrain.ts'
import { hills } from './terrain.fixture.ts'

/** A world stand-in over a scene of its own; `frame` runs its frame hooks. */
function sceneWorld() {
  const hooks: (() => void)[] = []
  const camera = new Camera('perspective')
  camera.position.set(8, 3, 8)
  const scene = new Scene()
  const world = {
    camera,
    canvas: { width: 800, height: 600, clientWidth: 800, clientHeight: 600 },
    pixelError: 1,
    scene,
    beforeFrame: (hook: () => void) => (hooks.push(hook), () => {}),
    invalidate() {},
  }
  const access = { session: () => null, last: () => null, awaitPages: async () => {} }
  registerWorld(world, access)
  return { world: world as unknown as World, scene, frame: () => hooks.forEach((hook) => hook()) }
}

/** A terrain of 2 × 1 components of 16 quads in `world`, written into every way it takes. */
function writtenTerrain(world: World) {
  const terrain = createTerrain(world, {
    components: [2, 1],
    grain: 16,
    quad: 0.5,
    heights: Float32Array.from({ length: 33 * 17 }, (_, k) => hills(k % 33, Math.floor(k / 33))),
    layers: [
      { name: 'grass', physicalMaterial: { name: 'grass', friction: 0.9 } },
      { name: 'rock' },
    ],
    physicalMaterial: { name: 'dirt' },
    loadingRange: 400,
  })
  terrain.writeHoles({ x: 3, z: 4, width: 2, depth: 1 }, [1, 1])
  terrain.writeOffsets({ x: 5, z: 5, width: 1, depth: 1 }, [0.1, -0.2])
  terrain.writeWeights(1, { x: 2, z: 2, width: 2, depth: 2 }, [1, 0.5, 0.25, 0])
  terrain.setComponentPhysicalMaterial(0, 0, { name: 'gravel', restitution: 0.2 })
  const sign = new Group()
  sign.name = 'sign'
  terrain.add(sign)
  return terrain
}

const names = (nodes: readonly { name?: string }[] = []) => nodes.map((node) => node.name ?? '')

test('a saved terrain is its own kind, never its meshes, and reads back as the same terrain', async () => {
  const { world, scene, frame } = sceneWorld()
  const terrain = writtenTerrain(world)
  frame()
  assert.ok(terrain.children.length > 4, 'drawn, kept and solid meshes under it')
  const saved = JSON.parse(JSON.stringify(scene.toJSON()))
  const [node] = saved.children
  assert.equal(node.kind, 'terrain')
  assert.deepEqual(names(node.children), ['sign'], "the page's child alone")
  assert.equal(saved.geometries.length, 0, 'no mesh of it saved')
  const again = sceneWorld()
  await again.scene.fromJSON(saved)
  const read = again.scene.children[0] as Terrain
  assert.equal(read.isTerrain, true)
  const { material: worn, ...made } = read._saved()
  const { material: wore, ...was } = terrain._saved()
  assert.deepEqual(made, was, 'its heights, offsets, holes, weights and matter')
  assert.equal(worn.kind, wore.kind)
  assert.deepEqual(names(read.children), ['sign'])
  again.frame()
  assert.ok(
    stateOf(read).held.every((held) => held && held.level >= 0),
    'drawn in its world',
  )
  assert.equal(read.surfaceAt(1.75, 2.25), null, 'its hole')
  for (const land of [terrain, read]) land.dispose()
})

test('a saved component’s physical material is the terrain’s own: the page writing into it after moves nothing', async () => {
  const { world, scene } = sceneWorld()
  const terrain = writtenTerrain(world)
  const saved = JSON.parse(JSON.stringify(scene.toJSON()))
  const again = sceneWorld()
  await again.scene.fromJSON(saved)
  const read = again.scene.children[0] as Terrain
  const given = saved.children[0].terrain.componentMaterials[0]
  given.restitution = 7
  given.name = 'ice'
  const own = stateOf(read).data.componentMaterials[0]!
  assert.deepEqual(own, { name: 'gravel', restitution: 0.2 })
  assert.ok(Object.isFrozen(own), 'read-only')
  for (const land of [terrain, read]) land.dispose()
})

test('an absent component stays absent, and a terrain of no world is refused by name', async () => {
  const { world, scene } = sceneWorld()
  const terrain = writtenTerrain(world)
  terrain.setComponent(1, 0, false)
  const saved = JSON.parse(JSON.stringify(scene.toJSON()))
  const again = sceneWorld()
  await again.scene.fromJSON(saved)
  assert.equal((again.scene.children[0] as Terrain).hasComponent(1, 0), false)
  await assert.rejects(new Scene().fromJSON(saved), { code: 'UNSUPPORTED_SCENE_UPDATE' })
  for (const land of [terrain, again.scene.children[0] as Terrain]) land.dispose()
})

test('an exported terrain is each present component at its finest, once, and nothing else of it', async () => {
  const { world, scene, frame } = sceneWorld()
  const terrain = writtenTerrain(world)
  frame()
  terrain.setComponent(1, 0, false)
  const { json } = await scene.exportGltf()
  const nodes = names(json.nodes)
  assert.deepEqual(nodes.filter((name) => name.startsWith('terrain')).sort(), [
    'terrain component 0,0',
  ])
  assert.ok(nodes.includes('sign'))
  // Level 0 of a component of 16 quads: 17 × 17 vertices, two holes left out of its 256 quads.
  const mesh = json.meshes![json.nodes!.find((n) => n.name === 'terrain component 0,0')!.mesh!]
  const position = json.accessors![mesh.primitives[0].attributes.POSITION]
  assert.equal(position.count, 17 * 17)
  assert.equal(json.accessors![mesh.primitives[0].indices!].count, 6 * (256 - 2))
  terrain.dispose()
})
