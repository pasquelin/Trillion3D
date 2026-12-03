// What a surface's blending makes of its graph's program, what the decal domain's points have, and
// the vertex colour every surface pass carries.
import './compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { Blending } from '../../../../sdk-core/src/world/constants/index.ts'
import { compileGraph } from './compile.ts'
import { isProgram, programOf, type ProgramKind } from './surfaceProgram.ts'
import { COLOR_SAMPLE_WGSL } from '../virtual/wgsl.ts'

/** A graph wiring a colour, an emission and an opacity, each read from the first texture set. */
function wired() {
  const g = material.graph('surface')
  const u = g.componentMask(g.texCoord(0), 'r')
  g.output('baseColor', g.appendVector(g.appendVector(u, u), u))
  g.output('emissive', g.appendVector(g.appendVector(u, u), u))
  g.output('opacity', u)
  return g
}

const functions = (blending: Blending, kind: ProgramKind = 'blend', graph = wired()) => {
  const made = programOf({ graph, transparent: true, blending }, kind)
  assert.ok(isProgram(made), 'the program compiles')
  return Object.keys(made.compiled.functions).sort()
}

test('a surface that holds out computes its opacity alone, a premultiplied one what a blended one does', () => {
  assert.deepEqual(functions('alphaHoldout'), ['opacity'])
  assert.deepEqual(functions('alphaComposite'), functions('normal'))
  assert.deepEqual(functions('normal'), ['baseColor', 'emissive', 'opacity'])
})

test('the transparent pass and the resolve carry the vertex colour a graph reads', () => {
  const g = material.graph('surface')
  g.output('baseColor', g.channel(g.vertexColor(), 'rgb'))
  for (const kind of ['blend', 'resolve'] as const) {
    const made = programOf({ graph: g, transparent: kind === 'blend' }, kind)
    assert.ok(isProgram(made) && made.compiled.uses.colour, `${kind} carries it`)
  }
})

test('a decal’s point has a world position, a camera and its box’s centre, no vertex', () => {
  const compile = (build: (g: ReturnType<typeof material.graph>) => void) => {
    const g = material.graph('deferredDecal')
    build(g)
    return () => compileGraph(g, { sample: COLOR_SAMPLE_WGSL, derivatives: 'screen' })
  }
  const placed = compile((g) =>
    g.output('baseColor', g.add(g.worldPosition(), g.objectPosition())),
  )()
  assert.ok(placed.uses.position && placed.functions.baseColor)
  for (const node of ['vertexNormal', 'pixelNormal', 'vertexColor'] as const)
    assert.throws(
      compile((g) =>
        g.output(
          'emissive',
          node === 'vertexColor' ? g.channel(g.vertexColor(), 'rgb') : g[node](),
        ),
      ),
      new RegExp(`${node} has no value in the deferredDecal domain`),
    )
  // A decal premultiplied writes no normal: its normal is not compiled.
  const g = material.graph('deferredDecal')
  g.output('normal', g.constant(0, 0, 1))
  g.output('opacity', g.constant(0.5))
  const composite = compileGraph(g, {
    sample: COLOR_SAMPLE_WGSL,
    derivatives: 'screen',
    blend: 'alphaComposite',
  })
  assert.deepEqual(Object.keys(composite.functions), ['opacity'])
})
