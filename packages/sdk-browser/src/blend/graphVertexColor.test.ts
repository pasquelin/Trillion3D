// The vertex colour in the transparent pass: an item that wears a graph carries it alone in its
// colour lane, its graph reads it there, and nothing else of the item is tinted by it; a module
// without graphs is the one it was.
import '../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { blendShader } from './shader.ts'
import { blendVertexWgsl } from './vertexWgsl.ts'
import { shaderRun } from '../materials/texture/shaderRun.fixture.ts'
import { isProgram, programOf } from '../materials/graph/surfaceProgram.ts'

/** The transparent program of a graph that tints its colour by the vertex colour. */
function tintedProgram() {
  const g = material.graph('surface')
  g.output('baseColor', g.channel(g.vertexColor(), 'rgb'))
  g.output('opacity', g.channel(g.vertexColor(), 'a'))
  const made = programOf({ graph: g, transparent: true }, 'blend')
  assert.ok(isProgram(made))
  return made
}

test('a graph item’s colour lane is its vertex colour alone, a module without graphs the one it was', () => {
  const graphs = wgslModule(blendVertexWgsl(false, undefined, undefined, undefined, true))
  assert.match(
    graphs,
    /out\.color=select\(vec4f\(select\(m\.baseColor,vec3f\(0\.0\),shadingUnlitOfModel\(m\.model\)\),m\.opacity\),vec4f\(1\.0\),m\.graph!=0u\);/,
  )
  // The vertex's colour multiplies the lane after, white for a graph item where its row has none.
  assert.match(graphs, /out\.color\*=pageColor\(page,h,v\);/)
  assert.doesNotMatch(wgslModule(blendVertexWgsl(false)), /m\.graph/)
})

test('the graph reads the colour lane, and a graph item’s base and opacity are its graph’s, untinted', () => {
  const text = blendShader({}, { graphs: [tintedProgram()] })
  assert.match(text, /ctx\.vertexColor=in\.color;/)
  // The item whose material word names a graph (7) is not tinted; another (3) is, by its lane.
  const run = shaderRun<{
    blendAlpha(input: object, base: number[]): number
    blendTint(input: object): number[]
  }>(text, ['blendAlpha', 'blendTint'], { materialGraphOf: (word: number) => (word === 7 ? 9 : 0) })
  const fragment = (material: number) => ({ color: [0.5, 0.25, 1, 0.5], words: [0, 0, material] })
  assert.deepEqual(run.blendTint(fragment(7)), [1, 1, 1, 1])
  assert.deepEqual(run.blendTint(fragment(3)), [0.5, 0.25, 1, 0.5])
  assert.equal(run.blendAlpha(fragment(7), [1, 1, 1, 0.8]), 0.8)
  assert.equal(run.blendAlpha(fragment(3), [1, 1, 1, 0.8]), 0.4)
  // A module without graphs reads the lane as it is.
  assert.match(
    blendShader({}),
    /fn blendAlpha\(in:VSOut,base:vec4f\)->f32\{return base\.w\*in\.color\.w;\}/,
  )
})
