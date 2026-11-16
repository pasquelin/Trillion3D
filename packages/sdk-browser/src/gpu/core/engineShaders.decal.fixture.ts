// The decals' WGSL text of `ENGINE_SHADERS`: the program of a plain decal, laid by its opacity and
// premultiplied, and the program of a graph that reads a texture across the box, the world
// position, the time and a parameter, and wires every output a decal writes.
import '../../materials/graph/compilerHeld.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { decalProgramOf, type DecalProgram } from '../../modules/decals/kit.fixture.ts'

function graphModule() {
  const g = material.graph('deferredDecal')
  const read = g.textureSample(new Texture(), { uv: g.texCoord(0) })
  const tint = g.vectorParameter('tint', [1, 0.5, 0.25, 1])
  const wave = g.sine(g.add(g.time(), g.componentMask(g.worldPosition(), 'r')), 2)
  g.output('baseColor', g.multiply(g.channel(read, 'rgb'), g.channel(tint, 'rgb')))
  g.output('opacity', g.multiply(g.channel(read, 'a'), wave))
  g.output('metallic', g.constant(1))
  g.output('roughness', g.constant(0.25))
  g.output('normal', g.constant(0, 0, 1))
  g.output('emissive', g.channel(tint, 'rgb'))
  return (decalProgramOf({ graph: g, blend: 'normal' }) as DecalProgram).wgsl
}

export const DECAL_SHADERS: Record<string, string> = {
  DECAL_PLAIN: (decalProgramOf({ blend: 'normal' }) as DecalProgram).wgsl,
  DECAL_COMPOSITE: (decalProgramOf({ blend: 'alphaComposite' }) as DecalProgram).wgsl,
  DECAL_GRAPH: graphModule(),
}
