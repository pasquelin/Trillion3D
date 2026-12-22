import test from 'node:test'
import assert from 'node:assert/strict'
import { ObservedComponents, listen, unlisten } from './observed.ts'

test('each of x, y and z written is heard once', () => {
  const value = new ObservedComponents(new Float64Array(3))
  let heard = 0
  listen(value, () => heard++)
  value.x = 1
  value.y = 2
  value.z = 3
  assert.deepEqual([value.x, value.y, value.z, heard], [1, 2, 3, 3])
})

test('shared numbers move into the store given, and later writes land there', () => {
  const value = new ObservedComponents(new Float64Array([1, 2, 3]))
  const store = new Float64Array(3)
  value._share(store)
  assert.deepEqual(Array.from(store), [1, 2, 3])
  value.y = 7
  assert.equal(store[1], 7)
})

test('taking off a listener never chained leaves every chained one in place', () => {
  const value = new ObservedComponents(new Float64Array(3))
  const heard: string[] = []
  listen(value, () => heard.push('a'))
  assert.doesNotThrow(() => unlisten(value, () => {}), 'a lone listener, another taken off')
  listen(value, () => heard.push('b'))
  unlisten(value, () => {})
  value.x = 1
  assert.deepEqual(heard, ['a', 'b'])
})

// A value its last listener left, with no owner, holds no set and calls nothing at a write; a
// listener set after hears it again. Mutant: the set and the call kept, red.
test('a value its last listener left calls nothing at a write, and one listening after hears it', () => {
  const value = new ObservedComponents(new Float64Array(3))
  const heard: string[] = []
  const first = () => heard.push('first')
  listen(value, first)
  unlisten(value, first)
  assert.equal(value._changes, null, 'no listener set')
  assert.equal(value._heard, null, 'nothing called at a write')
  value.x = 1
  listen(value, () => heard.push('after'))
  value.y = 2
  assert.deepEqual(heard, ['after'])
})

// A scene node's pose values tell it through one function a kind (`own`, #1677): a node made by the
// thousand makes no closure and no listener set; another owner still hears every write.
test('a node owns its pose values: told first, by one function, no listener set made', async () => {
  const { Object3D } = await import('./object/object3d.ts')
  const node = new Object3D()
  for (const value of [node.position, node.quaternion, node.rotation, node.scale])
    assert.equal(value._changes, null, 'no listener set')
  const heard: string[] = []
  listen(node.position, () => heard.push('listener'))
  node.position.x = 4
  assert.deepEqual(heard, ['listener'], 'another owner still hears the write')
  node.updateMatrixWorld()
  assert.equal(node.matrixWorld.elements[12], 4)
  const twin = new Object3D()
  assert.equal(twin.position._heard, node.position._heard, 'one function for every node')
})
