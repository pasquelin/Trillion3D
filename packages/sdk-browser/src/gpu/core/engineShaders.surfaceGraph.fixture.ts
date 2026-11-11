import { isProgram, programOf } from '../../materials/graph/surfaceProgram.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'

/** The program of a surface graph that reads two textures, the vertex colour and the camera's vector,
 *  a copy's random number and fade, wires a normal, the lobes and the specular and reads the time:
 *  what the resolve of its class (`shadeShader`'s `graph`) is made of; of an unlit surface (`lit`
 *  false) it compiles its emission alone. */
export function surfaceGraphProgram(lit = true) {
  const g = material.graph('surface')
  const uv = g.panner({ speed: [0.05, 0], coordinate: g.texCoord(0, 4, 4) })
  const read = g.textureSample(new Texture(), { uv })
  g.output('baseColor', g.channel(read, 'rgb'))
  g.output(
    'roughness',
    g.channel(g.textureSample(new Texture(), { mipMode: 'level', mip: 1 }), 'r'),
  )
  g.output('normal', g.constant(0, 0, 1))
  // The vertex colour and the vector to the camera, which a resolve fills (`shadeGraphWgsl.ts`).
  const tint = g.channel(g.vertexColor(), 'rgb')
  const copy = g.add(g.perInstanceRandom(), g.perInstanceFadeAmount())
  const glow = g.multiply(g.multiply(g.constant(1, 0.5, 0.25), g.sine(g.time(), 2)), tint)
  g.output('emissive', g.multiply(glow, copy))
  g.output('anisotropy', g.constant(-0.5))
  g.output('tangent', g.constant(0, 1, 0))
  g.output('clearCoat', g.constant(1))
  g.output('specular', g.multiply(g.constant(0.8), g.componentMask(g.cameraVector(), 'b')))
  const program = programOf({ graph: g, lit })
  if (!isProgram(program)) throw new Error('the surface graph fixture does not compile')
  return program.compiled
}
