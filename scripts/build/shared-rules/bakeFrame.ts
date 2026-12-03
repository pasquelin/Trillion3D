// The frame the HLOD bake bends a source's normal map in, written once in the engine's WGSL
// (`packages/sdk-browser/src/materials/texture/mapFrameWgsl.ts`'s `uvCotangentFrame`, over
// `geometry/cluster/cotangentFrameWgsl.ts`'s `cotangentFrame`) and printed whole, its declarations
// assembled as the engine's programs assemble them, into the bake's shaders
// (`../generate-shared-rules.ts`): an atlas reads a source's normal map in the frame the engine
// bends it in, its UV transform turning the frame alike, and writes the merged mesh's normals in
// the frame the engine rebuilds for it.
import { wgslModule } from '../../../packages/math/src/wgsl/assemble.ts'
import { UV_COTANGENT_FRAME_WGSL } from '../../../packages/sdk-browser/src/materials/texture/mapFrameWgsl.ts'
import { header } from './statements.ts'

const SOURCES = [
  'packages/sdk-browser/src/materials/texture/mapFrameWgsl.ts',
  'packages/sdk-browser/src/geometry/cluster/cotangentFrameWgsl.ts',
]

/** The bake's frame, `hlod/flatten/bake/gpu/frame.wgsl`. */
export const bakeFrameWgsl = () =>
  `${header(SOURCES, '//')}\n\n${wgslModule(UV_COTANGENT_FRAME_WGSL).trim()}\n`
