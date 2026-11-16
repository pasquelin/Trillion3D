// The translucent programs of a session that draws no copy of a model's instances are develop's
// texts, byte for byte, where their graphs read no copy word: the blend module with graphs, the front
// stage, the object shadow, the radiance mark, the transmissive and the water stages, and a graph's
// own block. Each digest is develop's, printed there by a one-off run of the same calls (the graphs
// built the same way); a deliberate change of one of these texts takes a new digest. The module
// without graphs is pinned beside, in `programText.test.ts`.
import '../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { textsDigest } from '../gpu/core/textsDigest.fixture.ts'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf } from '../materials/graph/surfaceProgram.ts'
import { blendShader } from './shader.ts'
import { blendFrontShader } from './frontStageWgsl.ts'
import { blendObjectShadowShader } from './objectShadow/objectShadowWgsl.ts'
import { blendRadianceMarkShader } from './radianceMarkWgsl.ts'
import { transmitWgsl } from './transmission/transmitWgsl.ts'
import { waterWgsl } from '../modules/water/stage/engine.ts'

/** The program of a translucent graph that reads no copy: a colour, an opacity by the time and a
 *  normal. */
function translucent() {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(0.2, 0.4, 0.6))
  g.output('opacity', g.multiply(g.constant(0.5), g.sine(g.time(), 2)))
  g.output('normal', g.constant(0, 0, 1))
  const program = programOf({ graph: g, transparent: true })
  if (!isProgram(program)) throw new Error('the translucent graph does not compile')
  return program
}

/** The program of a thin water's graph: a colour and the scattering of its volume. */
function water() {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(0.1, 0.3, 0.5))
  g.output('scatteringCoefficients', g.constant(0.01, 0.02, 0.03))
  const program = programOf({ graph: g, transparent: true })
  if (!isProgram(program)) throw new Error('the water graph does not compile')
  return program
}

/** Develop's digests of the same texts, printed there; the front stage's, the object shadow's and the
 *  radiance mark's retaken when the vertex stage they share came to carry the item's rank in its fourth
 *  flat word (`ITEM_WORD`, 13951859de), the layers' motion stage reading its item's motion at it. Every
 *  one but the graphs' blocks retaken (#1598) at the digests the head that merged develop printed —
 *  develop's own changes (55fc919389) beside the branch's: the layers' motion a vertex stage of its own
 *  (`vsMoved`, 076b5b2617), and the view gained the view of the lit image (`BlendView.lightView`) and every
 *  lit layer — the blend's, the transmissive stages', the water's — came to show that view's term in place of
 *  its light (`litViewWgsl.ts`, dda6d53e9f). The water's to retake once more: its reflectance written as the
 *  bytes of an integer target (`waterSpecularBytes`). */
const DEVELOP = {
  module: '7813e0d7b6e58b7f160e37be4421045062d92afeee3dbee55f16fcb6a22201d6',
  front: '68333506eb093fe7d01e59aa594b1b7213561a85c80f39088f72634b5c0e7fd9',
  objectShadow: 'ff584da6a83ad44ce459e94d66527a33096a89a0b60c26e6bff4feba745f31f8',
  radianceMark: 'd43e03212970c0a086233b76456c93dc8d61b69148e2d227f4dff3334e98d773',
  transmission: 'e6049fbad6651296cfb6d8b7bfdde61011c938a4d37680c75fa6a4d25a8b0355',
  water: 'e75fc4f40ab02840f21af7a4d6f503243ba95e932571f4f23a796dde35b34404',
  graphBlocks: '9abf3a06a815279b3c0d93dfa70089148b984621494d9d174267a560e1a77b1c',
}

test('the translucent stages of a session that draws no copy are develop’s texts, its graphs’ too', () => {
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
  const digests = Object.fromEntries(
    Object.entries(texts).map(([name, list]) => [name, textsDigest(list)]),
  )
  assert.deepEqual(digests, DEVELOP)
})
