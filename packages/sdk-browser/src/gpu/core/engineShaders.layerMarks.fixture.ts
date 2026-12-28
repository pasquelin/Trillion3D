// The mark of the shadow pages the blended layers read (`fsLayerMarks`), of the engine's shader fixture (`engineShaders.fixture.ts`): a project that
// traces, one whose surfaces ask over plain items and graphs, the cut views and the compute throttle.
import type { TranslucentShadow } from '../../lighting/direct/shadowWgsl.ts'
import type { PagedShadowLayout } from '../../lighting/shadows/pagedShadow/layout.ts'
import type { LayerMarkSource } from '../../blend/stagePipelines.ts'
import { NO_WPO } from '../../materials/graph/wpoProgram.ts'
import { layerMarksShader } from '../../modules/shadows/kit.fixture.ts'
import { blendGraphPrograms, waterGraphPrograms } from './engineShaders.blend.fixture.ts'

const TRACED: TranslucentShadow = { quality: 1, localShadows: true }
const ASKED: TranslucentShadow = {
  quality: 0,
  localShadows: false,
  materials: { directionalTrace: true, localTrace: true, local: true },
}

/** The marks over the tables of `layout`, and over those of `prefiltered`, a set of maps read prefiltered far away. */
export function layerMarkVariants(
  layout: PagedShadowLayout,
  prefiltered: PagedShadowLayout,
): Record<string, string> {
  const program = (more: Partial<LayerMarkSource> = {}, throttled = false, over = layout) =>
    layerMarksShader(
      { graphs: [], offsets: NO_WPO, translucentShadow: ASKED, ...more },
      over,
      throttled,
    )
  return {
    PAGED_SHADOW_LAYER_MARKS: program({ translucentShadow: TRACED }),
    PAGED_SHADOW_LAYER_MARKS_GRAPHS: program({
      graphs: [...blendGraphPrograms(), ...waterGraphPrograms()],
    }),
    PAGED_SHADOW_LAYER_MARKS_CLIP: program({ clipping: 'distance' }),
    PAGED_SHADOW_LAYER_MARKS_CLIP_PIXEL: program({ clipping: 'pixel' }),
    PAGED_SHADOW_LAYER_MARKS_THROTTLED: program({}, true),
    PAGED_SHADOW_LAYER_MARKS_PREFILTERED: program({}, false, prefiltered),
  }
}
