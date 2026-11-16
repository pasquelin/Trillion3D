import { oncePerSharedDevice } from '../../gpu/core/deviceTenure.ts'
import { postSamplers } from '../../gpu/core/postSamplers.ts'
import { standInTexture } from '../../gpu/core/standIns.ts'
import { arrayView } from '../../gpu/core/textureViews.ts'
import { PROFILE_ATLAS_FORMAT } from '../../modules/lightProfiles/profileAtlas.ts'
import type { LightProfileResources } from './profileBindings.ts'
import { rectAtlasStandIn } from '../rectLightAtlas/bindings.ts'

/**
 * THE LIGHT PROFILES' ATLAS OF A SCENE WITH NONE: one texel of zero in a one-slice array and the profiles' sampler, with the stand-in of the rectangle lights' atlas, made once a
 * device. A program that reads the profiles is given it where the scene names none; a lane of 0 never samples it.
 */
export const lightProfileStandIn = oncePerSharedDevice(
  (device: GPUDevice): LightProfileResources => ({
    view: arrayView(standInTexture(device, 'Trillion3D no light profile', PROFILE_ATLAS_FORMAT)),
    sampler: postSamplers(device).clamped,
    rectView: rectAtlasStandIn(device).view,
    rectSampler: rectAtlasStandIn(device).sampler,
  }),
)
