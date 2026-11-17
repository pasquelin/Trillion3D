// The translucent programs of a session that draws no copy of a model's instances are pinned
// texts, byte for byte, where their graphs read no copy word: the blend module with graphs, the front
// stage, the object shadow, the radiance mark, the transmissive and the water stages, and a graph's
// own block. Each digest was first printed on develop by a one-off run of the same calls (the graphs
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

/** The digests of the same texts, first printed on develop; the front stage's, the object shadow's and the
 *  radiance mark's retaken when the vertex stage they share came to carry the item's rank in its fourth
 *  flat word (`ITEM_WORD`, 13951859de), the layers' motion stage reading its item's motion at it. Every
 *  one but the graphs' blocks retaken (#1598) at the digests the head that merged develop printed —
 *  develop's own changes (55fc919389) beside the branch's: the layers' motion a vertex stage of its own
 *  (`vsMoved`, 076b5b2617), and the view gained the view of the lit image (`BlendView.lightView`) and every
 *  lit layer — the blend's, the transmissive stages', the water's — came to show that view's term in place of
 *  its light (`litViewWgsl.ts`, dda6d53e9f). The water's to retake once more: its reflectance written as the
 *  bytes of an integer target (`waterSpecularBytes`). The six from the module to the water, which
 *  develop still pins at their earlier values: retaken when the engine came to speak its own names
 *  (#1527, e088fd8213), each text built before the rename and renamed by its map being the text the
 *  tree builds now (c8361be5ac); retaken again when the blend view came to carry the front light's
 *  lit word (`BlendView.frontLit`, db4b8fb701), the layer's sampled light read only where the image
 *  packed it (500032ae79). */
const PINNED = {
  module: 'ead593b6e7d925cf4feed8bd237d910fa4ca8006b7be9805f87a797ced7dd3ec',
  front: '0df5bb6c2243c8118660d8546b28bcc933ffce1d8d2a077606b834ee5c52f8a8',
  objectShadow: 'fb321cbccd728ed61cd41653f4e0be4d2ce72afb5fb56a29607bc958a0df6f31',
  radianceMark: '9cb6eae69bc457bb9a3c6c23cc0b74db16b3ea0f89d6d5a794bcc3a4e8292dc5',
  transmission: 'ed648bc9b9c676d088c098d2a38d489787bae3db1be2382ee32e6579fd3a35e5',
  water: 'a17241865a99418b156ee7afc00dbafa1b41051def45c0d482ef6410698ffdfa',
  graphBlocks: '9abf3a06a815279b3c0d93dfa70089148b984621494d9d174267a560e1a77b1c',
}

test('the translucent stages of a session that draws no copy are the pinned texts, its graphs’ too', () => {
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
  assert.deepEqual(digests, PINNED)
})
