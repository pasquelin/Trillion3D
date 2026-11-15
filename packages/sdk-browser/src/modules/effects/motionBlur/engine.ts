/**
 * The motion blur's door to the temporal pass, whose nearest velocity flattens the blur's motion for
 * it (`../../../post/taa/nearestVelocityWgsl.ts`): the flattening's text and the forms and tiles it
 * writes, WGSL and sizes alone. The frame's entry asks its program ahead through the renderer's door
 * (`../engine.ts`, `askFusedVelocity`); the blur's own passes load behind the code families
 * (`check:module-borders`).
 */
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
