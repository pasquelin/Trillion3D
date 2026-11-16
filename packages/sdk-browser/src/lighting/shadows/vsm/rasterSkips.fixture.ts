// The shadow raster's program as a sun's layout builds it.
import { vsmRenderRasterWgsl } from '../../../modules/shadows/vsm/render/renderRasterWgsl.ts'
import { SUNS_LAYOUT } from './layout.fixture.ts'

export const CODE = vsmRenderRasterWgsl(SUNS_LAYOUT)
