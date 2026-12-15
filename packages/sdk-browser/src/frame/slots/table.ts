// The pass slots' one table: every drawing module's row (`PassSlot`), in the order rows that share a
// point are encoded in, fixed here whatever order their code arrives in. Each row comes from its
// module's light door; `./run.ts` reads it.
import { AMBIENT_OCCLUSION_SLOT } from '../../modules/ambientOcclusion/engine.ts'
import { DECALS_SLOT } from '../../modules/decals/engine.ts'
import { GRASS_BLADES_SLOT } from '../../modules/terrain/grass/engine.ts'
import { MARKS_SLOT } from '../../modules/marks/engine.ts'
import { PATH_TRACING_SLOT } from '../../modules/pathTracing/engine.ts'
import { VOLUMES_SLOT } from '../../modules/volumes/engine.ts'
import { SUBSURFACE_SLOT } from '../../modules/subsurface/engine.ts'
import { SAMPLED_LIGHTS_SLOT } from '../../modules/sampledLights/engine.ts'
import { FOG_PASS_SLOT } from '../../modules/fog/engine.ts'
import { TRANSLUCENT_LIGHT_VOLUME_SLOT } from '../../modules/translucentLightVolume/engine.ts'
import { SORTED_TRANSLUCENCY_SLOT } from '../../modules/sortedTranslucency/engine.ts'
import { WATER_SLOT } from '../../modules/water/engine.ts'
import { HAIR_SLOT } from '../../modules/hair/engine.ts'
import { AUTO_EXPOSURE_SLOT } from '../../modules/autoExposure/engine.ts'
import { DISPLACEMENT_SLOT } from '../../modules/displacement/engine.ts'
import { DEBUG_VIEWS_SLOT } from '../../modules/instruments/engine.ts'
import { CUBE_CAPTURES_SLOT } from '../../modules/cubeCaptures/engine.ts'
import { PLANAR_REFLECTIONS_SLOT } from '../../modules/planarReflections/engine.ts'
import { REFLECTIONS_SLOT } from '../../modules/reflections/engine.ts'
import { BOUNCE_SLOT } from '../../modules/bounce/engine.ts'
import { SHADOWS_SLOT } from '../../modules/shadows/engine.ts'
import { SKY_SLOT } from '../../modules/sky/engine.ts'
import type { PassSlot } from './passSlot.ts'

/** The rows: the grass blades' before the decals', so over the written surfaces
 *  (`writtenSurfaces`) a decal lies over the blades it covers, as a road's paint over its verge;
 *  the decals' before the tyre marks', so over the written surfaces (`writtenSurfaces`)
 *  the rubber lies over a road's painted lines; the decals' before the path tracing's, so at the lit
 *  surfaces (`overLitImage`) the decals' emissions are added before a traced image is laid over
 *  them, and the sampled lighting's
 *  before the subsurface scattering's, so over the composed image (`overImage`) the sampled
 *  lighting's debug views lie under the scattering's, as they were before either moved; the hair
 *  strands' before both, so their debug views lie under them, as they did before the strands
 *  moved; the fog's after the sampled lighting's, so before the fog's volume (`beforeFog`) the
 *  sampled lighting of the volumes is encoded before the sun's light pattern for the fog, as it
 *  was before the fog moved; the translucent light volume's after the density volumes' and before
 *  the subsurface scattering's, so over the transparents (`overTransparents`) its spheres lie over
 *  the volumes and once the surfaces are lit (`beforeSky`) the volume is built before the scattering,
 *  as they were before it moved. The cube captures', the planar reflections', the traced
 *  reflections', the bounce's, the shadows' and the sky's, standing at no point, anywhere. */
export const PASS_SLOTS: readonly PassSlot[] = [
  AMBIENT_OCCLUSION_SLOT,
  GRASS_BLADES_SLOT,
  DECALS_SLOT,
  MARKS_SLOT,
  PATH_TRACING_SLOT,
  VOLUMES_SLOT,
  HAIR_SLOT,
  SAMPLED_LIGHTS_SLOT,
  FOG_PASS_SLOT,
  TRANSLUCENT_LIGHT_VOLUME_SLOT,
  SORTED_TRANSLUCENCY_SLOT,
  SUBSURFACE_SLOT,
  WATER_SLOT,
  DEBUG_VIEWS_SLOT,
  AUTO_EXPOSURE_SLOT,
  DISPLACEMENT_SLOT,
  CUBE_CAPTURES_SLOT,
  PLANAR_REFLECTIONS_SLOT,
  REFLECTIONS_SLOT,
  BOUNCE_SLOT,
  SHADOWS_SLOT,
  SKY_SLOT,
]
