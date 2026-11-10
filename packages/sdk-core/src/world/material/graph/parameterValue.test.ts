// The value a parameter takes where its graph is drawn (`MaterialGraph.parameterValue`), as Unreal's
// GetScalarParameterValue, GetVectorParameterValue and GetTextureParameterValue read it: the one an
// instance writes, else its parents', else the default of the parameter's node.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../index.ts'
import { Texture } from '../../texture/texture.ts'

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
  assert.equal(g.parameterValue('roughness'), 0.5)
  assert.deepEqual(g.parameterValue('tint'), [1, 0.5, 0])
  assert.equal(g.parameterValue('albedo'), map)
  assert.equal(g.parameterValue('detail'), sampled, 'a sample named as a parameter')
  assert.equal(g.parameterValue('smoke'), 3, 'a sparse volume parameter’s node')
  assert.equal(g.parameterValue('dust'), 5, 'a sparse volume sample named as a parameter')
  assert.equal(g.parameterValue('nothing'), undefined)
  g.set('roughness', 0.25)
  assert.equal(g.parameterValue('roughness'), 0.25, 'a value written over the node’s')
})

test('a parameter of a function the graph calls reads its default, never an input of its name; the first node of a name holds it', () => {
  const fn = material.function('wear')
  fn.functionInput('wear', { type: 'f1' })
  fn.output('amount', fn.scalarParameter('wear', 0.75))
  const g = material.graph('surface')
  g.output('roughness', g.call(fn).amount)
  g.scalarParameter('wear', 0.1)
  assert.equal(g.parameterValue('wear'), 0.75, 'the call comes first')
})

test('an instance reads its own value, else its parents’, else the default, at any depth', () => {
  const g = material.graph('surface')
  g.output('roughness', g.scalarParameter('roughness', 0.5))
  const parent = material.meshStandard({ graph: g })
  const child = material.instance(parent)
  const grandchild = material.instance(child)
  assert.equal(grandchild.graph!.parameterValue('roughness'), 0.5, 'the node’s default')
  parent.graph!.set('roughness', 0.3)
  assert.equal(grandchild.graph!.parameterValue('roughness'), 0.3, 'the parent’s')
  child.graph!.set('roughness', 0.2)
  assert.equal(grandchild.graph!.parameterValue('roughness'), 0.2, 'the nearer parent’s')
  grandchild.graph!.set('roughness', 0.1)
  assert.equal(grandchild.graph!.parameterValue('roughness'), 0.1, 'its own')
  grandchild.graph!.unset('roughness')
  child.graph!.unset('roughness')
  assert.equal(grandchild.graph!.parameterValue('roughness'), 0.3)
})
