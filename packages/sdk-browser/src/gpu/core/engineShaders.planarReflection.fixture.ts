// The planar reflections' WGSL texts of `ENGINE_SHADERS`: the prefilter of the mirrored view's image, the composite over the reflection target and what a mirrored view's surfaces reflect.
import {
  PLANAR_COMPOSITE_CODE,
  PLANAR_ENVIRONMENT_CODE,
  PLANAR_PREFILTER_CODE,
} from '../../modules/planarReflections/kit.fixture.ts'

export const PLANAR_REFLECTION_SHADERS: Record<string, string> = {
  PLANAR_REFLECTION_PREFILTER: PLANAR_PREFILTER_CODE,
  PLANAR_REFLECTION_COMPOSITE: PLANAR_COMPOSITE_CODE,
  PLANAR_REFLECTION_ENVIRONMENT: PLANAR_ENVIRONMENT_CODE,
}
