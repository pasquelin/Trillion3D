// The graph previews' WGSL text of `ENGINE_SHADERS`: the program `previewProgram` builds for a
// node of a graph that reads a texture, the time and a parameter, which `previewRun.ts` compiles.
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { previewProgram } from '../../materials/graph/preview/previewProgram.ts'

function previewModule() {
  const g = material.graph('surface')
  const read = g.textureSample(new Texture(), { uv: g.texCoord(0, 2, 2) })
  const tint = g.vectorParameter('tint', [1, 0.5, 0.25, 1])
  const wave = g.sine(g.time(), 2)
  return previewProgram(
    g,
    g.multiply(g.channel(read, 'rgb'), g.multiply(g.channel(tint, 'rgb'), wave)),
  ).code
}

export const PREVIEW_SHADERS: Record<string, string> = {
  GRAPH_PREVIEW: previewModule(),
}
