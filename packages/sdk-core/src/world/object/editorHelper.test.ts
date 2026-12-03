// An editor's helper (`Object3D.editorHelper`): a lamp's body cast no shadow, gave no indirect
// light and was left out of the captures, the rays and the distance fields, on its whole subtree.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from './object3d.ts'
import { Mesh } from './mesh.ts'
import { Light } from '../light/light.ts'

/** What the node lets the lighting see of it. */
const seen = (node: Group | Mesh | Light) => [
  node.castShadow,
  node.affectIndirectLighting,
  node.visibleInReflections,
  node.visibleInRayTracing,
  node.affectDistanceFieldLighting,
]

test('an editor’s helper and its subtree cast no shadow, give no light and leave every capture', () => {
  const body = new Group(),
    shade = new Mesh(),
    bulb = new Light('PointLight')
  body.add(shade, bulb)
  assert.equal(body.editorHelper, false, 'none by default')
  body.editorHelper = true
  assert.equal(body.editorHelper, true)
  for (const node of [body, shade])
    assert.deepEqual(seen(node), [false, false, false, false, false], `${node.type}: all off`)
  assert.equal(shade.editorHelper, true, 'its meshes too')
  body.editorHelper = false
  assert.deepEqual(seen(shade), [true, true, true, true, true], 'a mesh casts again, as by default')
  assert.deepEqual(seen(body), [false, true, true, true, true], 'a group casts only when asked')
})

test('a light in a helper keeps its own shadows: its castShadow is the light’s, not a body’s', () => {
  const lamp = new Light('PointLight'),
    body = new Mesh()
  lamp.add(body)
  lamp.editorHelper = true
  assert.equal(lamp.castShadow, true, 'the light still casts its shadows')
  assert.equal(lamp.editorHelper, true, 'and reads as a helper')
  assert.deepEqual(seen(body), [false, false, false, false, false], 'its body casts none')
  lamp.editorHelper = false
  assert.equal(lamp.castShadow, true)
  const dark = new Light('PointLight', { castShadow: false })
  dark.editorHelper = true
  dark.editorHelper = false
  assert.equal(dark.castShadow, false, 'a light set to cast none is left so')
})
