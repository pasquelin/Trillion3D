// A node the material graph refuses as it is added names the rank it would have taken
// (`details.node`), as every refusal of a node of the graph does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../contracts/cache.ts'
import type { Texture } from '../../texture/texture.ts'
import { material } from '../index.ts'
import { MaterialGraph } from './api.ts'
import type { NodeKind } from './nodeSpecs.ts'

const naming = (node: number, message: RegExp) => (error: unknown) =>
  error instanceof EngineError &&
  error.code === 'INVALID_MATERIAL' &&
  error.details.node === node &&
  message.test(error.message)

test('a node refused as it is added names the rank it would have taken', () => {
  const g = material.graph('surface')
  g.constant(1)
  g.constant(2)
  assert.throws(() => g.addNode('nope' as NodeKind), naming(2, /unknown node 'nope'/))
  assert.throws(() => g.addNode('add', { nope: 1 }), naming(2, /add has no property 'nope'/))
  assert.throws(
    () => g.addNode('add', {}, { c: { node: 0, output: 0 } }),
    naming(2, /no input 'c'/),
  )
  assert.throws(
    () => g.addNode('abs', {}, { input: { node: 9, output: 0 } }),
    naming(2, /a wire names a node or output that does not exist/),
  )
  assert.throws(() => g.constant(), naming(2, /one to four numbers/))
  assert.throws(
    () => g.addNode('textureObject', {}, {}, {} as Texture),
    naming(2, /a texture node needs a texture/),
  )
})

test('a saved graph whose nodes are out of order names the first one out of place', () => {
  const nodes = [
    { id: 0, kind: 'constant', props: { value: [1] }, inputs: {} },
    { id: 2, kind: 'constant', props: { value: [2] }, inputs: {} },
  ] as const
  assert.throws(
    () => MaterialGraph.fromJSON({ domain: 'surface', nodes, outputs: {} }),
    naming(1, /out of order/),
  )
})
