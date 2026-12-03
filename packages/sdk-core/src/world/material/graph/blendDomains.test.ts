// What a graph reads under the two blend modes beside the alpha modes (`GraphBlend`), and under the
// decal domain.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../index.ts'
import { DOMAIN_OUTPUTS, GRAPH_OUTPUTS, outputActive, type GraphOutput } from './outputs.ts'
import { DECAL_OUTPUTS } from './decalOutputs.ts'
import { decalBlendOf } from '../decalMaterial.ts'

const ALL = Object.keys(GRAPH_OUTPUTS) as GraphOutput[]
const read = (blend: Parameters<typeof outputActive>[2]['blend'], domain = 'surface' as const) =>
  ALL.filter((name) => outputActive(domain, name, { blend }))

test('a surface that holds out reads its opacity, its offset and its depth offset alone', () => {
  assert.deepEqual(read('alphaHoldout'), ['opacity', 'worldPositionOffset', 'pixelDepthOffset'])
})

test('a premultiplied surface reads what a blended one reads', () => {
  assert.deepEqual(read('alphaComposite'), read('blend'))
  assert.ok(read('alphaComposite').includes('opacity'))
  assert.ok(!read('alphaComposite').includes('opacityMask'))
  // The outputs of the opaque passes alone, which a blended surface never reaches.
  assert.ok(!read('alphaComposite').includes('cloth'))
})

test('a decal reads what it lays over a surface, never a normal premultiplied', () => {
  assert.deepEqual(DOMAIN_OUTPUTS.deferredDecal, DECAL_OUTPUTS)
  const decal = (blend: 'blend' | 'alphaComposite') =>
    ALL.filter((name) => outputActive('deferredDecal', name, { blend }))
  assert.deepEqual(new Set(decal('blend')), new Set(DECAL_OUTPUTS))
  assert.ok(!decal('alphaComposite').includes('normal'))
  assert.ok(decal('alphaComposite').includes('baseColor'))
})

test('a decal material is of the decal domain and wears a decal graph, its outputs those of the domain', () => {
  const g = material.graph('deferredDecal')
  assert.throws(
    () => g.output('specular', g.constant(0.5)),
    /deferredDecal domain does not read 'specular'/,
  )
  g.output('baseColor', g.constant(1, 0, 0))
  const decal = material.deferredDecal({ graph: g })
  assert.equal(decal.domain, 'deferredDecal')
  assert.equal(decal.transparent, true)
  assert.throws(() => material.meshStandard({ graph: g }), /deferredDecal graph cannot be worn/)
  assert.equal(decalBlendOf(decal), 'normal')
  assert.equal(
    decalBlendOf(material.deferredDecal({ blending: 'alphaComposite' })),
    'alphaComposite',
  )
  assert.equal(decalBlendOf(material.deferredDecal({ blending: 'additive' })), 'normal')
})
