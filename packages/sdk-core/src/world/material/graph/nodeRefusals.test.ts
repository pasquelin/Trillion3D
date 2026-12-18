// A node the material graph refuses as it is added names the rank it would have taken
// (`details.node`), as every refusal of a node of the graph does.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { Texture } from '../../texture/texture.ts'
import { material } from '../index.ts'
import { MaterialGraph } from './api.ts'
import type { NodeKind } from './nodeSpecs.ts'
import { graphRefusal } from './graphRefusal.fixture.ts'

test('a node refused as it is added names the rank it would have taken', () => {
  const g = material.graph('surface')
  g.constant(1)
  g.constant(2)
  assert.throws(() => g.addNode('nope' as NodeKind), graphRefusal(2, /unknown node 'nope'/))
  assert.throws(() => g.addNode('add', { nope: 1 }), graphRefusal(2, /add has no property 'nope'/))
  assert.throws(
    () => g.addNode('add', {}, { c: { node: 0, output: 0 } }),
    graphRefusal(2, /no input 'c'/),
  )
  assert.throws(
    () => g.addNode('abs', {}, { input: { node: 9, output: 0 } }),
    graphRefusal(2, /a wire names a node or output that does not exist/),
  )
  assert.throws(() => g.constant(), graphRefusal(2, /one to four numbers/))
  assert.throws(
    () => g.addNode('textureObject', {}, {}, {} as Texture),
    graphRefusal(2, /a texture node needs a texture/),
  )
})

test('a saved graph whose nodes are out of order names the first one out of place', () => {
  const nodes = [
    { id: 0, kind: 'constant', props: { value: [1] }, inputs: {} },
    { id: 2, kind: 'constant', props: { value: [2] }, inputs: {} },
  ] as const
  assert.throws(
    () => MaterialGraph.fromJSON({ domain: 'surface', nodes, outputs: {} }),
    graphRefusal(1, /out of order/),
  )
})
