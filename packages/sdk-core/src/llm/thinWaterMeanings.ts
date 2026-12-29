import { THIN_WATER_PRESET_LEVELS, type ThinWaterField } from '../contracts/thinWaterOptions.ts'
import { presetSentence } from './schemaParts.ts'

/** What each setting of the thin water means (`../contracts/thinWaterOptions.ts`): the
 *  surfaces whose material graph wires a water output (`scatteringCoefficients`,
 *  `absorptionCoefficients`, `phaseG`, `colorScaleBehindWater`). */
export const THIN_WATER_MEANINGS: Readonly<Record<ThinWaterField, string>> = {
  thinWater: 'Whether the thin water is drawn; true by default. Off, no water is drawn.',
  thinWaterReflection:
    "The reflection technique of the water: 'enabled' (the default), the traced front layer as the rest of the scene reflects, always on the water; 'disabled', no reflection; 'captures', the cube captures and the sky only; 'screenSpace', the screen march and the captures, no scene ray.",
  thinWaterReflectionDownsample:
    'Times fewer pixels a side (1 or 2) the water reflections are traced at; 1 by default. 2 adds noise, best with thinWaterReflectionDenoising.',
  thinWaterReflectionCheckerboard:
    'Whether the downsampling of the water reflections is across alone, blocks of thinWaterReflectionDownsample pixels by one, when that is 2; false by default.',
  thinWaterReflectionReconstruction:
    "Whether a pixel of the water rebuilds its reflection from the rays round it; false by default, the water's reflections being mostly mirrors.",
  thinWaterReflectionDenoising:
    'Whether the water reflections are denoised, temporally and spatially; false by default. It adds some cost and softens them, and removes noise and flicker.',
  thinWaterReflectionTemporal:
    "Whether the screen march's reflection on the water is filtered by the temporal pass; true by default.",
  thinWaterTiledComposite:
    'Whether the reflection composite over the water draws only the 8 by 8 tiles that hold water; true by default.',
  thinWaterTiledSceneColorCopy:
    "Whether the water's passes write only the tiles that hold water, with no copy of the scene where the other settings allow; true by default.",
  thinWaterWaveOps:
    'Whether the tiles that hold water are listed with subgroup operations where the device grants them; true by default.',
  thinWaterDepthPrepass:
    "Whether the water's depth is drawn first, ahead of its shading; true by default. The tiles and the refraction mask are made from it.",
  thinWaterUnderwaterFogWhenCameraIsAboveWater:
    'Whether the height fog is also laid on the scene seen through the water, at the depth of what lies behind it, when the camera is above the water; false by default. The sky seen through the water where no surface lies behind it takes its fog without this. It avoids artifacts when entering and leaving the water in a strong fog, and causes some when the water is looked at from afar.',
  thinWaterUnderwaterTest:
    'Whether the camera is tested against the water bodies each image (a body: the volume under the footprint of a water surface, down to mesh.waterBody.depth, or to the geometry of the scene under the surface at the camera when unset; only bodies with mesh.waterBody.underwaterPostProcess are weighed, and not those a WaterExclusionVolume (object.waterExclusion()) excludes where the camera stands in it); true by default. A camera possibly in the water has the clouds composed into the scene seen through the water too, a camera under water has the sky, the fog and the clouds composed before the water. Off, no camera is ever in the water.',
  thinWaterUnderwaterTraceDistance:
    'Metres of the sphere swept from the camera up by the same distance to find the water bodies near it; 1 by default. It is inflated to account for waves, which the sweep does not hit.',
  thinWaterUnderwaterPreciseTraceDistance:
    "Metres of the sphere at the camera that verifies the camera overlaps a body once it is under the body's surface; 0.1 by default.",
  thinWaterVelocityOutputPass:
    "When the water writes its velocity, the vector the temporal pass and the motion blur read of a pixel: 'depthPrepass' (the default) right after the water's depth is drawn (without the depth pass, with the shading), 'basePass' with the shading, 'none' never, the pixel then moving as the surface behind it. A water pixel moves with the camera alone, or, where `thinWaterSteadyBed` is on, the image is drawn smaller than its display and shows the bed more than the reflection, as the bed seen through the ripples does.",
  thinWaterSteadyBed:
    "Whether the edges of what lies under the water stay steady and unbroken in an image drawn smaller than its display; false by default. The water then tells the temporal pass where it read its bed, and how the bed moves as the surface bends it. It costs GPU time in such an image that shows water, and nothing in one drawn at its display's size.",
  thinWaterShadersSupportFieldShadow:
    "Whether the water programs keep the sun apart from the rest of the water's light, for the sun's field shadow; true by default. Decided when the world opens: a write after it is refused by name, the value left as it was.",
  thinWaterFieldShadow:
    "Whether the sun's light on the water is kept apart and shadowed by the classic distance-field cascade of the sun (shadowVirtualEnable off), traced on the water's depth and upsampled over the tiles that hold water; true by default. Needs thinWaterShadersSupportFieldShadow and a scene whose meshes have distance fields.",
  thinWaterShadersSupportPagedShadowFiltering:
    "Whether the water programs hold the full trace of the sun's shadow that thinWaterPagedShadowFiltering turns on; false by default. Decided when the world opens: a write after it is refused by name, the value left as it was.",
  thinWaterPagedShadowFiltering:
    "Whether the sun's shadow on the water is the full trace the opaque surfaces get, not one sample of the shadow map; false by default. Needs thinWaterShadersSupportPagedShadowFiltering.",
  thinWaterCloudShadow: 'Whether the clouds shade the sun on the water; false by default.',
  thinWaterRefractionDownsample:
    'Times fewer pixels a side (1 or 2) the copy of the scene the water refracts is made at; 1 by default.',
  thinWaterRefractionReads: `The most places of the image the ray the water bends is looked for at, on its way to what it meets under the surface, from 1 to 64; 12 by default. More find an object standing in deep water more surely and cost more; over an open bed the depth pyramid spares most of them. ${presetSentence(THIN_WATER_PRESET_LEVELS, 'thinWaterRefractionReads')}`,
  thinWaterRefractionStride: `Pixels between two of those places, counted in a view 1080 pixels high, from 1 to 120; 6 by default. Fewer find thinner objects and cost more, up to thinWaterRefractionReads of them. ${presetSentence(THIN_WATER_PRESET_LEVELS, 'thinWaterRefractionStride')}`,
  thinWaterRefractionCulling:
    'Whether the refraction is skipped where it shows little (see the distance, Fresnel and depth cullings below); false by default.',
  thinWaterRefractionDistanceCulling:
    'Metres from the camera past which the refraction is skipped, from 0; 0 by default, no distance culling.',
  thinWaterRefractionDistanceCullingFadeRange:
    'Metres over which the refraction fades out before the distance culling, from 0; 4 by default.',
  thinWaterRefractionFresnelCulling:
    'Fresnel reflectance, from 0 to 1, above which the refraction is skipped; 0 by default, no Fresnel culling.',
  thinWaterRefractionFresnelCullingFadeRange:
    'Fresnel range over which the refraction fades out before the Fresnel culling, from 0; 0.2 by default.',
  thinWaterRefractionDepthCulling:
    'Metres of water depth below which the refraction is skipped, from 0; 0 by default, no depth culling.',
  thinWaterRefractionDepthCullingFadeRange:
    'Metres of depth over which the refraction fades out before the depth culling, from 0; 1 by default.',
  thinWaterCaustics:
    "Whether the waves of the water gather and spread the sun's light on what lies under it, a pattern that moves with them and leaves the mean light as it is; false by default. It needs a sun that casts a shadow and a mesh whose waves have an amplitude, or the fine ripples (`thinWaterRipples`).",
  thinWaterCausticsDepth:
    'Metres of water past which the light pattern of the waves has faded out, from 0; 12 by default, 0 draws none.',
  thinWaterRipples:
    'Whether fine ripples slide over the thin water, on the waves of a mesh whose `waves` is set, flat on one without: they turn its surface, for its reflection and its refraction, and the light pattern of `thinWaterCaustics` follows them; false by default.',
  thinWaterRipplesStrength:
    'How steep the fine ripples are: the root mean square of their slope, from 0 (flat) to 1; 0.1 by default.',
  thinWaterRipplesScale:
    'Metres across the tile of the fine ripples, from 0.1 to 1000; 5 by default. Its longest ripple is a sixth of it; a second layer lies 2.6 times wider.',
  thinWaterRipplesSpeed:
    "Metres a second of the water's time the fine ripples slide at, from 0; 0.25 by default, 0 holds them still.",
}
