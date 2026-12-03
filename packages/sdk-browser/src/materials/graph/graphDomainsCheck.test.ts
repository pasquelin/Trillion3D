// The check and the cost of a graph under the blends the transparent pass draws beside `'blend'`
// and in the decal domain: each read as the pass that draws it compiles it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { COLOR_SAMPLE_WGSL } from '../virtual/wgsl.ts'
import { compileGraph } from './compile.ts'
import { checkGraph, costOfGraph } from './graphCode.ts'
import { graphCost } from './graphCost.ts'

/** A graph of `domain` whose node 2 is a type error wired into `output`. */
function wrongInto(domain: 'surface' | 'deferredDecal', output: 'baseColor' | 'normal') {
  const g = material.graph(domain)
  g.output(output, g.add(g.constant(1, 2, 3), g.constant(1, 2)))
  return g
}

test('a holdout reads its opacity alone, a composited surface what a blended one reads', () => {
  const colour = wrongInto('surface', 'baseColor')
  assert.deepEqual(checkGraph(colour, { blend: 'alphaHoldout' }), [], 'a holdout adds no colour')
  assert.equal(checkGraph(colour, { blend: 'alphaComposite' })[0]?.node, 2)
  const painted = material.graph('surface')
  painted.output('opacity', painted.channel(painted.vertexColor(), 'a'))
  for (const blend of ['alphaComposite', 'alphaHoldout'] as const)
    assert.deepEqual(checkGraph(painted, { blend }), [], `${blend}: drawn with the vertex colour`)
  assert.deepEqual(costOfGraph(painted, { blend: 'alphaHoldout' }).pixel.outputs, ['opacity'])
  // The transparent pass reads the refraction; the opaque one does not.
  const bent = material.graph('surface')
  bent.output(
    'refraction',
    bent.componentMask(bent.add(bent.constant(1, 2, 3), bent.constant(1, 2)), 'r'),
  )
  assert.deepEqual(checkGraph(bent, {}), [])
  assert.equal(checkGraph(bent, { blend: 'alphaComposite' }).length, 1)
})

test('a decal is checked as its pass reads it: no normal where it composites', () => {
  const normal = wrongInto('deferredDecal', 'normal')
  assert.equal(checkGraph(normal, {})[0]?.node, 2, 'read under the normal blend by default')
  assert.deepEqual(checkGraph(normal, { blend: 'alphaComposite' }), [])
})

test('a decal is costed as its pass compiles it, its footprints from the screen', () => {
  const g = material.graph('deferredDecal')
  // A tiled coordinate: its footprint costs the tiling again at the pixels beside, not on screen.
  const read = g.textureSample(new Texture(), { uv: g.texCoord(0, 2, 2) })
  g.output('baseColor', g.channel(read, 'rgb'))
  const pass = compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'screen', blend: 'blend' })
  assert.deepEqual(costOfGraph(g, {}), graphCost(pass))
  const beside = compileGraph(g, {
    sample: COLOR_SAMPLE_WGSL,
    derivatives: 'neighbours',
    blend: 'blend',
  })
  assert.notDeepEqual(graphCost(beside), graphCost(pass), 'the two footprints cost apart')
})
