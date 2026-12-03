// Material instances (`materialInstance.ts`, `graph/instance.ts`): a parent's fields and program,
// parameter values of their own over the parent's, nothing of the parent holding them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material, Material } from './index.ts'
import { GraphInstance } from './graph/instance.ts'

/** A surface whose emission is a tint times a strength, both parameters. */
function parentMaterial() {
  const g = material.graph('surface')
  const tint = g.vectorParameter('tint', [1, 1, 1, 1])
  const strength = g.scalarParameter('strength', 2)
  g.output('emissive', g.multiply(g.channel(tint, 'rgb'), strength))
  return material.meshStandard({ graph: g, roughness: 0.4 })
}

test('an instance reads every field of its parent, and its parent’s values where it writes none', () => {
  const parent = parentMaterial()
  const instance = material.instance(parent, { tint: [1, 0, 0, 1] })
  assert.ok(instance instanceof Material && instance.isMaterialInstance)
  assert.equal(instance.parent, parent)
  assert.equal(instance.constructor, Material, 'what its parent inherits, inherited')
  assert.equal(typeof instance.toString, 'function')
  assert.equal(instance.roughness, 0.4)
  assert.equal(instance.kind, 'meshStandard')
  assert.ok(instance.graph instanceof GraphInstance)
  assert.deepEqual(instance.graph!.values.get('tint'), [1, 0, 0, 1])
  assert.equal(instance.graph!.values.get('strength'), undefined, 'the node’s own value')
  parent.graph!.set('strength', 5)
  parent.graph!.set('tint', [0, 1, 0, 1])
  parent.roughness = 0.9
  assert.equal(instance.graph!.values.get('strength'), 5, 'the parent’s value')
  assert.deepEqual(instance.graph!.values.get('tint'), [1, 0, 0, 1], 'its own over the parent’s')
  assert.equal(instance.roughness, 0.9, 'a field written to the parent is the instance’s')
  instance.graph!.unset('tint')
  assert.deepEqual(instance.graph!.values.get('tint'), [0, 1, 0, 1], 'the parent’s again')
  assert.deepEqual(
    Object.keys(instance),
    [...Object.keys(parent), 'name'],
    'the parent’s fields, and its own name',
  )
})

test('an instance’s program is its parent’s: a node written to the parent is the instance’s, one written to it refused', () => {
  const parent = parentMaterial()
  const instance = material.instance(parent)
  const graph = instance.graph!
  assert.equal(graph.signature(), parent.graph!.signature())
  assert.equal(graph.shape, parent.graph!.shape)
  parent.graph!.output('roughness', parent.graph!.constant(0.3))
  assert.equal(graph.signature(), parent.graph!.signature(), 'it follows')
  assert.equal(graph.nodes, parent.graph!.nodes)
  assert.throws(() => graph.constant(1), /an instance changes only its parameters/)
  assert.throws(() => graph.output('emissive', { node: 0, output: 0 }), /only its parameters/)
  assert.throws(() => (instance.roughness = 0.1), /'roughness' is its parent’s/)
  instance.needsUpdate = true
  const copy = instance.clone()
  assert.ok(!(copy.graph instanceof GraphInstance) && copy.graph!.signature() === graph.signature())
  parent.graph!.scalarParameter('later')
  assert.notEqual(copy.graph!.signature(), graph.signature(), 'a copy holds the program it had')
})

test('an instance’s version moves with its own writes and its parent’s, and its wearers hear both', () => {
  const parent = parentMaterial()
  const instance = material.instance(parent)
  const parentVersion = parent.version,
    version = instance.version
  instance.graph!.set('strength', 3)
  assert.ok(instance.version > version)
  assert.equal(parent.version, parentVersion, 'the parent does not move')
  const moved = instance.version
  parent.graph!.set('strength', 4)
  assert.ok(instance.version > moved, 'nobody hears it: its version is read from the parent')
  let heard = 0
  const wearer = () => heard++
  instance._listeners.subscribe(wearer)
  parent.metalness = 1
  instance.graph!.set('tint', [0, 0, 1, 1])
  assert.equal(heard, 2)
  instance._listeners.unsubscribe(wearer)
  assert.equal(parent._listeners.size, 0, 'unheard, the parent holds nothing of it')
  parent.metalness = 0
  assert.equal(heard, 2)
})

test('an instance follows the graph its parent takes, its values kept; an instance of an instance reads both', () => {
  const parent = parentMaterial()
  const instance = material.instance(parent, { strength: 7 })
  const next = material.graph('surface')
  next.output('emissive', next.multiply(next.scalarParameter('strength'), 2))
  parent.graph = next
  assert.equal(instance.graph!.parent, next)
  assert.equal(instance.graph!.values.get('strength'), 7)
  const grand = material.instance(instance, { tint: [0, 0, 0, 1] })
  assert.equal(grand.graph!.parent, instance.graph)
  assert.equal(grand.graph!.values.get('strength'), 7)
  assert.equal(grand.graph!.signature(), next.signature())
  instance.graph!.set('strength', 8)
  assert.equal(grand.graph!.values.get('strength'), 8)
  assert.throws(() => material.instance(material.meshBasic(), { a: 1 }), /it wears none/)
})

test('an instance has a name of its own, its parent’s with `_Inst` by default, written with nothing drawn again', () => {
  const parent = parentMaterial()
  assert.equal(material.instance(parent).name, 'meshStandard_Inst', 'an unnamed parent’s kind')
  parent.name = 'Gold'
  const instance = material.instance(parent)
  assert.equal(instance.name, 'Gold_Inst')
  let heard = 0
  instance._listeners.subscribe(() => heard++)
  const version = instance.version
  instance.name = 'gold'
  assert.deepEqual([instance.name, parent.name], ['gold', 'Gold'], 'the parent keeps its own')
  assert.deepEqual([instance.version, heard], [version, 0], 'nothing drawn changed')
  assert.equal(material.instance(instance).name, 'gold_Inst', 'an instance’s instance')
  assert.equal(instance.clone().name, 'gold', 'its copy holds its name')
  parent.name = 'Silver'
  assert.equal(instance.name, 'gold', 'a parent renamed renames none of its instances')
  for (const value of [7, null, undefined, { name: 'gold' }])
    assert.throws(
      () => (instance.name = value as never),
      { code: 'INVALID_MATERIAL', message: /an instance’s name is a string/ },
      String(value),
    )
  assert.equal(instance.name, 'gold', 'a name refused leaves the one it had')
})
