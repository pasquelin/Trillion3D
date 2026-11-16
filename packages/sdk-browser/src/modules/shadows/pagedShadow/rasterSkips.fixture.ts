// The shadow raster's program as a sun's layout builds it.
import { pagedShadowRenderRasterWgsl } from './render/renderRasterWgsl.ts'
import { SUNS_LAYOUT } from '../../../lighting/shadows/pagedShadow/layout.fixture.ts'

export const CODE = pagedShadowRenderRasterWgsl(SUNS_LAYOUT)
