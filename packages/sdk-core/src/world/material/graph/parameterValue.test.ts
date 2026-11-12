// The value a parameter takes where its graph is drawn (`parameterValue`, the page's `material.parameterValue`), as Unreal's
// GetScalarParameterValue, GetVectorParameterValue and GetTextureParameterValue read it: the one an
// instance writes, else its parents', else the default of the parameter's node.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../index.ts'
import { Texture } from '../../texture/texture.ts'
import { parameterValue } from './parameterValue.ts'
import { GraphInstance, heldCopy } from './instance.ts'

test('a parameter nobody wrote reads its node’s default, of every kind; a name no node holds reads none', () => {
  const g = material.graph('surface')
  const map = new Texture({ width: 2, height: 2 }),
    sampled = new Texture({ width: 2, height: 2 })
  g.scalarParameter('roughness', 0.5)
  g.vectorParameter('tint', [1, 0.5, 0])
  g.textureParameter('albedo', map)
  g.textureSample(sampled, { name: 'detail' })
  g.sparseVolumeTextureParameter('smoke', 3)
  g.sparseVolumeTextureSample(5, { name: 'dust' })
  assert.equal(parameterValue(g, 'roughness'), 0.5)
  assert.deepEqual(parameterValue(g, 'tint'), [1, 0.5, 0])
  assert.equal(parameterValue(g, 'albedo'), map)
  assert.equal(parameterValue(g, 'detail'), sampled, 'a sample named as a parameter')
  assert.equal(parameterValue(g, 'smoke'), 3, 'a sparse volume parameter’s node')
  assert.equal(parameterValue(g, 'dust'), 5, 'a sparse volume sample named as a parameter')
  assert.equal(parameterValue(g, 'nothing'), undefined)
  g.set('roughness', 0.25)
  assert.equal(parameterValue(g, 'roughness'), 0.25, 'a value written over the node’s')
})

test('a parameter of a function the graph calls reads its default, never an input nor a collection’s parameter of its name; the first node of a name holds it', (t) => {
  const worn = material.parameterCollection('Worn', { wear: 0.9 })
  t.after(() => worn.dispose())
  const fn = material.function('wear')
  fn.functionInput('wear', { type: 'f1' })
  fn.output('amount', fn.scalarParameter('wear', 0.75))
  const g = material.graph('surface')
  g.output('emissive', g.collectionParameter(worn, 'wear'))
  g.output('roughness', g.call(fn).amount)
  g.scalarParameter('wear', 0.1)
  assert.equal(parameterValue(g, 'wear'), 0.75, 'the call comes first')
})

test('an instance reads its own value, else its parents’, else the default, at any depth', () => {
  const g = material.graph('surface')
  g.output('roughness', g.scalarParameter('roughness', 0.5))
  const parent = material.meshStandard({ graph: g })
  const child = material.instance(parent)
  const grandchild = material.instance(child)
  assert.equal(parameterValue(grandchild.graph!, 'roughness'), 0.5, 'the node’s default')
  parent.graph!.set('roughness', 0.3)
  assert.equal(parameterValue(grandchild.graph!, 'roughness'), 0.3, 'the parent’s')
  child.graph!.set('roughness', 0.2)
  assert.equal(parameterValue(grandchild.graph!, 'roughness'), 0.2, 'the nearer parent’s')
  grandchild.graph!.set('roughness', 0.1)
  assert.equal(parameterValue(grandchild.graph!, 'roughness'), 0.1, 'its own')
  grandchild.graph!.unset('roughness')
  child.graph!.unset('roughness')
  assert.equal(parameterValue(grandchild.graph!, 'roughness'), 0.3)
})

test('a copy holds its vectors in arrays of its own, an instance’s held copy too: the page’s array written in place reaches neither', () => {
  const g = material.graph('surface')
  g.output('baseColor', g.vectorParameter('tint', [1, 1, 1, 1]))
  const tint = [1, 0, 0, 1]
  g.set('tint', tint)
  const copy = g.clone()
  const held = heldCopy(new GraphInstance(g, { tint }))
  tint[0] = 0
  assert.deepEqual(copy.values.get('tint'), [1, 0, 0, 1], 'the numbers it was copied with')
  assert.deepEqual(held.values.get('tint'), [1, 0, 0, 1], 'the instance’s, as it was held')
})
