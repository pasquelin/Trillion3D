/**
 * THE SHADOW RAYS' COMMON PIECES (`traceWgsl.ts`), every light's: the march's sample times, the
 * square-to-disk maps (a sun's exact, a local light's approximate) and the cone a ray is drawn in,
 * each ray's step jitter and blue-noise values, and a trace's result. No binding but the noise pair the host gives (`pagedShadowRayNoiseWgsl`).
 */
import { BLUE_NOISE_TILE } from '../../../../gpu/noise/blueNoiseWgsl.ts'
import { type WgslDecl, wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import {
  additive2d,
  approxDiskMap,
  uniformDiskConcentric,
} from '../../../../../../math/src/wgsl/sampling.ts'
import { Frame3, outOfFrame } from '../../../../../../math/src/wgsl/basis.ts'

export const PAGED_SHADOW_TRACE_COMMON_WGSL = wgslBlock(
  'PAGED_SHADOW_TRACE_COMMON_WGSL',
  [Frame3, outOfFrame, approxDiskMap, uniformDiskConcentric],
  `
/** The march's sample times: t² with t = a·i + b (the two words returned, a = −1/stepCount), from
 *  the far end (i = 0) to the ray's start (i = stepCount, time 0), each step jittered by \`stepJitter\`. */
fn pagedShadowMarchTimeLine(stepCount:i32,stepJitter:f32)->vec2f{
 let timeScale=-1.0/f32(stepCount);
 return vec2f(timeScale,1.0+(1.0-stepJitter)*timeScale);
}
fn pagedShadowMarchTime(i:i32,stepCount:i32,time:vec2f)->f32{
 if(i==stepCount){return 0.0;}
 let t=time.x*f32(i)+time.y;
 return t*t;
}
/** The unit-disk point of a ray's noise \`E\`: a sun's exact map (\`uniformDiskConcentric\`), a local light's
 *  approximate one (\`approxDiskMap\`); only the one map runs. */
fn pagedShadowLightDisk(directional:bool,E:vec2f)->vec2f{
 if(directional){return uniformDiskConcentric(E);}
 return approxDiskMap(E);
}
/** A ray toward a point of the light's disk as the receiver sees it: inside the cone of sine \`s\`
 *  around the frame's axis \`basis.z\`, the unit-disk point \`disk\` (\`pagedShadowLightDisk\`) its sine across the
 *  axis — a sun's angular radius and a local light's emitter alike. The unit direction and the
 *  cone's own cosine \`cosTheta\` (the ray's angle off the axis): a dot product of the normalised
 *  direction could round past 1. */
struct PagedShadowConeRay{dir:vec3f,cosTheta:f32,}
fn pagedShadowConeDirection(basis:Frame3,s:f32,disk:vec2f)->PagedShadowConeRay{
 let across=disk*s;
 let cosTheta=sqrt(max(0.0,1.0-dot(across,across)));
 return PagedShadowConeRay(outOfFrame(vec3f(across,cosTheta),basis),cosTheta);
}
/** A sun's ray toward a point of its disk: the axis moved across by the disk point times the sun's radius (its sine), then
 *  normalised — the disk is on the plane across the axis, not on the sphere (\`pagedShadowConeDirection\`, the local lights'). */
fn pagedShadowSunDirection(basis:Frame3,radius:f32,disk:vec2f)->vec3f{
 return outOfFrame(normalize(vec3f(disk*radius,1.0)),basis);
}
`,
)

/** The rays' four random values a ray (`pagedShadowRayNoise4`), from the noise pair `noise` provides
 *  (`blueNoiseVec2`): the disk point (xy) and the start's dither (zw). */
export const pagedShadowRayNoiseWgsl = (noise: WgslDecl) =>
  wgslBlock(
    'pagedShadowRayNoiseWgsl',
    [BLUE_NOISE_TILE, additive2d, noise],
    `
/** Four blue-noise values for a pixel, ray and frame: two reads of the blue-noise texture, offset by
 *  the additive sequence. */
fn pagedShadowRayNoise4(pixelPos:vec2u,timeIndex:u32,rayIndex:u32,rayTotal:u32)->vec4f{
 let dims=vec2f(BLUE_NOISE_TILE.xy);
 let offset1=vec2i(additive2d(vec2f(0.0),rayIndex)*dims);
 let offset2=vec2i(additive2d(vec2f(0.0),rayIndex+rayTotal)*dims);
 return vec4f(blueNoiseVec2(pixelPos+bitcast<vec2u>(offset1),timeIndex),blueNoiseVec2(pixelPos+bitcast<vec2u>(offset2),timeIndex));
}
`,
  )

/** What a trace returns: the share of its rays that missed, and how many it traced — none, its
 *  factor 1, where it traced no ray (`pagedShadowEmptyTrace`). */
export const PAGED_SHADOW_TRACE_RESULT_WGSL = wgslBlock(
  'PAGED_SHADOW_TRACE_RESULT_WGSL',
  [],
  `
struct PagedShadowTraceResult{shadowFactor:f32,rayCount:u32,occluderDistance:f32,}
fn pagedShadowEmptyTrace()->PagedShadowTraceResult{return PagedShadowTraceResult(1.0,0u,-1.0);}
`,
)
