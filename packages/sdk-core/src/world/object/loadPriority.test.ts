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
import { Light } from '../light/light.ts'
import { writeField } from '../fields/fieldWrite.ts'
import { OBJECT_DEFAULTS_SCHEMA } from '../../llm/objectDefaultsSchema.ts'

const mesh = () => new Mesh(box(), new Material('meshStandard'))

test('an object holds a word of the scale as its mark, a number as itself', () => {
  const one = mesh()
  assert.equal(one.loadPriority, 128, 'normal by default')
  one.loadPriority = 'critical'
  assert.equal(one.loadPriority, 0)
  one.loadPriority = 200
  assert.equal(one.loadPriority, 200)
  assert.throws(() => ((one as { loadPriority: unknown }).loadPriority = 'urgent'), /loadPriority/)
  assert.throws(() => (one.loadPriority = 300), /loadPriority/)
  assert.equal(one.clone().loadPriority, 200, 'copied with its node')
})

test('a mesh loads by the nearest priority written on it or above it, normal where none is', () => {
  const model = new Group(),
    part = mesh(),
    own = mesh()
  model.add(part, own)
  model.loadPriority = 'deferred'
  own.loadPriority = 64
  assert.equal(loadPriorityOf(part), 255, 'the model’s')
  assert.equal(loadPriorityOf(own), 64, 'its own')
  assert.equal(loadPriorityOf(mesh()), 128, 'none: normal')
})

test('a priority written normal is its node’s own, under a parent of another; one never written follows the parent (#1677)', () => {
  const vehicle = new Group(),
    trailer = mesh(),
    wheel = mesh()
  vehicle.add(trailer, wheel)
  vehicle.loadPriority = 'critical'
  trailer.loadPriority = 'normal'
  assert.equal(
    loadPriorityOf(trailer),
    128,
    'the trailer written normal: its own, never the first image’s hold',
  )
  assert.equal(loadPriorityOf(wheel), 0, 'the wheel written nothing: the vehicle’s')
  wheel.maxDrawDistance = 50
  assert.equal(loadPriorityOf(wheel), 0, 'another switch written: still the vehicle’s')
  const model = new Group(),
    piece = mesh()
  model.add(piece)
  model.loadPriority = 'deferred'
  piece.loadPriority = 128
  assert.equal(
    loadPriorityOf(piece),
    128,
    'a piece written normal under a deferred model loads normal',
  )
  assert.equal(piece.loadPriority, 128)
  assert.equal(piece.clone().loadPriority, 128, 'copied written')
  const copy = piece.clone()
  model.add(copy)
  assert.equal(loadPriorityOf(copy), 128, 'its copy holds its own too')
  const blank = mesh().clone()
  model.add(blank)
  assert.equal(loadPriorityOf(blank), 255, 'a copy of a node written nothing follows its parent')
})

test('a priority written is unset again by undefined or null, and the node follows its parent once more (#1677)', () => {
  const vehicle = new Group(),
    trailer = mesh(),
    lamp = new Light('PointLight')
  vehicle.add(trailer, lamp)
  vehicle.loadPriority = 'critical'
  trailer.loadPriority = 'normal'
  assert.equal(loadPriorityOf(trailer), 128, 'written: its own')
  trailer.loadPriority = undefined
  assert.equal(loadPriorityOf(trailer), 0, 'undefined: the vehicle’s again')
  assert.equal(trailer.loadPriority, 128, 'read normal while unset')
  trailer.loadPriority = 64
  trailer.loadPriority = null
  assert.equal(loadPriorityOf(trailer), 0, 'null: the vehicle’s again')
  trailer.loadPriority = 'low'
  writeField(trailer, 'Mesh', 'loadPriority', null)
  assert.equal(loadPriorityOf(trailer), 0, 'unset by name: the vehicle’s again')
  lamp.loadPriority = 'deferred'
  writeField(lamp, 'Light', 'loadPriority', null)
  assert.equal(loadPriorityOf(lamp), 0, 'a light unset by name: the vehicle’s again')
  assert.equal(trailer.clone().loadPriority, 128)
  const copy = trailer.clone()
  vehicle.add(copy)
  assert.equal(loadPriorityOf(copy), 0, 'a copy of a node unset follows its parent')
})

test('the schema says a node with no priority written follows its parent, 128 only at the root (#1677)', () => {
  for (const type of ['Mesh', 'Light'] as const) {
    const field = OBJECT_DEFAULTS_SCHEMA.fields[type].loadPriority
    assert.match(
      String(field?.description),
      /no value written .*follows its parent, read 128 at the root/,
    )
    assert.equal(field?.nullable, true, `${type}: unset by null`)
  }
})
