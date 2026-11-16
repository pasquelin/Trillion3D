import { wgslBlock, wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { LIGHT_GROUPS_WGSL } from '../../lighting/lightGroupsWgsl.ts'
import {
  PLACEMENT_CHANNELS_MASK,
  PLACEMENT_CHANNELS_SHIFT,
} from '../../geometry/dag/info/placementInfoLayout.ts'
import { NO_CONTACT_SHADOW_SURFACE_FLAG } from './surfaceModel.ts'

/**
 * THE LIGHT GROUPS OF A SURFACE, per pixel (`../../../../sdk-core/src/contracts/lightGroupsAbi.ts`):
 * the surface flags' three bits from `LIGHT_GROUPS_SURFACE_SHIFT`, the object's channels stored (zero is
 * the default, so a flags word no pass wrote them in says channel 0 alone), set by the opaque resolve from
 * the page's marks (`channelsFlag`) beside the contact shadow's bit, above the specular's byte
 * (`SPECULAR_FLAG_MASK`). The lighting reads them back (`channelsOfFlags`) once a pixel into
 * `surfaceChannels`, which a light's term tests against the light's own; a program that never sets it keeps
 * every channel, and no light is left out of what it lights.
 */
const LIGHT_GROUPS_SURFACE_SHIFT = Math.log2(NO_CONTACT_SHADOW_SURFACE_FLAG) + 1

/** The surface flags' bits of a surface whose page marks are `marks`: its light groups, in place. */
export const channelsFlag = wgslFn(
  'channelsFlag',
  [],
  `fn channelsFlag(marks:u32)->u32{return (marks&${PLACEMENT_CHANNELS_MASK}u)<<${LIGHT_GROUPS_SURFACE_SHIFT - PLACEMENT_CHANNELS_SHIFT}u;}`,
)

/** The mask of the light groups a surface of surface-buffer flags `flags` is in. */
export const channelsOfFlags = wgslFn(
  'channelsOfFlags',
  [LIGHT_GROUPS_WGSL],
  `fn channelsOfFlags(flags:u32)->u32{return storedToChannels(flags>>${LIGHT_GROUPS_SURFACE_SHIFT}u);}`,
)

/** The surface flags' bits of a surface in the light groups of `mask` (three bits, a channel a bit): `channelsOfFlags` undone. */
export const flagsOfChannels = wgslFn(
  'flagsOfChannels',
  [LIGHT_GROUPS_WGSL],
  `fn flagsOfChannels(mask:u32)->u32{return ((mask^LIGHT_GROUPS_DEFAULT)&LIGHT_GROUPS_ALL)<<${LIGHT_GROUPS_SURFACE_SHIFT}u;}`,
)

/** The channels of the pixel (or of the translucent surface) being lit: every channel until a program sets them. */
export const SURFACE_CHANNELS_WGSL = wgslBlock(
  'SURFACE_CHANNELS_WGSL',
  [LIGHT_GROUPS_WGSL],
  'var<private> surfaceChannels:u32=LIGHT_GROUPS_ALL;',
)
