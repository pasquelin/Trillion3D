// A world keeps an instance as an instance over one copy of its parent (`heldMaterialCopy`), and
// writes the values of an instance, its own or its parent's, to its entry in place (`materials.ts`,
// `writeValues`).
import '../../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { GraphStore } from '../../../../../sdk-core/src/world/material/graph/graph.ts'
import { GraphInstance } from '../../../../../sdk-core/src/world/material/graph/instance.ts'
import { createWorldMaterials } from './materials.ts'
import { world } from './graphWorld.fixture.ts'

test('an instance written by its own values, or through its parent, is written in place', async () => {
  const g = material.graph('surface')
  g.output('baseColor', g.vectorParameter('tint', [1, 1, 1, 1]))
  const parent = material.meshStandard({ graph: g })
  const instance = material.instance(parent, { tint: [1, 0, 0, 1] })
  const { contents, entryOf } = await world(instance)
  const entry = entryOf(0)
  instance.graph!.set('tint', [0, 0, 1, 1])
  parent.graph!.set('other', 2)
  assert.equal(contents.staleCount, 0)
  assert.deepEqual(entry.material.graph!.values.get('tint'), [0, 0, 1, 1])
  assert.equal(entry.material.graph!.values.get('other'), 2)
  parent.graph!.output('roughness', parent.graph!.constant(0.5))
  assert.equal(contents.staleCount, 1, 'a node written is another program: read again')
})

test('a value an instance drops is dropped from its entry in place: it reads its parent’s again', async () => {
  const g = material.graph('surface')
  g.output('baseColor', g.vectorParameter('tint', [1, 1, 1, 1]))
  g.output('roughness', g.scalarParameter('wear', 0.2))
  g.set('tint', [0, 1, 0, 1])
  const parent = material.meshStandard({ graph: g })
  const red = material.instance(parent, { tint: [1, 0, 0, 1] })
  const { contents, entryOf } = await world(red)
  const entry = entryOf(0),
    graph = red.graph as GraphInstance
  graph.set('wear', 0.8)
  assert.equal(entry.material.graph!.values.get('wear'), 0.8)
  graph.unset('wear')
  graph.unset('tint')
  assert.equal(contents.staleCount, 0, 'no mesh read again')
  assert.equal(entry.material.graph!.values.has('wear'), false, 'the node’s own value again')
  assert.deepEqual(entry.material.graph!.values.get('tint'), [0, 1, 0, 1], 'its parent’s')
})

test('a thousand instances are kept over one copy of their parent: no node added again, nothing signed again', () => {
  const g = material.graph('surface')
  let pin = g.vectorParameter('tint', [1, 1, 1, 1])
  for (let at = 0; at < 20; at++) pin = g.add(pin, g.constant(at / 100))
  g.output('baseColor', pin)
  const parent = material.meshStandard({ graph: g })
  const instances = Array.from({ length: 1000 }, (_, at) =>
    material.instance(parent, { tint: [at / 1000, 0, 0, 1] }),
  )
  const table = createWorldMaterials()
  let added = 0
  const addNode = GraphStore.prototype.addNode
  GraphStore.prototype.addNode = function (this: GraphStore, ...args: Parameters<typeof addNode>) {
    added++
    return addNode.apply(this, args)
  }
  let entries
  try {
    entries = instances.map((instance) => table.entryOf(instance))
  } finally {
    GraphStore.prototype.addNode = addNode
  }
  assert.equal(new Set(entries).size, 1000, 'an entry each')
  assert.equal(added, g.nodes.length, 'one copy of the parent, shared')
  const held = entries.map((entry) => entry.material.graph as GraphInstance)
  assert.ok(
    held.every((graph) => graph instanceof GraphInstance && graph.parent === held[0].parent),
  )
  assert.notEqual(held[0].parent, g, 'a copy: a node written to the parent is not the entry’s')
  const stringify = JSON.stringify
  let signed = 0
  JSON.stringify = ((...args: unknown[]) => (
    signed++,
    Reflect.apply(stringify, JSON, args)
  )) as typeof stringify
  try {
    assert.equal(held[999].signature(), g.signature(), 'the parent’s program, its text carried')
  } finally {
    JSON.stringify = stringify
  }
  assert.equal(signed, 0, 'nothing signed again')
  assert.deepEqual(held[999].values.get('tint'), [0.999, 0, 0, 1], 'its own values')
  g.set('tint', [0, 1, 0, 1])
  const next = table.entryOf(material.instance(parent, { other: 1 }))
  assert.notEqual(
    (next.material.graph as GraphInstance).parent,
    held[0].parent,
    'the parent written since: a copy of it as it is now',
  )
})
