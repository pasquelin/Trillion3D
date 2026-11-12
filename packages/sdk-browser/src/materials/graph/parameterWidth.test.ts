// A vector parameter's width in its program: four numbers masked 'ba' read the third and fourth of
// its slot, two the first two; and a wire made by rank — a saved graph's, an editor's — reads the
// slot of four as it always did, whatever the numbers the parameter holds: a saved graph that
// compiled compiles to the same text.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { GraphData } from '../../../../sdk-core/src/world/material/graph/graph.ts'
import { COLOR_SAMPLE_WGSL } from '../virtual/wgsl.ts'
import { compileGraph, type CompileOptions } from './compile.ts'
import { body } from './graphBody.fixture.ts'

const OPTIONS: CompileOptions = { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' }

/** The text of the emission `graph` compiles to. */
const emission = (graph: MaterialGraph) => compileGraph(graph, OPTIONS).outputs[0].body

test('a parameter of four numbers masked ba reads the third and fourth of its slot', () => {
  const text = body((g) => g.componentMask(g.vectorParameter('wet', [0.2, 0.4, 0.6, 1]), 'ba'))
  assert.match(text, /let v\d+:vec2f=g\.v\[0\]\.zw;/)
})

test('a parameter of two numbers is a float2, read as the first two of its slot', () => {
  const text = body((g) => g.appendVector(g.vectorParameter('pair', [0.5, 0.25]), g.constant(0)))
  assert.match(text, /let v\d+:vec2f=g\.v\[0\]\.xy;/)
})

test('a saved graph that reads four numbers as a float3 compiles to the text it always did', () => {
  const saved = {
    domain: 'surface',
    nodes: [
      {
        id: 0,
        kind: 'vectorParameter',
        props: { name: 'tint', value: [1, 0.5, 0.25, 1] },
        inputs: {},
      },
    ],
    outputs: { emissive: { node: 0, output: 0 } },
  } as unknown as GraphData
  const text = emission(MaterialGraph.fromJSON(saved))
  assert.match(text, /let v0:vec3f=g\.v\[0\]\.xyz;/)
  // The same text as a parameter of three numbers made today: one program for both.
  const made = material.graph('surface')
  made.output('emissive', made.vectorParameter('tint', [1, 0.5, 0.25]))
  assert.equal(emission(made), text)
})

test('a saved parameter of two numbers read at its rank 0 and masked rg compiles to the text it always did', () => {
  const saved = {
    domain: 'surface',
    nodes: [
      { id: 0, kind: 'vectorParameter', props: { name: 'uv', value: [2, 2] }, inputs: {} },
      {
        id: 1,
        kind: 'componentMask',
        props: { r: true, g: true, b: false, a: false },
        inputs: { input: { node: 0, output: 0 } },
      },
    ],
    outputs: { emissive: { node: 1, output: 0 } },
  } as unknown as GraphData
  const text = emission(MaterialGraph.fromJSON(saved))
  assert.match(text, /^let v0:vec3f=g\.v\[0\]\.xyz;\n let v1:vec2f=v0\.xy;/)
  // The text of the slot read as rgb then cut to rg, as a parameter of three numbers reads it.
  const made = material.graph('surface')
  made.output('emissive', made.componentMask(made.vectorParameter('uv', [2, 2, 0]), 'rg'))
  assert.equal(text, emission(made))
})

test('a parameter of three numbers wired at its rank 5, as an editor wires it, reads its slot whole: its alpha 1', () => {
  const g = material.graph('surface')
  const tint = g.vectorParameter('tint', [1, 0.5, 0.25])
  g.output('emissive', g.addNode('componentMask', { a: true }, { input: { ...tint, output: 5 } }))
  const compiled = compileGraph(g, OPTIONS)
  assert.match(compiled.outputs[0].body, /let v0:f32=g\.v\[0\]\.w;/)
  const values = new ArrayBuffer(compiled.slots.bytes)
  compiled.slots.fill(g, values, 0, () => 0)
  assert.deepEqual([...new Float32Array(values, 0, 4)], [1, 0.5, 0.25, 1])
})
