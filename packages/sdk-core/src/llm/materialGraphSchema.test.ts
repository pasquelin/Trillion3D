// The material graph's schema in the LLM kit: every node with its wires, properties, outputs and
// sentence, every output, and what each domain reads, from the engine's own tables.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NODE_SPECS, type NodeKind } from '../world/material/graph/nodeSpecs.ts'
import { DOMAIN_OUTPUTS, GRAPH_OUTPUTS } from '../world/material/graph/outputs.ts'
import { MATERIAL_GRAPH_SCHEMA } from './materialGraphSchema.ts'

test('the schema lists every node as the graph builds it, with the sentence of the call that adds it', () => {
  const { nodes } = MATERIAL_GRAPH_SCHEMA
  assert.deepEqual(Object.keys(nodes), Object.keys(NODE_SPECS))
  for (const kind of Object.keys(NODE_SPECS) as NodeKind[]) {
    const { description, ...spec } = nodes[kind]
    assert.deepEqual(spec, NODE_SPECS[kind], kind)
    assert.ok(description.length > 0, `${kind} has a sentence`)
  }
  assert.equal(nodes.add.description, '`a` + `b`; where one is not wired, its constant (0 and 1).')
  assert.deepEqual(nodes.clamp.required, ['input'])
  assert.deepEqual(nodes.clamp.props, { mode: 'clamp', constMin: 0, constMax: 1 })
})

test('the schema lists every output with its type and fallback, and what each domain reads', () => {
  assert.equal(MATERIAL_GRAPH_SCHEMA.outputs, GRAPH_OUTPUTS)
  assert.deepEqual(MATERIAL_GRAPH_SCHEMA.outputs.baseColor, { type: 'f3', fallback: [0, 0, 0] })
  assert.equal(MATERIAL_GRAPH_SCHEMA.domains, DOMAIN_OUTPUTS)
  assert.deepEqual(MATERIAL_GRAPH_SCHEMA.domains.lightFunction, ['emissive'])
})
