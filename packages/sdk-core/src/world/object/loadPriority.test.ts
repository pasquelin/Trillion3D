// Every object takes a load priority (`Object3D.loadPriority`): a word of the scale held as its mark,
// a whole number from 0 to 255 as itself, anything else refused by name; read by what lies under it
// unless that holds one of its own (`loadPriorityOf`), and copied with its node.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from './object3d.ts'
import { Mesh } from './mesh.ts'
import { box } from '../geometry/basic.ts'
import { Material } from '../material/material.ts'
import { loadPriorityOf } from './offsetSwitches.ts'

const mesh = () => new Mesh(box(), new Material('meshStandard'))

test('an object holds a word of the scale as its mark, a number as itself', () => {
  const one = mesh()
  assert.equal(one.loadPriority, 128, 'normal by default')
  ;(one as { loadPriority: unknown }).loadPriority = 'critical'
  assert.equal(one.loadPriority, 0)
  one.loadPriority = 200
  assert.equal(one.loadPriority, 200)
  assert.throws(() => ((one as { loadPriority: unknown }).loadPriority = 'urgent'), /loadPriority/)
  assert.throws(() => (one.loadPriority = 300), /loadPriority/)
  assert.equal(one.clone().loadPriority, 200, 'copied with its node')
})

test('a mesh loads by the nearest priority above it that is not normal', () => {
  const model = new Group(),
    part = mesh(),
    own = mesh()
  model.add(part, own)
  ;(model as { loadPriority: unknown }).loadPriority = 'deferred'
  own.loadPriority = 64
  assert.equal(loadPriorityOf(part), 255, 'the model’s')
  assert.equal(loadPriorityOf(own), 64, 'its own')
  assert.equal(loadPriorityOf(mesh()), 128, 'none: normal')
})
