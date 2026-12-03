import test from 'node:test'
import assert from 'node:assert/strict'
// The tracks that write properties: a number from its curve, a boolean and an enum held from key to
// key, a colour of three curves, a node's transform in degrees — each written only when it changes,
// a component without a curve kept, every binding checked when the sequence is made.
import { object } from '../object/index.ts'
import { light } from '../light/light.ts'
import { counted, linear, sequenceOf } from './sequence.fixture.ts'

const refused = { code: 'INVALID_SEQUENCE' }

test('a number track writes its curve through a dotted path, and only a value that changed', () => {
  const node = object.group()
  const sequence = sequenceOf(2, [
    { kind: 'number', target: node, property: 'position.y', channel: linear([0, 1], [2, 3]) },
  ])
  sequence.seek(1)
  assert.equal(node.position.y, 2)
  const target = counted()
  const held = sequenceOf(2, [
    { kind: 'number', target, property: 'x', channel: { keys: [{ time: 0, value: 4 }] } },
  ])
  held.play()
  for (let frame = 0; frame < 5; frame++) held.update(0.1)
  assert.equal(target.writes, 1, 'a still value is written once')
  assert.throws(
    () =>
      sequenceOf(1, [{ kind: 'number', target: node, property: 'nowhere.x', channel: linear() }]),
    refused,
  )
  assert.throws(
    () => sequenceOf(1, [{ kind: 'number', target: node, property: 'missing', channel: linear() }]),
    refused,
  )
})

test('a boolean track holds each key until the next; an enum takes only its listed values', () => {
  const node = object.group()
  const sequence = sequenceOf(3, [
    {
      kind: 'bool',
      target: node,
      property: 'visible',
      channel: {
        keys: [
          { time: 1, value: false },
          { time: 2, value: true },
        ],
      },
    },
    {
      kind: 'enum',
      target: node,
      property: 'name',
      values: ['idle', 'run'],
      channel: { keys: [{ time: 1.5, value: 'run' }], preInfinity: 'none' },
    },
  ])
  sequence.seek(0.5)
  assert.equal(node.visible, false, 'before the first key, its value held')
  assert.equal(node.name, '', 'an extrapolation of none writes nothing')
  sequence.seek(1.99)
  assert.equal(node.visible, false)
  assert.equal(node.name, 'run')
  sequence.seek(2)
  assert.equal(node.visible, true, 'the key holds from its own time')
  assert.throws(
    () =>
      sequenceOf(1, [
        {
          kind: 'enum',
          target: node,
          property: 'name',
          values: ['idle'],
          channel: { keys: [{ time: 0, value: 'swim' }] },
        },
      ]),
    refused,
  )
  assert.throws(
    () =>
      sequenceOf(1, [
        {
          kind: 'bool',
          target: node,
          property: 'visible',
          channel: { keys: [{ time: 0, value: 1 as never }] },
        },
      ]),
    refused,
  )
})

test('a channel of steps plays its keys again a lap away, an oscillation mirrored', () => {
  const node = object.group()
  const keys = ['a', 'b', 'c'].map((value, time) => ({ time, value }))
  const played = (postInfinity: 'cycle' | 'oscillate') =>
    sequenceOf(9, [
      {
        kind: 'enum',
        target: node,
        property: 'name',
        values: ['a', 'b', 'c'],
        channel: { keys, postInfinity },
      },
    ])
  played('cycle').seek(2.5)
  assert.equal(node.name, 'a', 'a lap on')
  played('oscillate').seek(2.5)
  assert.equal(node.name, 'b', 'a lap on, run backwards')
})

test('a colour track writes its curves and keeps a component without one', () => {
  const lamp = light.point({ color: 0x0000ff })
  const sequence = sequenceOf(2, [
    { kind: 'color', target: lamp, property: 'color', channels: { r: linear([0, 0], [2, 1]) } },
  ])
  sequence.seek(1)
  assert.equal(lamp.color.r, 0.5)
  assert.equal(lamp.color.g, 0)
  assert.equal(lamp.color.b, 1)
  assert.throws(
    () => sequenceOf(1, [{ kind: 'color', target: lamp, property: 'intensity', channels: {} }]),
    refused,
  )
})

test('a track whose value, channel or target the engine cannot play is refused, naming it', () => {
  const node = object.group(),
    lamp = light.point()
  const named = (at: number) => ({ code: 'INVALID_SEQUENCE', message: new RegExp(`track ${at}`) })
  const ramp = { kind: 'number' as const, target: node, property: 'position.x', channel: linear() }
  const refuse = (track: object, at = 1) =>
    assert.throws(() => sequenceOf(1, [ramp, track as never]), named(at))
  refuse({ kind: 'number', target: lamp, property: 'color', channel: linear([0, 1]) })
  refuse({ kind: 'bool', target: lamp, property: 'intensity', channel: { keys: [] } })
  refuse({ kind: 'number', target: node, property: 'position.y' })
  refuse({ kind: 'number', target: node, property: 'position.y', channel: {} })
  refuse({ kind: 'bool', target: node, property: 'visible', channel: {} })
  refuse({ kind: 'transform', target: { position: node.position }, position: { x: linear() } })
  refuse({ kind: 'animation', mixer: { clipAction: () => ({}) } })
  refuse({ kind: 'audio' })
  refuse({ kind: 'cameraCut', view: {} })
})

test('a transform track turns in degrees and leaves untouched what has no curve', () => {
  const node = object.group()
  node.position.set(1, 2, 3)
  node.rotation.set(0.1, 0.2, 0.3)
  node.scale.set(2, 2, 2)
  const sequence = sequenceOf(2, [
    {
      kind: 'transform',
      target: node,
      position: { x: linear([0, 0], [2, 10]) },
      rotation: { y: linear([0, 0], [2, 180]) },
    },
  ])
  sequence.seek(1)
  assert.deepEqual([node.position.x, node.position.y, node.position.z], [5, 2, 3])
  assert.equal(node.rotation.y, Math.PI / 2)
  assert.equal(node.rotation.x, 0.1, 'a turn without a curve kept to the bit')
  assert.equal(node.rotation.z, 0.3)
  assert.deepEqual([node.scale.x, node.scale.y, node.scale.z], [2, 2, 2])
  sequence.stop()
  assert.deepEqual([node.position.x, node.rotation.y], [1, 0.2], 'restored at the stop')
})
