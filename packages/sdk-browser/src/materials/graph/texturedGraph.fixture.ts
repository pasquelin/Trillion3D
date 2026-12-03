import './compilerHeld.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Texture as WorldTexture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { isProgram, programOf } from './surfaceProgram.ts'

/** The program of a graph that reads a texture and wires a normal. */
export function textured() {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.channel(graph.textureSample(new WorldTexture()), 'rgb'))
  graph.output('normal', graph.constant(0, 0, 1))
  const program = programOf({ graph })
  if (!isProgram(program)) throw new Error('the graph of the test does not compile')
  return program
}
