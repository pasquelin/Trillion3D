// What a copy of a model's instances gives a graph: read from the context a pass fills from the drawn cluster's record, the
// fade held as the share it took away so that a context naming no copy leaves all of it; a constant
// in a domain no copy draws; and a raster's mask reads it from the record of the cluster it draws.
import './compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { body } from './graphBody.fixture.ts'
import { programOf, isProgram } from './surfaceProgram.ts'
import { maskOf } from './maskProgram.ts'
import { takeGraphRefusals } from './kept.ts'
import { compileGraph } from './compile.ts'
import { COLOR_SAMPLE_WGSL } from '../virtual/wgsl.ts'
import { shaderRun } from '../texture/shaderRun.fixture.ts'

/** How a surface's graph is compiled for its shading. */
const OPTIONS = { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' } as const
import {
  GRAPH_INSTANCE_WGSL,
  INSTANCE_FADE_WGSL,
  instanceContext,
  recordCopy,
} from './instanceWgsl.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { toHalf } from '../../../../math/src/float/half.ts'
import { PAGE_INFO_COPY_STRUCT_WGSL } from '../../visibility/shader/pageWgsl.ts'
import { Mat } from '../texture/shaderRunMatrix.fixture.ts'

test('a surface reads the copy’s random number and the share its fade leaves from its context', () => {
  const random = body((g) => g.perInstanceRandom())
  assert.match(random, /mgInstance\.x/)
  const fade = body((g) => g.perInstanceFadeAmount())
  assert.match(fade, /\(1\.0-mgInstance\.y\)/, 'zero taken away where no copy is named')
  const g = material.graph('surface')
  g.output('baseColor', g.multiply(g.constant(1, 1, 1), g.perInstanceRandom()))
  const compiled = compileGraph(g, OPTIONS)
  assert.equal(compiled.uses.instance, true, 'what the shade pass fills it for')
  const plain = material.graph('surface')
  plain.output('baseColor', plain.constant(1, 0, 0))
  assert.equal(compileGraph(plain, OPTIONS).uses.instance, false)
})

test('a domain no copy draws reads the absent values: no random number, all of it left', () => {
  for (const domain of ['deferredDecal', 'postProcess', 'volume', 'lightPattern'] as const) {
    const g = material.graph(domain)
    g.output('emissive', g.appendVector(g.perInstanceRandom(), g.perInstanceFadeAmount()))
    const compiled = compileGraph(g, OPTIONS)
    assert.equal(compiled.uses.instance, false, domain)
    assert.doesNotMatch(compiled.outputs[0].body, /instance/, domain)
  }
})

test('a mask that reads a copy’s values is a raster’s, as masked foliage fades; a camera still refused', () => {
  takeGraphRefusals()
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 1, 1))
  g.output('opacityMask', g.perInstanceFadeAmount())
  const program = programOf({ graph: g, lit: true })
  assert.ok(isProgram(program))
  assert.equal(maskOf(program)?.uses.instance, true, 'what the cutout test fills it for')
  assert.deepEqual(takeGraphRefusals(), [])
  const camera = material.graph('surface')
  camera.output('baseColor', camera.constant(1, 1, 1))
  camera.output('opacityMask', camera.componentMask(camera.cameraPosition(), 'r'))
  const refused = programOf({ graph: camera, lit: true })
  assert.ok(isProgram(refused))
  assert.equal(maskOf(refused), undefined)
  assert.match(
    takeGraphRefusals().join('\n'),
    /no world position, camera, normal, vertex colour or instance/,
  )
})

test('the fade takes away nothing before its start, all of it past its end, and nothing with none', () => {
  const run = shaderRun<{ mgInstanceFadeOut(fade: number, at: number[], eye: number[]): number }>(
    wgslModule(INSTANCE_FADE_WGSL),
    ['mgInstanceFadeOut'],
    {},
  )
  // A copy at the origin, its fade from 40 to 60 m (`fadeStart` 40, `fadeScale` 1/20).
  const fade = (toHalf(40) | (toHalf(1 / 20) << 16)) >>> 0
  const at = (metres: number) => run.mgInstanceFadeOut(fade, [0, 0, 0], [metres, 0, 0])
  assert.equal(at(30), 0, 'nearer than its start')
  assert.ok(Math.abs(at(50) - 0.5) < 1e-3, 'half way')
  assert.equal(at(70), 1, 'past its end')
  assert.equal(run.mgInstanceFadeOut(0, [0, 0, 0], [5000, 0, 0]), 0, 'a copy with no fade')
})

test('the resolve and the offset read a copy’s fade to the centre of its bounds, placed by its world', () => {
  // The statements the opaque resolve and the offset fill a graph's context with (`instanceContext`).
  const run = shaderRun<{ copyOf(page: object, eye: number[]): number[] }>(
    wgslModule(
      wgslBlock(
        'COPY_CONTEXT_RUN',
        [PAGE_INFO_COPY_STRUCT_WGSL, GRAPH_INSTANCE_WGSL, INSTANCE_FADE_WGSL],
        `fn copyOf(page:PageInfo,eye:vec3f)->vec2f{
${instanceContext(recordCopy('page', 'page.world', 'eye'))} return mgInstance;
}`,
      ),
    ),
    ['copyOf'],
    {},
  )
  // Bounds centred 2 m up in a copy placed 100 m along x, fading from 40 to 60 m.
  const page = {
    random: 0.375,
    fade: (toHalf(40) | (toHalf(1 / 20) << 16)) >>> 0,
    world: new Mat([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 100, 0, 0, 1]),
    wpoCentre: [0, 2, 0],
  }
  const [random, fadeOut] = run.copyOf(page, [150, 2, 0])
  assert.equal(random, 0.375)
  assert.ok(Math.abs(fadeOut! - 0.5) < 1e-3, `half way, 50 m from the centre: ${fadeOut}`)
  assert.equal(run.copyOf(page, [130, 2, 0])[1], 0, 'nearer than its start')
})

test('the view’s focal length is a camera’s: a mask and a vertex’s offset refuse it', () => {
  takeGraphRefusals()
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 1, 1))
  g.output('opacityMask', g.divide(g.viewFocal(), 1000))
  const program = programOf({ graph: g, lit: true })
  assert.ok(isProgram(program))
  assert.equal(maskOf(program), undefined, 'a raster reads no view')
  assert.match(
    takeGraphRefusals().join('\n'),
    /no world position, camera, normal, vertex colour or instance/,
  )
  // A vertex is placed once for every view, the shadow maps' among them.
  const placed = material.graph('surface')
  placed.output(
    'worldPositionOffset',
    placed.appendVector(placed.viewFocal(), placed.constant(0, 0)),
  )
  assert.throws(
    () => compileGraph(placed, OPTIONS),
    /viewFocal used for the worldPositionOffset output/,
  )
})
