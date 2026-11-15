/**
 * The motion blur's door to the renderer: the temporal pass's nearest velocity flattens the blur's
 * motion for it (`../../../post/taa/nearestVelocityWgsl.ts`), so it reads the flattening's text, the
 * forms and tiles it writes, and asks its program ahead (`askFusedVelocity`), as the frame's entry
 * does. The blur's own passes load behind the code families (`check:module-borders`).
 */
export { askFusedVelocity } from './fusedAsk.ts'
export {
  FUSED_FLATTEN_SLOTS,
  STILL_MOTION_WGSL,
  flatTexel,
  flattenOutputs,
  flattenParams,
  flattenReduction,
} from './flattenWgsl.ts'
export {
  FLAT_FORMS,
  FLATTEN_TILE,
  TILE_FORMAT,
  type BlurVariant,
  type FusedFlatten,
} from './motionBlurLayout.ts'
