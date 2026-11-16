// THE PASS SLOTS' ONE TABLE: every drawing module's row (`PassSlot`), in the order rows that share a
// point are encoded in, fixed here whatever order their code arrives in. Each row comes from its
// module's light door; `./run.ts` reads it.
import { AMBIENT_OCCLUSION_SLOT } from '../../modules/ambientOcclusion/engine.ts'
import { DECALS_SLOT } from '../../modules/decals/engine.ts'
import { PATH_TRACING_SLOT } from '../../modules/pathTracing/engine.ts'
import { VOLUMES_SLOT } from '../../modules/volumes/engine.ts'
import { SUBSURFACE_SLOT } from '../../modules/subsurface/engine.ts'
import { SAMPLED_LIGHTS_SLOT } from '../../modules/sampledLights/engine.ts'
import { FOG_PASS_SLOT } from '../../modules/fog/engine.ts'
import { WATER_SLOT } from '../../modules/water/engine.ts'
import { HAIR_SLOT } from '../../modules/hair/engine.ts'
import { AUTO_EXPOSURE_SLOT } from '../../modules/autoExposure/engine.ts'
import { DISPLACEMENT_SLOT } from '../../modules/displacement/engine.ts'
import { DEBUG_VIEWS_SLOT } from '../../modules/instruments/engine.ts'
import type { PassSlot } from './passSlot.ts'

/** The rows: the decals' before the path tracing's, so at the lit surfaces (`overLitImage`) the
 *  decals' emissions are added before a traced image is laid over them, and the sampled lighting's
 *  before the subsurface scattering's, so over the composed image (`overImage`) the sampled
 *  lighting's debug views lie under the scattering's, as they were before either moved; the hair
 *  strands' before both, so their debug views lie under them, as they did before the strands
 *  moved; the fog's after the sampled lighting's, so before the fog's volume (`beforeFog`) the
 *  sampled lighting of the volumes is encoded before the sun's light function for the fog, as it
 *  was before the fog moved. */
export const PASS_SLOTS: readonly PassSlot[] = [
  AMBIENT_OCCLUSION_SLOT,
  DECALS_SLOT,
  PATH_TRACING_SLOT,
  VOLUMES_SLOT,
  HAIR_SLOT,
  SAMPLED_LIGHTS_SLOT,
  FOG_PASS_SLOT,
  SUBSURFACE_SLOT,
  WATER_SLOT,
  DEBUG_VIEWS_SLOT,
  AUTO_EXPOSURE_SLOT,
  DISPLACEMENT_SLOT,
]
