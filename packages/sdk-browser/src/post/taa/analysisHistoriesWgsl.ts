import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { ndcToPixel } from '../../../../math/src/wgsl/projection.ts'
import { clampToExtent } from '../../../../math/src/wgsl/sampling.ts'
import { COLOR_SPACES_WGSL, DITHER_WGSL } from './colorSpaceWgsl.ts'
import { CATMULL_ROM_TAPS_WGSL } from './historyWgsl.ts'
import { DILATED_VECTOR_WGSL } from './reprojectHelpersWgsl.ts'
import { ANALYSIS_GRID_WGSL } from './analysisGridWgsl.ts'
import { RESURRECTION_WGSL } from './resurrectionWgsl.ts'

/**
 * THE SHADING ANALYSIS'S HISTORIES BROUGHT TO THIS IMAGE, read by its load stage (`rejectionWgsl.ts`)
 * for each texel `q` of its grid (`analysisGridWgsl.ts`) from the frames the last images wrote on
 * theirs, in the place the quad's closest surface had there — nothing stored between: the program
 * binds the last image's shading history `prevGuide`, the frame's a pixel may be resurrected from
 * `resurrectGuide`, the flicker history `prevFlicker`, the last image's colour history
 * `colorHistory` and the bilinear `historySampler`; the shading and flicker histories' textures are
 * the grid's allocated size (`view.shadingGrid`), each image's grid its render grid over the step,
 * the colour history's the history's (`view.viewport`).
 * - `historyPlace`: the quad's grid texel's centre (`screenOfQuad`) moved back along `vector`, the one
 *   the history of its closest texel follows (`quadClosest`, `followedVector`, the vector the
 *   reprojection writes for the history update), in the last image's grid, as texture coordinates
 *   of the histories.
 * - `guideAt`: the shading history there, read by the five-tap Catmull-Rom (`catmullRomTaps`), each
 *   tap held half a texel inside the last image's grid, its light brought to this image's
 *   (`exposedShading`, `view.preExposure.x`); the reprojection edge in its alpha.
 * - `flickerAt`: the flicker history at the nearest texel to the place moved by up to half a texel
 *   at random (`frameRandom` of the grid texel), its luma's light brought to this image's.
 * - `resurrectedGuideAt`: the shading history of the frame a pixel may be resurrected from, read
 *   bilinearly at the point the quad's closest surface falls at in that frame (`resurrectionPoint`),
 *   in its grid, held half a texel inside it, its light brought to this image's
 *   (`view.resurrection.y`).
 * - `phaseColorAt`: the colour history at the points the quad's texels sampled this image, pooled as
 *   the image's colour is (`quadColor`): each texel's sample, its centre less the jitter
 *   (`view.jitter`, as the history update places it), falls in a pixel of the history, whose colour
 *   is loaded as it is — the pixels the update gathered the samples of that place into, at the
 *   display's resolution —, its light brought to this image's (`view.preExposure.x`). Where the view
 *   stands, a texel's sample and the history there hold the same place of the same surface, at every
 *   phase of the jitter: what the shading history (`guideAt`), the image's mean over the jitter's
 *   cycle on the grid, cannot be for detail under a render texel.
 * Off the last screen or on a cut, the histories are read all the same; the reprojection's word says
 * the quad restarts.
 */
export const ANALYSIS_HISTORIES_WGSL = wgslBlock(
  'ANALYSIS_HISTORIES_WGSL',
  [
    ANALYSIS_GRID_WGSL,
    DILATED_VECTOR_WGSL,
    CATMULL_ROM_TAPS_WGSL,
    COLOR_SPACES_WGSL,
    DITHER_WGSL,
    RESURRECTION_WGSL,
    clampToExtent,
    ndcToPixel,
  ],
  `
fn exposedShading(g:vec3f)->vec3f{return exposedShadingBy(g,view.preExposure.x);}
fn historyPlace(q:vec2i,vector:vec2f)->vec2f{return ndcToPixel(screenOfQuad(q)-vector,view.prevRender.xy/f32(STEP))*view.shadingGrid.zw;}
fn guideAt(uv:vec2f)->vec4f{
 let lo=0.5*view.shadingGrid.zw;let hi=(ceil(view.prevRender.xy/f32(STEP))-0.5)*view.shadingGrid.zw;
 var taps=catmullRomTaps(uv,view.shadingGrid.xy,view.shadingGrid.zw);
 var raw=vec4f(0.0);
 for(var k=0;k<5;k++){raw+=textureSampleLevel(prevGuide,historySampler,clamp(taps.uv[k],lo,hi),0.0)*taps.weight[k];}
 return vec4f(exposedShading(raw.rgb),raw.a);
}
fn flickerAt(uv:vec2f,q:vec2i)->vec4f{
 let random=frameRandom(q,u32(view.jitter.w));
 let grid=vec2i(view.shadingGrid.xy);
 let texel=clampToExtent(vec2i(floor((uv+(random-0.5)*view.shadingGrid.zw)*view.shadingGrid.xy)),grid);
 var flicker=textureLoad(prevFlicker,texel,0);
 flicker.x=exposedShading(vec3f(flicker.x)).x;
 return flicker;
}
fn resurrectedGuideAt(q:vec2i,closest:vec2i)->vec4f{
 let there=resurrectionPoint(screenOfQuad(q),closestDepthOf(closest));
 let place=ndcToPixel(there.xy,view.resurrectGrid.xy/f32(STEP))*view.shadingGrid.zw;
 let highest=(ceil(view.resurrectGrid.xy/f32(STEP))-0.5)*view.shadingGrid.zw;
 let past=textureSampleLevel(resurrectGuide,historySampler,clamp(place,0.5*view.shadingGrid.zw,highest),0.0);
 return vec4f(exposedShadingBy(past.rgb,view.resurrection.y),past.a);
}
fn phaseColorAt(q:vec2i)->vec3f{
 let c=quadCorner(q);let last=vec2i(view.render.xy)-vec2i(1);
 let shift=vec2f(view.jitter.x,-view.jitter.y);
 var sum=vec3f(0.0);
 for(var k=0;k<STEP*STEP;k++){
  let t=min(c+vec2i(k%STEP,k/STEP),last);
  let at=(vec2f(t)+0.5-shift)*view.render.zw*view.viewport.xy;
  sum+=textureLoad(colorHistory,clampToExtent(vec2i(floor(at)),vec2i(view.viewport.xy)),0).rgb;
 }
 return sum*(view.preExposure.x/f32(STEP*STEP));
}`,
)
