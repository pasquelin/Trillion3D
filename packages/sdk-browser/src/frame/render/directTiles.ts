import { DIRECT_AT } from '../../lighting/deferred/view.ts'

/** The floats the deferred and blend passes reread: lights, tiles in X and Y, exposure, display
 *  curve, the eye the fog is measured from, the composition's sharpening strength, then the image's
 *  pre-exposure and the scale it is shown at (`PreExposure`), then whether it carries an alpha channel. */
export const directParams = new Float32Array(DIRECT_AT.words)

/** Light tiles of this image, which the blend pass rereads: zero tiles when no list was encoded,
 *  never those of another image. */
export const directTiles = () => directParams
