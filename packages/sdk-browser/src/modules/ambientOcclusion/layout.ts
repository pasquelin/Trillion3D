import { fieldLayout } from '../../gpu/core/fieldLayout.ts'

/**
 * Distances are in centimetres, the unit the search works in.
 */
export const AO_PARAMS = fieldLayout('AoParams', [
  ['shape', 'vec4f'],
  ['reach', 'vec4f'],
  ['fade', 'vec4f'],
  ['lens', 'vec4f'],
  ['rects', 'vec4f'],
  ['low', 'vec4f'],
  ['upper', 'vec4f'],
  ['noise', 'vec4f'],
  ['right', 'vec4f'],
  ['up', 'vec4f'],
  ['forward', 'vec4f'],
  ['depth', 'vec4f'],
  ['radius', 'vec4f'],
] as const)

/** Bytes of the uniform. */
export const AO_PARAMS_BYTES = AO_PARAMS.words * 4

/** The bindings of every occlusion pass's group 0: the uniform, the depth pyramid (`depth`, three bindings), the
 *  surfaces' normals, the setup texture a pass reads and the coarser occlusion. */
export const AO_BINDINGS = {
  params: 0,
  depth: 1,
  normals: 4,
  setup: 5,
  lower: 6,
} as const

/** The format of the setup's normal and depth, which the passes draw; the occlusion's, the texture
 *  the lighting reads, is the lighting's (`AO_OCCLUSION_FORMAT`,
 *  `lighting/deferred/ambientOcclusionWgsl.ts`). */
export const AO_SETUP_FORMAT: GPUTextureFormat = 'rgba16float'
