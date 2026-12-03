/**
 * THE SUNS' PROJECTION OF THE PREFILTERED DISTANT SHADOW (`projectionEntryWgsl.ts` runs it before
 * the trace of a sun whose clipmap holds one): the merged pool's value at the receiver's point, the
 * level below the one its distance asks, read by a bilinear sample (`filterableWgsl.ts` makes the
 * pool). A receiver it shadows whole (a factor of a ten-thousandth at most) is traced no further; any
 * other takes the trace's share multiplied by it. Reads the merged pool the module binds
 * (`pagedShadowFilterableMerged` and its `pagedShadowFilterableMergedLoad`), the view `pagedShadowView` and the light's
 * struct (`pagedShadowTraceLightWgsl`) the host brings.
 */
import { wgslBlock, type WgslDecl } from '../../../../../../math/src/wgsl/decl.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { pagedShadowFilterableBytesWgsl } from '../filterableBytesWgsl.ts'
import { PAGED_SHADOW_PREFILTERED_WGSL } from '../../../../lighting/shadows/pagedShadow/prefilteredWgsl.ts'
import {
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_PAGE_LOOKUP_WGSL,
  PAGED_SHADOW_TABLE_ORIGIN_WGSL,
} from '../../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import { PAGED_SHADOW_TRACE_RESULT_WGSL } from '../../../../lighting/shadows/pagedShadow/trace/traceCommonWgsl.ts'
import { PAGED_SHADOW_ORTHO_OCCLUDER_WGSL } from '../../../../lighting/shadows/pagedShadow/trace/traceRayWgsl.ts'
import { pagedShadowProjectionSampleWgsl } from '../../../../lighting/shadows/pagedShadow/projection/projectionSampleWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
  PAGED_SHADOW_PROJECTION_DATA_WGSL,
} from '../../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'

/** A factor at most this is a receiver shadowed whole, no more traced. */
const SHADOWED_WHOLE = 0.0001

/** The filtered shade at a receiver. */
const PREFILTERED_SAMPLE_STRUCT_TEXT = `
/** The filtered shade at a receiver: \`valid\` where the sun's clipmap holds one and has the level; the
 *  factor, 0 where the page is no secondary request; the occluder distance of the level's depth range. */
struct PagedShadowPrefilteredSample{valid:bool,factor:f32,occluderDistance:f32,}`

/** The sample of a sun at a receiver. */
const PREFILTERED_SAMPLE_TEXT = `/** The sample of the sun \`light\` at the receiver point \`P\` (the normal-biased point), for a lane that
 *  \`participating\`: the clipmap level one coarser than the receiver's distance asks, the merged pool read
 *  at the point's texel. */
fn pagedShadowPrefilteredSample(light:PagedShadowProjectionLight,P:vec3f,participating:bool)->PagedShadowPrefilteredSample{
 var r:PagedShadowPrefilteredSample;
 if(!participating){return r;}
 let h=pagedShadowHandleFromId(u32(light.mapId));
 let base=pagedShadowProjectionOf(h);
 if(!pagedShadowMapPrefiltered(base)){return r;}
 let d2=pagedShadowDistanceSqToOrigin(base,P,pagedShadowView.originShiftHigh,pagedShadowView.originShiftLow);
 let index=max(0,i32(floor(pagedShadowSampledLevel(base,d2,-1.0)))-base.mapLevel)+1;
 if(index>=base.levelsLeft){return r;}
 let levelMap=pagedShadowHandleOffset(h,index);
 let pd=pagedShadowProjectionOf(levelMap);
 let inMap=P+pagedShadowSubtractHighLow(pd.originShiftHigh,pd.originShiftLow,pagedShadowView.originShiftHigh,pagedShadowView.originShiftLow);
 let at=pagedShadowLevelTexelAt((pd.shiftedToMapUv*vec4f(inMap,1.0)).xy*f32(PAGED_SHADOW_LEVEL0_TEXELS));
 if(!pagedShadowPageInRange(at.vPage,0u)){return r;}
 r.valid=true;
 let entry=pagedShadowTableWord(pagedShadowTableEntryOf(levelMap,0u,vec2u(at.vPage)));
 if(pagedShadowEntrySecondary(entry)){
  r.factor=pagedShadowFilterableMergedBilinear(pagedShadowPoolIndexOf(pagedShadowUnpackTableEntry(entry).physicalAddress),at.inPage);
  if(r.factor<0.00000001){r.factor=0.0;}
 }
 // The distance between the level's two depths: its depth range's far end to its near end.
 r.occluderDistance=pagedShadowOrthoOccluderDistance(pd.lightViewToClip,pd.dynamicDepthCullRange.y,pd.dynamicDepthCullRange.x);
 return r;
}`

/** Whether the sample shadows the receiver whole, and its combination with a trace. */
const PREFILTERED_COMBINE_TEXT = `/** Whether the sample shadows the receiver whole. */
fn pagedShadowPrefilteredWhole(s:PagedShadowPrefilteredSample)->bool{return s.valid&&s.factor<=${SHADOWED_WHOLE};}
/** The trace \`traced\` under the sample \`s\`: the trace alone where there is no sample; else the product
 *  of the two shares. Their occluder distance is the sample's while the trace shadows nothing, else the
 *  sample's mixed toward the trace's by the sample's share: the lighter the sample, the nearer the
 *  trace's. */
fn pagedShadowPrefilteredCombine(s:PagedShadowPrefilteredSample,traced:PagedShadowTraceResult)->PagedShadowTraceResult{
 if(!s.valid){return traced;}
 var r=traced;
 r.rayCount=max(traced.rayCount,1u);
 r.shadowFactor=s.factor*traced.shadowFactor;
 r.occluderDistance=select(s.occluderDistance,mix(s.occluderDistance,traced.occluderDistance,s.factor),traced.shadowFactor<1.0);
 return r;
}
`

/** The sample and its combination with a trace, reading the pages of `pool` (`pagedShadowPoolLoad`). */
export const pagedShadowProjectionPrefilteredWgsl = (pool: WgslDecl) =>
  wgslBlock(
    'pagedShadowProjectionPrefilteredWgsl',
    [
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_PREFILTERED_WGSL,
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_TABLE_ORIGIN_WGSL,
      PAGED_SHADOW_PAGE_LOOKUP_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
      PAGED_SHADOW_TRACE_RESULT_WGSL,
      PAGED_SHADOW_ORTHO_OCCLUDER_WGSL,
      pagedShadowFilterableBytesWgsl('pagedShadowFilterableMerged', { bilinear: true }),
      pagedShadowProjectionSampleWgsl(pool),
    ],
    /* wgsl */ `${PREFILTERED_SAMPLE_STRUCT_TEXT}\n${PREFILTERED_SAMPLE_TEXT}\n${PREFILTERED_COMBINE_TEXT}`,
  )
