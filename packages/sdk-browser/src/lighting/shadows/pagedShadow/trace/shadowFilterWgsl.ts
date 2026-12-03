/**
 * THE DITHER OF A TRACED SHADOW (`pagedShadowFilterShadow`): a share strictly inside the penumbra — above a
 * quarter of a sixteenth, below 1 — moves by the pixel's blue noise over a fifteenth of the range, then is
 * held to [0, 1], which breaks up the banding of a share packed in four bits (`maskFormat.ts`) or of the
 * rays' few values. The local lights' projection applies it before it packs a share, a blended surface's
 * trace before it lights, where the lights trace rays; a one-sample read, 0 or 1, never moves. A light
 * of no ray's filtered read (`traceFilteredWgsl.ts`) holds no noise: the packed share of one is moved by
 * the pixel's still noise (`pagedShadowStillNoise`, the same every image), which breaks the sixteenths' bands
 * and never flickers; a share that is not packed is not dithered.
 */
import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'

export const PAGED_SHADOW_MAP_FILTER_WGSL = wgslBlock(
  'PAGED_SHADOW_MAP_FILTER_WGSL',
  [],
  `
const PAGED_SHADOW_MAP_NOISE_SCALE:f32=1.0/15.0;
/** The still noise of pixel \`p\`, [0, 1): interleaved gradient noise of its position alone. */
fn pagedShadowStillNoise(p:vec2u)->f32{return fract(52.9829189*fract(dot(vec2f(p),vec2f(0.06711056,0.00583715))));}
/** \`share\` dithered by \`noise\` (the pixel's blue noise, [0, 1)). */
fn pagedShadowFilterShadow(share:f32,noise:f32)->f32{
 if(share<=PAGED_SHADOW_MAP_NOISE_SCALE/4.0||share>=1.0){return share;}
 return saturate(share+(noise-0.5)*PAGED_SHADOW_MAP_NOISE_SCALE);
}`,
)
