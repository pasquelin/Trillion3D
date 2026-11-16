// The programs a translucent surface's graph compiles to, for the transparent pass's program text tests.
import '../materials/graph/compilerHeld.fixture.ts'
import assert from 'node:assert/strict'
import { material } from '../../../sdk-core/src/world/material/index.ts'
import { Texture as WorldTexture } from '../../../sdk-core/src/world/texture/texture.ts'
import { isProgram, programOf } from '../materials/graph/surfaceProgram.ts'

/** The program a translucent surface's graph compiles to for the transparent pass. */
export function translucentProgram() {
  const graph = material.graph('surface')
  const read = graph.textureSample(new WorldTexture(), { uv: graph.texCoord(1) })
  graph.output('baseColor', graph.channel(read, 'rgb'))
  graph.output('opacity', graph.channel(read, 'a'))
  graph.output('normal', graph.constant(0, 0, 1))
  const program = programOf({ graph, transparent: true })
  assert.ok(isProgram(program), 'the graph compiles')
  return program
}

/** The program a translucent surface's graph compiles to when it picks its shading model per pixel. */
export function modelProgram(model: number) {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.constant(0.8, 0.5, 0.2))
  graph.output('emissive', graph.constant(0.3, 0.2, 0.1))
  graph.output('opacity', graph.constant(0.5))
  graph.output('shadingModel', graph.constant(model))
  const program = programOf({ graph, transparent: true })
  assert.ok(isProgram(program), 'the graph compiles')
  return program
}
