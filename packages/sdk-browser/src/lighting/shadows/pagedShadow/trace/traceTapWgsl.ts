/**
 * THE ONE TAP OF A LOCAL LIGHT'S MAP (`pagedShadowLocalTap`), the reference's one `SamplePagedShadowMapLocal`:
 * the share of a light the frame's mask holds no lane for (`sampleMapWgsl.ts`). The receiver, in the
 * map's own frame (the light at its origin), is read at the map's finest mip, through the coarser mips
 * of the same projection where the page is not there, the stored depth lowered by the ray start's lift
 * along the ray towards the light, in the map's depth: a perspective map's depth per unit of distance
 * is its projection's third diagonal term over the clip w. Beside it, the plane's lift to a texel's
 * centre (`pagedShadowCentreLift`) and the distance of a local occluder, which the rays and the filtered read
 * (`traceFilteredWgsl.ts`) take.
 */
import { type WgslDecl, wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { perspectiveDivide } from '../../../../../../math/src/wgsl/projection.ts'
import { PAGED_SHADOW_UNIT_PER_CM } from '../constants.ts'
import { PAGED_SHADOW_TRACE_RESULT_WGSL } from './traceCommonWgsl.ts'
import { pagedShadowTraceMapWgsl } from './traceMapWgsl.ts'

/** The plane's lift from a receiver to the centre of its texel and how far a local occluder lies from
 *  the receiver: what the rays and the filtered read take of a local map (`pagedShadowTraceMapWgsl` of `pool`). */
export const pagedShadowLocalReceiverWgsl = (pool: WgslDecl) =>
  wgslBlock(
    'pagedShadowLocalReceiverWgsl',
    [pagedShadowTraceMapWgsl(pool)],
    `
/** The plane's lift from a receiver to the centre of its texel \`texelXY\` (the receiver at
 *  \`texelPos\` of a map \`texels\` wide), held to \`cap\`. */
fn pagedShadowCentreLift(texelXY:vec2u,texelPos:vec2f,texels:u32,uvDepthSlope:vec2f,cap:f32)->f32{
 let toCentre=(vec2f(texelXY)+0.5-texelPos)/f32(texels);
 return min(cap,pagedShadowPlaneLift(uvDepthSlope,toCentre));
}
/** How far the receiver at clip depth \`receiverDepth\`, \`receiverDistance\` from its light, lies from an
 *  occluder at \`occluderDepth\` on a perspective map of clip matrix \`m\`: similar triangles in the
 *  view depths; never under a millionth of a centimetre. */
fn pagedShadowLocalOccluderDistance(m:mat4x4f,occluderDepth:f32,receiverDepth:f32,receiverDistance:f32)->f32{
 let occluderViewZ=m[3][2]/(occluderDepth-m[2][2]);
 let receiverViewZ=m[3][2]/(saturate(receiverDepth)-m[2][2]);
 return max(1e-6*${PAGED_SHADOW_UNIT_PER_CM},receiverDistance-(receiverDistance/receiverViewZ)*occluderViewZ);
}
`,
  )

/** The tap itself, sampling the pages of `pool`: the host brings the light's map (`pagedShadowLightMapOn`). */
export const pagedShadowLocalTapWgsl = (pool: WgslDecl) =>
  wgslBlock(
    'pagedShadowLocalTapWgsl',
    [pagedShadowLocalReceiverWgsl(pool), PAGED_SHADOW_TRACE_RESULT_WGSL, perspectiveDivide],
    `
/** The share of the light map \`m\` (\`pagedShadowLightMapOn\`) at its receiver, one tap at the map's finest mip: 0 where the
 *  stored depth of the texel the receiver falls on, lowered by the ray start \`rayStart\` (never under 0), lies nearer
 *  the light than the receiver, 1 elsewhere; none (the empty trace) where no page maps it. */
fn pagedShadowLocalTap(m:PagedShadowLightMap,rayStart:f32)->PagedShadowTraceResult{
 var result=pagedShadowEmptyTrace();
 let pd=pagedShadowProjectionOf(m.handle);
 let uvz=perspectiveDivide(m.mapPoint);
 let read=pagedShadowReadMap(m.handle,uvz.xy,pd.finestMip);
 if(!read.valid){return result;}
 result.rayCount=1u;
 let startBias=-max(rayStart,0.0)*pd.lightViewToClip[2][2]/m.mapPoint.w;
 let biasedDepth=read.depth-startBias;
 if(biasedDepth>uvz.z){
  result.shadowFactor=0.0;
  result.occluderDistance=pagedShadowLocalOccluderDistance(pd.lightViewToClip,biasedDepth,uvz.z,length(m.pInMap));
 }
 return result;
}
`,
  )
