import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene } from '../../session/world/scene.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { light } from '../../../../sdk-core/src/world/light/light.ts'
import { camera } from '../../../../sdk-core/src/world/camera/index.ts'
import { Skeleton } from '../../../../sdk-core/src/world/animation/engine.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import { Quaternion } from '../../../../sdk-core/src/world/math/quaternion.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { DEG2RAD } from '../../../../math/src/constants.ts'
import { sceneWithLoads } from '../../session/saved/savedScene.fixture.ts'
import { accessorValues, asFloats, readGlb } from './glb.fixture.ts'

const close = (a: number[], b: number[], what: string) =>
  a.forEach((value, i) => assert.ok(Math.abs(value - b[i]) < 1e-6, `${what}: ${a} against ${b}`))

test('an instanced mesh writes each drawn placement as EXT_mesh_gpu_instancing', async () => {
  const scene = new Scene()
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 4)
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.5)
  trees.setMatrixAt(0, new Matrix4().makeTranslation(1, 2, 3))
  trees.setMatrixAt(1, new Matrix4().compose(new Vector3(-4, 0, 0), turn, new Vector3(2, 3, 4)))
  trees.count = 2
  scene.add(trees)
  const { json, bin } = readGlb((await scene.exportGlb()).glb)
  const node = json.nodes![0]
  assert.equal(node.mesh, 0)
  const { attributes } = node.extensions!.EXT_mesh_gpu_instancing as {
    attributes: Record<string, number>
  }
  assert.deepEqual(accessorValues(json, bin, attributes.TRANSLATION), [1, 2, 3, -4, 0, 0])
  close(accessorValues(json, bin, attributes.ROTATION), [0, 0, 0, 1, ...turn.toArray()], 'rotation')
  close(accessorValues(json, bin, attributes.SCALE), [1, 1, 1, 2, 3, 4], 'scale')
  assert.ok(json.extensionsUsed!.includes('EXT_mesh_gpu_instancing'))
  assert.equal(json.bufferViews![json.accessors![attributes.SCALE].bufferView].target, undefined)
})

test('a hidden placement is left out of the export; a mesh hiding all it draws keeps a bare node', async () => {
  const scene = new Scene()
  const trees = object.instanced(geometry.box(1, 1, 1), undefined, 3)
  for (let at = 0; at < 3; at++) trees.setMatrixAt(at, new Matrix4().makeTranslation(at, 0, 0))
  trees.setVisibleAt(1, false)
  const bare = object.instanced(geometry.box(1, 1, 1), undefined, 1)
  bare.setVisibleAt(0, false)
  scene.add(trees, bare)
  const { json, bin } = readGlb((await scene.exportGlb()).glb)
  const [placed, none] = json.nodes!
  const { attributes } = placed.extensions!.EXT_mesh_gpu_instancing as {
    attributes: Record<string, number>
  }
  assert.deepEqual(accessorValues(json, bin, attributes.TRANSLATION), [0, 0, 0, 2, 0, 0])
  assert.deepEqual([none.mesh, none.extensions], [undefined, undefined])
})

test('lamps are KHR_lights_punctual in candelas and lux, aimed down their node -z', async () => {
  const scene = new Scene()
  const bulb = light.point({ intensity: 100, intensityUnits: 'candelas', distance: 9 })
  const spot = light.spot({
    position: [0, 5, 0],
    target: [0, 0, 0],
    innerConeAngle: 0.2,
    outerConeAngle: 0.5,
  })
  const sun = light.directional({ intensity: 3, position: [0, 10, 0], target: [0, 0, 0] })
  sun.add(object.group())
  scene.add(bulb, spot, sun, light.ambient({ intensity: 0.2 }))
  const { json, skipped } = await scene.exportGltf()
  const lights = (json.extensions!.KHR_lights_punctual as { lights: Record<string, unknown>[] })
    .lights
  assert.deepEqual(lights[0], { type: 'point', color: [1, 1, 1], intensity: 100, range: 9 })
  assert.equal(lights[1].type, 'spot')
  assert.equal(lights[1].intensity, 8, 'the default 5000 unitless are 8 candelas')
  close(Object.values(lights[1].spot as object), [0.2, 0.5], 'cones')
  assert.equal(lights[2].intensity, 3, 'a sun is in lux')
  const [bulbNode, spotNode, sunNode] = json.nodes!
  assert.deepEqual(bulbNode.extensions, { KHR_lights_punctual: { light: 0 } })
  // The spot faces its target from above: its node turned so that -z points down.
  const down = new Vector3(0, 0, -1).applyQuaternion(new Quaternion().fromArray(spotNode.rotation!))
  close(down.toArray(), [0, -1, 0], 'the spot aims down')
  assert.deepEqual(spotNode.extensions, { KHR_lights_punctual: { light: 1 } })
  // The sun has a child: a node of its own holds the light, turned, the sun's own pose kept.
  assert.equal(sunNode.extensions, undefined)
  assert.equal(sunNode.rotation, undefined)
  const aimed = json.nodes![sunNode.children![1]]
  assert.deepEqual(aimed.extensions, { KHR_lights_punctual: { light: 2 } })
  const sunward = new Vector3(0, 0, -1).applyQuaternion(new Quaternion().fromArray(aimed.rotation!))
  close(sunward.toArray(), [0, -1, 0], 'the sun aims down')
  assert.deepEqual(
    skipped.map((s) => s.reason),
    ['light-kind'],
  )
})

test('a camera in the scene, and the one given beside it, are glTF cameras', async () => {
  const scene = new Scene()
  const top = camera.orthographic({ left: -2, right: 2, top: 1, bottom: -1, near: 0.5, far: 50 })
  scene.add(top)
  const eye = camera.perspective({ fov: 60, near: 0.1, aspect: 2 })
  eye.position.set(0, 1, 5)
  const { json } = await scene.exportGltf(scene, { camera: eye })
  assert.deepEqual(json.cameras![0], {
    type: 'orthographic',
    orthographic: { xmag: 2, ymag: 1, znear: 0.5, zfar: 50 },
  })
  const view = json.cameras![1] as {
    perspective: { yfov: number; znear: number; aspectRatio: number }
  }
  close([view.perspective.yfov], [60 * DEG2RAD], 'yfov')
  assert.deepEqual([view.perspective.znear, view.perspective.aspectRatio], [0.1, 2])
  assert.deepEqual(json.scenes![0].nodes, [0, 1])
  assert.deepEqual(json.nodes![1].translation, [0, 1, 5])
  assert.equal(json.nodes![1].camera, 1)
})

test('a camera is written at the frustum it draws: narrowed by its zoom, widened by its overscan, never under the least', async () => {
  const scene = new Scene()
  const zoomed = camera.perspective({ fov: 60, zoom: 2 }),
    shut = camera.perspective({ fov: 0 }),
    wide = camera.perspective({ fov: 60, zoom: 2, overscan: 0.5 })
  scene.add(zoomed, shut, wide)
  scene.add(camera.orthographic({ left: -2, right: 2, top: 1, bottom: -1, overscan: 1 }))
  const { json } = await scene.exportGltf()
  const [near, least, over] = (
    json.cameras!.slice(0, 3) as { perspective: { yfov: number } }[]
  ).map((view) => view.perspective.yfov)
  const slope = Math.tan(30 * DEG2RAD)
  close([near, least], [2 * Math.atan(slope / 2), 0.001 * DEG2RAD], 'yfov')
  close([over], [2 * Math.atan((slope * 1.5) / 2)], 'overscanned yfov')
  const { xmag, ymag } = (json.cameras![3] as { orthographic: { xmag: number; ymag: number } })
    .orthographic
  assert.deepEqual([xmag, ymag], [4, 2], 'a box twice as wide and as high')
})

test('a loaded model is skipped, its address kept, what the page put in it written', async () => {
  const scene = sceneWithLoads([])
  const model = await scene.load('https://example.test/model/manifest.json')
  const sign = object.mesh(geometry.box(1, 1, 1))
  sign.name = 'sign'
  model.add(sign)
  const { glb, skipped } = await scene.exportGlb()
  const { json } = readGlb(glb)
  const [held, placed] = json.nodes!
  assert.deepEqual(held.extras, { manifestUrl: 'https://example.test/model/manifest.json' })
  assert.deepEqual(held.children, [1])
  assert.equal(placed.name, 'sign')
  assert.equal(json.nodes!.length, 2, 'the light its file carried is not written')
  assert.deepEqual(skipped, [{ item: model, reason: 'loaded-model' }])
})

// Mutant: the address written whatever it is, red: a file that outlives the page would name the
// engine's own address of a model compiled in it (`held://`), which names nothing once it is gone.
test('a model compiled in the page is skipped with no address written', async () => {
  const scene = sceneWithLoads([])
  const model = await scene.load('held://3/native/full/manifest.json')
  const { glb, skipped } = await scene.exportGlb()
  const [node] = readGlb(glb).json.nodes!
  assert.equal(node.extras, undefined)
  assert.deepEqual(skipped, [{ item: model, reason: 'loaded-model' }])
})

test('a skinned mesh writes joints, weights, skin; bones left out unbend it', async () => {
  const scene = new Scene()
  const root = object.group(),
    tip = object.group()
  tip.position.set(0, 1, 0)
  root.add(tip)
  const g = geometry.box(1, 1, 1)
  const count = g.attributes.position.count
  g.setAttribute('skinIndex', new BufferAttribute(new Uint16Array(count * 4).fill(1), 4))
  g.setAttribute('skinWeight', new BufferAttribute(new Float32Array(count * 4).fill(0.25), 4))
  const skin = object.mesh(g)
  skin.skeleton = new Skeleton([root, tip])
  scene.add(root, skin)
  const { json, bin } = readGlb((await scene.exportGlb()).glb)
  const node = json.nodes!.find((n) => n.mesh !== undefined)!
  assert.deepEqual(json.skins![node.skin!].joints, [0, 1])
  const inverse = accessorValues(json, bin, json.skins![0].inverseBindMatrices)
  assert.deepEqual(inverse.slice(16), asFloats(new Matrix4().makeTranslation(0, -1, 0).elements))
  const { attributes } = json.meshes![node.mesh!].primitives[0]
  assert.deepEqual(accessorValues(json, bin, attributes.JOINTS_0).slice(0, 4), [1, 1, 1, 1])
  assert.deepEqual(
    accessorValues(json, bin, attributes.WEIGHTS_0).slice(0, 4),
    [0.25, 0.25, 0.25, 0.25],
  )
  const alone = await scene.exportGlb(skin)
  const lone = readGlb(alone.glb).json
  assert.equal(lone.skins, undefined)
  assert.equal(lone.meshes![0].primitives[0].attributes.JOINTS_0, undefined)
  assert.deepEqual(
    alone.skipped.map((s) => s.reason),
    ['skin-outside'],
  )
})
