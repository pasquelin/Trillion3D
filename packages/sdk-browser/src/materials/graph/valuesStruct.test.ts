// A module that holds a material's program declares the program's values (`GRAPH_VALUES_DECL`),
// which no other text of the engine does: what its pipelines go by (`pipelineCache.ts`).
import './compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf } from './surfaceProgram.ts'
import { blendShader } from '../../blend/shader.ts'
import { GRAPH_VALUES_DECL } from './valuesStruct.ts'
import { rasterValues } from './outputProgram.ts'

test('the transparent pass’s module declares its graphs’ values, and none without a graph', () => {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.constant(1, 0, 0))
  graph.output('opacity', graph.constant(0.5))
  const program = programOf({ graph, transparent: true })
  assert.ok(isProgram(program))
  assert.ok(blendShader({ lobeless: false }, { graphs: [program] }).includes(GRAPH_VALUES_DECL))
  assert.ok(!blendShader({ lobeless: false }, { graphs: [] }).includes(GRAPH_VALUES_DECL))
})

test('a graph’s program and the values a raster of it declares both hold the mark', () => {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.channel(graph.vectorParameter('tint', [1, 1, 1, 1]), 'rgb'))
  const program = programOf({ graph })
  assert.ok(isProgram(program))
  // The two blocks every module of a graph's code declares its values by (`programBlock`,
  // `valuesBlock`): the resolve's and the transparent pass's, the rasters' masks and offsets.
  assert.ok(program.compiled.wgsl.text.includes(GRAPH_VALUES_DECL))
  assert.ok(rasterValues(program.compiled, '_cut').wgsl.text.includes(GRAPH_VALUES_DECL))
})
