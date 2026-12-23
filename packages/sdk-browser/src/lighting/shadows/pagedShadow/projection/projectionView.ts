// The projection's view uniform, one description: its WGSL structs, the words its writer fills and
// its byte size all derive from the field tables below (`fieldLayout`; `projectionPass.ts` writes,
// `projectionWgsl.ts` and `../trace/traceWgsl.ts` declare).

import type { ShadowValues } from '../../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { arrayOf, fieldLayout } from '../../../../gpu/core/fieldLayout.ts'
import { PAGED_SHADOW_UNFILTERED_RAYS } from '../../../../../../sdk-core/src/contracts/shadowMapOptions.ts'
import { CLASSIC_VEC4S } from '../../classic/classicView.ts'
import { TOON_PROFILE_ROWS } from '../../../../../../sdk-core/src/lighting/toonProfile/rows.ts'

/** The `vec4f` the toon profiles' extinctions fill, four a one. */
const TOON_EXTINCTION_VEC4S = TOON_PROFILE_ROWS / 4

/** The rays and steps of a view's traces (`PagedShadowProjectionView.traceRays`): its shadow settings'. */
export type PagedShadowTraceCounts = Pick<
  ShadowValues,
  | 'shadowRayCountDirectional'
  | 'shadowRayCountLocal'
  | 'shadowSamplesPerRayDirectional'
  | 'shadowSamplesPerRayLocal'
>

/** The rays a trace casts of a light set to `rays`: a frame that does not integrate over time (`PagedShadowProjectionFrame.integrates`) takes at least `PAGED_SHADOW_UNFILTERED_RAYS`, a light of no ray keeping its filtered read.
 *  The counts the view writes (`traceRays`) and the hold keys on (`pagedShadowTraceKey`). */
export const pagedShadowEffectiveRays = (rays: number, integrates: boolean) =>
  rays > 0 && !integrates ? Math.max(rays, PAGED_SHADOW_UNFILTERED_RAYS) : rays

/** The records of the view uniform: the frame's shadowed lights, a uniform of 48 bytes a light kept
 *  under the 64 KiB a device binds (`assignChannels`). */
export const PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS = 1024

/** The suns at the head of a frame's lights (`PagedShadowProjectionFrame.lights`: the suns first), at most `limit` of them: the one count the
 *  view's header, the projection and the per-light path read. */
export function sunCount(lights: ArrayLike<{ readonly type: string }>, limit = lights.length) {
  let suns = 0
  while (suns < limit && lights[suns].type === 'directional') suns++
  return suns
}

/** A light of the pass (`firstPersonMapId`: the first map of its sun's first-person clipmap, −1 for none): `radius` and `cosCone` are the lighting's range and cone
 *  (`localLightReaches`, −2 for any light but a spot), `direction` points towards the light. `sourceWord` holds the source's size as its float's bits
 *  (`bitcast<f32>`), or in a classic view the light's bias word (`classicBiasWord`), a whole word: a float lane could flush it to 0 or a NaN where its
 *  bits are a subnormal's or a NaN's. */
const LIGHT = fieldLayout('PagedShadowProjectionLight', [
  ['shiftedPosition', 'vec3f'],
  ['radius', 'f32'],
  ['direction', 'vec3f'],
  ['sourceWord', 'u32'],
  ['cosCone', 'f32'],
  ['mapId', 'i32'],
  ['kind', 'u32'],
  ['firstPersonMapId', 'i32'],
] as const)

/** The view (view space +Z forward, reverse-Z, matrices column-major as the engine's) before its
 *  lights; \`lightCount\` the records, the suns' first (\`sunCount\` of them). `originShiftHigh`/`Low` are the camera shift split into two floats; `traceRays` the rays
 *  a trace takes and the steps of each, a sun's then a local light's (`shadowRayCountDirectional`,
 *  `shadowRayCountLocal`, `shadowSamplesPerRayDirectional`, `shadowSamplesPerRayLocal`). */
const VIEW = fieldLayout('PagedShadowProjectionView', [
  ['shiftedToClip', 'mat4x4f'],
  ['shiftedToView', 'mat4x4f'],
  ['viewToClip', 'mat4x4f'],
  ['clipToShifted', 'mat4x4f'],
  ['originShiftHigh', 'vec3f'],
  ['frameIndex', 'u32'],
  ['originShiftLow', 'vec3f'],
  ['isOrtho', 'u32'],
  ['shiftedEye', 'vec3f'],
  ['lightCount', 'u32'],
  ['viewForward', 'vec3f'],
  ['sunCount', 'u32'],
  ['depthFromDeviceZ', 'vec4f'],
  ['screenRayScale', 'vec4f'],
  ['inverseHalfFovTangent', 'f32'],
  // Whether the images are averaged over time (`PagedShadowProjectionFrame.integrates`), in the header's padding.
  ['integrates', 'u32'],
  ['viewPixels', 'vec4f'],
  ['projectionRect', 'vec4i'],
  ['traceRays', 'vec4u'],
  ['lights', arrayOf(LIGHT, PAGED_SHADOW_PROJECTION_MAX_PASS_LIGHTS)],
  // After the lights, so that the header and the records lie where they always lay and a view of the virtual maps uploads the very bytes it did: the classic shadows' words (`classicView.ts`) are written and uploaded only where the shadows are classic.
  ['classic', { wgsl: `array<vec4f,${CLASSIC_VEC4S}>`, words: 4 * CLASSIC_VEC4S, align: 4 }],
  // The shadow extinction per centimetre of each toon profile, by row (`toon/registry.ts`), the light a toon pixel's shadow lets through being read by it; written while a material is toon.
  [
    'toonExtinction',
    { wgsl: `array<vec4f,${TOON_EXTINCTION_VEC4S}>`, words: TOON_PROFILE_ROWS, align: 4 },
  ],
] as const)

/** Words of the header (the view up to its lights) and of a light's record. */
export const PAGED_SHADOW_PROJECTION_HEADER_WORDS = VIEW.at.lights
export const PAGED_SHADOW_PROJECTION_LIGHT_WORDS = LIGHT.words
/** The bytes of the classic block at the end of the view, and where it begins. */
export const PAGED_SHADOW_PROJECTION_CLASSIC_BYTES = 16 * CLASSIC_VEC4S
/** The bytes of the toon extinction block at the end of the view. */
export const PAGED_SHADOW_PROJECTION_TOON_BYTES = 4 * TOON_PROFILE_ROWS
/** Byte size of `PagedShadowProjectionView` (uniform). */
export const PAGED_SHADOW_PROJECTION_VIEW_BYTES = 4 * VIEW.words

/** The word of each header field, and of each light field in its record. */
export const PAGED_SHADOW_PROJECTION_VIEW_WORD = VIEW.at
export const PAGED_SHADOW_PROJECTION_LIGHT_WORD = LIGHT.at

/** `PagedShadowProjectionLight`, as the traces and the region test read it. */
export const PAGED_SHADOW_PROJECTION_LIGHT_STRUCT = LIGHT.wgsl
/** `PagedShadowProjectionView`, its lights after the header. */
export const PAGED_SHADOW_PROJECTION_VIEW_STRUCT = VIEW.wgsl
