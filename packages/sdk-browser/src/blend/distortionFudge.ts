/** The distortion offset scale: the view normal's bend, times the projection terms, to a fraction
 *  of the screen small enough that a glass of ior 1.5 moves the scene by a few pixels. The refracting
 *  glass (`transmission/distortionWgsl.ts`) and the water (`../modules/water/waterVolumeWgsl.ts`) bend by it.
 *  The value is the reference distortion's own offset factor (`ComputeBufferUVDistortion`), applied
 *  as it does: times the view's display size and the field-of-view and aspect terms (`writeDistortionView`). */
export const DISTORTION_FUDGE = 0.00023

/** The precision scale of the stored offsets: written four times larger and divided back at the
 *  application (`transmission/distortionWgsl.ts`), so the half-float target keeps more bits of the
 *  small offsets. The temporal pass divides them back alike (`refractedTexel`,
 *  `../post/taa/reprojectHelpersWgsl.ts`). */
export const DISTORTION_SCALE = 4
