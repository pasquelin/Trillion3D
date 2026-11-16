// The group the suns' lists are read through names the mesh scene it binds (`meshShadowGroup`): a
// scene's generation is a count inside that scene, which a new scene starts again, so the store and
// a generation alone would name the group of the scene before and keep its fields bound.
import test from 'node:test'
import assert from 'node:assert/strict'
import { sameValues } from '../../../../../math/src/matrix/matrixElements.ts'
import type { MeshFieldScene } from '../../distanceField/meshFieldScene.ts'
import { meshListsGroup, meshShadowGroup, type SunStore } from './meshShadowStore.ts'

const store = { params: {}, lists: {} } as unknown as SunStore
const scene = (generation: number) => ({ generation }) as unknown as MeshFieldScene

test('another mesh scene at the same generation moves the lists’ group', () => {
  const group = meshListsGroup()
  const first = [...meshShadowGroup(group, store, scene(1)).identity]
  const second = meshShadowGroup(group, store, scene(1)).identity
  assert.ok(!sameValues(first, second), 'a new scene names another group')
})

test('the same mesh scene and store keep the lists’ group', () => {
  const group = meshListsGroup()
  const objects = scene(2)
  const first = [...meshShadowGroup(group, store, objects).identity]
  const second = meshShadowGroup(group, store, objects).identity
  assert.ok(sameValues(first, second), 'nothing moved, the group is kept')
})

test('the same mesh scene at a new generation moves the lists’ group', () => {
  const group = meshListsGroup()
  const objects = scene(1)
  const first = [...meshShadowGroup(group, store, objects).identity]
  ;(objects as { generation: number }).generation = 2
  const second = meshShadowGroup(group, store, objects).identity
  assert.ok(!sameValues(first, second), 'the scene’s fields rebuilt name another group')
})
