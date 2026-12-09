// The translucent programs of a session that draws no copy of a model's instances pay nothing for
// them, where their graphs read no copy word: the blend module with graphs, the front stage, the
// object shadow, the radiance mark, the transmissive and the water stages, and a graph's own block
// read no copy (`assertNoCopyWords`, over `BLEND_COPY_DECLARATIONS`), each record and door proven
// named by a program of a session that draws copies (`copyShaders`). The module without graphs is
// proven beside, in `programText.test.ts`.
import '../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf } from '../materials/graph/surfaceProgram.ts'
import { blendShader } from './shader.ts'
import { blendFrontShader } from './frontStageWgsl.ts'
import { blendObjectShadowShader } from './objectShadow/objectShadowWgsl.ts'
import { blendRadianceMarkShader } from './radianceMarkWgsl.ts'
import { transmitWgsl } from './transmission/transmitWgsl.ts'
import { waterWgsl } from '../modules/water/stage/engine.ts'
import { copyShaders } from '../gpu/core/engineShaders.copies.fixture.ts'
import { assertNoCopyWords } from '../gpu/core/copyWords.fixture.ts'
import { BLEND_COPY_DECLARATIONS } from './copyLane.fixture.ts'
import type { MaterialGraph } from '../../../sdk-core/src/world/material/graph/api.ts'

/** The program of the translucent graph `g`, the `what` graph. */
function compiled(g: MaterialGraph, what: string) {
  const program = programOf({ graph: g, transparent: true })
  if (!isProgram(program)) throw new Error(`the ${what} graph does not compile`)
  return program
}

/** The program of a translucent graph that reads no copy: a colour, an opacity by the time and a
 *  normal. */
function translucent() {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(0.2, 0.4, 0.6))
  g.output('opacity', g.multiply(g.constant(0.5), g.sine(g.time(), 2)))
  g.output('normal', g.constant(0, 0, 1))
  return compiled(g, 'translucent')
}

/** The program of a thin water's graph: a colour and the scattering of its volume. */
function water() {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(0.1, 0.3, 0.5))
  g.output('scatteringCoefficients', g.constant(0.01, 0.02, 0.03))
  return compiled(g, 'water')
}

test('the translucent stages of a session that draws no copy name no word of a copy, its graphs’ neither', () => {
  const own = translucent(),
    body = water()
  const graphs = [own],
    waters = [body]
  const texts = {
    module: [
      blendShader({}, { graphs }),
      blendShader({ lobeless: true }, { graphs }),
      blendShader({}, { oit: true, graphs }),
    ],
    front: [
      blendFrontShader(0),
      blendFrontShader(1),
      blendFrontShader(2),
      blendFrontShader(3),
      blendFrontShader(2, undefined, graphs),
      blendFrontShader(0, undefined, graphs),
      blendFrontShader(2, undefined, [], undefined, true),
    ],
    objectShadow: [
      blendObjectShadowShader(),
      blendObjectShadowShader(undefined, graphs),
      blendObjectShadowShader(undefined, waters, undefined, true),
    ],
    radianceMark: [blendRadianceMarkShader(), blendRadianceMarkShader(undefined, graphs)],
    transmission: [
      blendShader({}, { stage: transmitWgsl({}, false) }),
      blendShader({}, { stage: transmitWgsl({}, true), dual: true }),
      blendShader({}, { stage: transmitWgsl({}, false, graphs), graphs }),
    ],
    water: [
      blendShader({}, { water: waterWgsl({}) }),
      blendShader({}, { water: waterWgsl({}, waters), graphs: waters }),
    ],
    graphBlocks: [wgslModule(own.compiled.wgsl), wgslModule(body.compiled.wgsl)],
  }
  assertNoCopyWords(texts, Object.values(copyShaders()), BLEND_COPY_DECLARATIONS)
})
