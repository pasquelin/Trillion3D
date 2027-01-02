// A load priority is written as the engine and the schema take it, a word of the scale or a number,
// with no cast (#1677): an object's property reads its number, and the view's own priority as a
// streaming source and a rule of the scale take the words. The type check reads this file.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { Group } from '../../../../sdk-core/src/world/object/object3d.ts'
import { box } from '../../../../sdk-core/src/world/geometry/basic.ts'
import { Material } from '../../../../sdk-core/src/world/material/material.ts'
import {
  resolveWorldStreaming,
  type WorldStreamingOptions,
} from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import { prioritySetting, resolveSetting } from '../../../../sdk-core/src/contracts/settingRules.ts'

test('an object takes a word of the scale or a number, and reads its number', () => {
  const mesh = new Mesh(box(), new Material('meshStandard')),
    group = new Group()
  mesh.loadPriority = 'critical'
  group.loadPriority = 'deferred'
  const read: number = mesh.loadPriority
  assert.equal(read, 0)
  assert.equal(group.loadPriority, 255)
  mesh.loadPriority = 64
  assert.equal(mesh.loadPriority, 64)
})

test("the view's own priority and a rule of the scale take the words", () => {
  const options: WorldStreamingOptions = { worldStreamingPriority: 'high' }
  assert.equal(resolveWorldStreaming(options).priority, 64)
  assert.equal(resolveSetting(prioritySetting('priority'), 'low'), 192)
})
