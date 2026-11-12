// A vector parameter's width in its program: four numbers masked 'ba' read the third and fourth of
// its slot, a saved graph's float3 read of four numbers compiles to the text it always did, and a
// wire past the numbers a parameter holds — made by its rank, as an editor or a saved graph makes
// it — is refused by the compile, naming the parameter.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { GraphData } from '../../../../sdk-core/src/world/material/graph/graph.ts'
import { COLOR_SAMPLE_WGSL } from '../virtual/wgsl.ts'
import { compileGraph, type CompileOptions } from './compile.ts'
import { GraphCheck } from './graphCheck.ts'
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

test('a wire past the numbers a parameter holds, made by its rank, is refused by the compile naming the parameter', () => {
  const g = material.graph('surface')
  const tint = g.vectorParameter('tint', [1, 0.5, 0.25])
  // Its fourth and its four, by rank: what a page or an editor wiring outputs by number makes.
  g.output('emissive', g.appendVector(g.channel(tint, 'rg'), { node: tint.node, output: 4 }))
  assert.throws(
    () => compileGraph(g, OPTIONS),
    (error: unknown) =>
      error instanceof EngineError &&
      error.code === 'INVALID_MATERIAL' &&
      error.details.node === tint.node &&
      /Not enough components in float3 for component mask a$/.test(error.message),
  )
  const check = new GraphCheck()
  const h = material.graph('surface')
  const glow = h.vectorParameter('glow', [1, 0.5, 0.25])
  h.output('emissive', { node: glow.node, output: 5 })
  compileGraph(h, { ...OPTIONS, check })
  assert.deepEqual(check.problems, [
    {
      node: glow.node,
      output: 'emissive',
      message: 'Material graph: Not enough components in float3 for component mask rgba',
    },
  ])
})
