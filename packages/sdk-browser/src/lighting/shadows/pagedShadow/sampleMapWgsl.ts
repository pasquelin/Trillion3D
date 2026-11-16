/**
 * THE ONE-SAMPLE READ OF A LOCAL MAP BY ITS ID: the shadow of a local light the frame's mask holds no
 * lane for (`pagedShadowSampleMapLocal`). The map is told by its id alone: a spot's map, or the cube face
 * of a point or rectangle light that the receiver, in the map's own frame (the light at its origin),
 * lies in — the light's record is not needed. The tap is the reference's one `SamplePagedShadowMapLocal`
 * (`pagedShadowLocalTap`, `trace/traceTapWgsl.ts`): the compare lifts the
 * receiver along the ray towards the light by `rayStart`, in the map's depth, at the finest mip of the
 * map and with no plane bias, as the reference reads a light with no lane.
 */
import { type WgslDecl, wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { PAGED_SHADOW_UNIT_PER_CM } from './constants.ts'
import { pagedShadowLocalTapWgsl } from './trace/traceTapWgsl.ts'
import { pagedShadowTraceLightWgsl, PAGED_SHADOW_TRACE_KINDS_BOTH } from './trace/traceWgsl.ts'

/** The distance a lookup of a local light that has no lane in the mask is lifted by, in centimetres:
 *  the reference's fixed start of that lookup. */
const PAGED_SHADOW_MASK_FALLBACK_START_CM = 200

/** `pagedShadowSampleMapLocal`, sampling the pages of `pool`. The host declares the view `pagedShadowView`. */
export const pagedShadowSampleMapLocalWgsl = (pool: WgslDecl) =>
  wgslBlock(
    'pagedShadowSampleMapLocalWgsl',
    [pagedShadowTraceLightWgsl(PAGED_SHADOW_TRACE_KINDS_BOTH), pagedShadowLocalTapWgsl(pool)],
    `
const PAGED_SHADOW_MASK_FALLBACK_START:f32=${PAGED_SHADOW_MASK_FALLBACK_START_CM}.0*${PAGED_SHADOW_UNIT_PER_CM};
/** Local map \`id\`'s share at the receiver \`shifted\` (the view's shifted frame): 0 where the stored depth
 *  of the texel it falls on, lifted by \`rayStart\` towards the light, lies nearer the light than the
 *  receiver, 1 elsewhere and where no page maps it. */
fn pagedShadowSampleMapLocal(id:u32,shifted:vec3f,rayStart:f32)->f32{
 var h=pagedShadowHandleFromId(id);
 var pd=pagedShadowProjectionOf(h);
 if(pd.lightKind!=LIGHT_KIND_SPOT){
  let inMap=shifted+pagedShadowSubtractHighLow(pd.originShiftHigh,pd.originShiftLow,pagedShadowView.originShiftHigh,pagedShadowView.originShiftLow);
  h=pagedShadowHandleOffset(h,i32(pagedShadowCubeFace(inMap)));
 }
 var m:PagedShadowLightMap;
 pagedShadowLightMapOn(&m,h,shifted);
 return pagedShadowLocalTap(m,rayStart).shadowFactor;
}`,
  )
