// What a copy of a model's instances gives a graph (the reference's `PerInstanceRandom` and
// `PerInstanceFadeAmount`): read from the context a pass fills from the drawn cluster's record, the
// fade held as the share it took away so that a context naming no copy leaves all of it; a constant
// in a domain no copy draws; and refused where a raster evaluates it, which knows no record.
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
import { INSTANCE_FADE_WGSL } from './program.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { toHalf } from '../../../../math/src/float/half.ts'

test('a surface reads the copy’s random number and the share its fade leaves from its context', () => {
  const random = body((g) => g.perInstanceRandom())
  assert.match(random, /ctx\.instanceRandom/)
  const fade = body((g) => g.perInstanceFadeAmount())
  assert.match(fade, /\(1\.0-ctx\.instanceFadeOut\)/, 'zero taken away where no copy is named')
  const g = material.graph('surface')
  g.output('baseColor', g.multiply(g.constant(1, 1, 1), g.perInstanceRandom()))
  const compiled = compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'neighbours' })
  assert.equal(compiled.uses.instance, true, 'what the shade pass fills it for')
  const plain = material.graph('surface')
  plain.output('baseColor', plain.constant(1, 0, 0))
  assert.equal(compileGraph(plain, { sample: COLOR_SAMPLE_WGSL }).uses.instance, false)
})

test('a domain no copy draws reads the absent values: no random number, all of it left', () => {
  for (const domain of ['deferredDecal', 'postProcess', 'volume', 'lightFunction'] as const) {
    const g = material.graph(domain)
    g.output('emissive', g.appendVector(g.perInstanceRandom(), g.perInstanceFadeAmount()))
    const compiled = compileGraph(g, { sample: COLOR_SAMPLE_WGSL })
    assert.equal(compiled.uses.instance, false, domain)
    assert.doesNotMatch(compiled.outputs[0].body, /instance/, domain)
  }
})

test('a mask that reads a copy’s values is refused, named, its surface drawn whole', () => {
  takeGraphRefusals()
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 1, 1))
  g.output('opacityMask', g.perInstanceFadeAmount())
  const program = programOf({ graph: g, lit: true })
  assert.ok(isProgram(program))
  assert.equal(maskOf(program), undefined)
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
