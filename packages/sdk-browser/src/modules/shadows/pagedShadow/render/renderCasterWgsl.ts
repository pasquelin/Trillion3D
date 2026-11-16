import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { PAGE_GEOMETRY_WGSL } from '../../../../visibility/shader/pageGeometryWgsl.ts'
import { PAGE_INFO_WGSL } from '../../../../visibility/shader/pageWgsl.ts'
import { PAGED_SHADOW_PROJECTION_RECORD_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'

/**
 * A caster corner's projection on a paged shadow map
 * view: the world position of a row's vertex, composed as the shadow depth pass composes it; the
 * translated world; the clip position.
 */
export const PAGED_SHADOW_CASTER_PROJECTION_WGSL = wgslBlock(
  'PAGED_SHADOW_CASTER_PROJECTION_WGSL',
  [PAGE_INFO_WGSL, PAGE_GEOMETRY_WGSL, PAGED_SHADOW_PROJECTION_RECORD_WGSL],
  `
/** World position of a row's vertex, composed as the shadow depth pass composes it. */
fn pagedShadowRenderWorld(page:PageInfo,h:ClusterHeader,vertex:u32)->vec3f{return (page.world*vec4f(pagePosition(page,h,vertex),1.0)).xyz;}
/** The world position in the PAGED_SHADOW view's translated world. */
fn pagedShadowRenderShifted(raw:PagedShadowProjectionRecord,world:vec3f)->vec3f{return (world+raw.originShiftHigh)+raw.originShiftLow;}
/** The clip position of a translated world point. */
fn pagedShadowRenderClip(raw:PagedShadowProjectionRecord,shifted:vec3f)->vec4f{return raw.shiftedToMapUv*vec4f(shifted,1.0);}`,
)
