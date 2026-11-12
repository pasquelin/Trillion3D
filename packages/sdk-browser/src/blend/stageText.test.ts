// The translucent programs of a session that draws no copy of a model's instances are develop's
// texts, byte for byte, where their graphs read no copy word: the blend module with graphs, the front
// stage, the object shadow, the radiance mark, the transmissive and the water stages, and a graph's
// own block. Each digest is develop's, printed there by a one-off run of the same calls (the graphs
// built the same way); a deliberate change of one of these texts takes a new digest. The module
// without graphs is pinned beside, in `programText.test.ts`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { wgslModule } from '../../../math/src/wgsl/assemble.ts'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { isProgram, programOf } from '../materials/graph/surfaceProgram.ts'
import { blendShader } from './shader.ts'
import { blendFrontShader } from './frontStageWgsl.ts'
import { blendObjectShadowShader } from './objectShadow/objectShadowWgsl.ts'
import { blendRadianceMarkShader } from './radianceMarkWgsl.ts'
import { transmitWgsl } from './transmission/transmitWgsl.ts'
import { waterWgsl } from './water/waterStageWgsl.ts'

/** One digest of `texts`, each closed by a zero. */
const digest = (texts: string[]) => {
  const hash = createHash('sha256')
  for (const text of texts) hash.update(text).update('\0')
  return hash.digest('hex')
}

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

/** The program of a single-layer water's graph: a colour and the scattering of its volume. */
function water() {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(0.1, 0.3, 0.5))
  g.output('scatteringCoefficients', g.constant(0.01, 0.02, 0.03))
  const program = programOf({ graph: g, transparent: true })
  if (!isProgram(program)) throw new Error('the water graph does not compile')
  return program
}

/** Develop's digests of the same texts, printed there. */
const DEVELOP = {
  module: '4364cf1a67625eba5bca8e95b9904b617768c87f84c8267371210b5a6da06367',
  front: 'f3120c3213217b7550ddf5291d487c960afa2f3beb23a1727470e7d35ce1b0e1',
  objectShadow: '8227f83e9619fb4f23899f89cca63c781a6c7a2997bb2d44ee133a8afe950030',
  radianceMark: '2ad15f78d9209e2eaec9173068160ceb7f775a357f19a09ff42a25edeee4316a',
  transmission: 'c849d83a86d69f08686e7675b6b2df2460f2b62195ecab611f2c1507eda49544',
  water: '1bf5993725ba8ee03d85e87a509481bd40ee8be0c2b73f4c32aa3dbd139a3e6e',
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
    Object.entries(texts).map(([name, list]) => [name, digest(list)]),
  )
  assert.deepEqual(digests, DEVELOP)
})
