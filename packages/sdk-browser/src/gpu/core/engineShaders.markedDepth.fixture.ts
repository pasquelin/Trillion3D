// The marked depth's WGSL text of `ENGINE_SHADERS`: the emission of the depth and stencil from the visibility of the objects that ask for them.
import { MARKED_DEPTH_EMIT_WGSL } from '../../visibility/markedDepth/markedDepthWgsl.ts'

export const MARKED_DEPTH_SHADERS: Record<string, string> = {
  MARKED_DEPTH_EMIT: MARKED_DEPTH_EMIT_WGSL,
}
