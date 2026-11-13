import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { ndcToPixel } from '../../../../math/src/wgsl/projection.ts'
import { clampToExtent } from '../../../../math/src/wgsl/sampling.ts'
import { COLOR_SPACES_WGSL, DITHER_WGSL } from './colorSpaceWgsl.ts'
import { CATMULL_ROM_TAPS_WGSL } from './historyWgsl.ts'
import { FOLLOWED_VECTOR_WGSL } from './reprojectHelpersWgsl.ts'
import { ANALYSIS_GRID_WGSL } from './analysisGridWgsl.ts'
import { RESURRECTION_WGSL } from './resurrectionWgsl.ts'

/**
 * THE SHADING ANALYSIS'S HISTORIES BROUGHT TO THIS IMAGE, read by its load stage (`rejectionWgsl.ts`)
 * for each texel `q` of its grid (`analysisGridWgsl.ts`) from the frames the last images wrote on
 * theirs, in the place the quad's closest surface had there — nothing stored between: the program
 * binds the last image's shading history `prevGuide`, the frame's a pixel may be resurrected from
 * `resurrectGuide`, the flicker history `prevFlicker` and the bilinear `historySampler`; the
 * histories' textures are the grid's allocated size (`view.shadingGrid`), each image's grid its
 * render grid over the step.
 * - `historyPlace`: the quad's grid texel's centre (`screenOfQuad`) moved back along the vector the
 *   history of its closest texel `closest` follows (`quadClosest`, `followedVector`) — the one the
 *   reprojection writes for the history update —, in the last image's grid, as texture coordinates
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
 * Off the last screen or on a cut, the histories are read all the same; the reprojection's word says
 * the quad restarts.
 */
export const ANALYSIS_HISTORIES_WGSL = wgslBlock(
  'ANALYSIS_HISTORIES_WGSL',
  [
    ANALYSIS_GRID_WGSL,
    FOLLOWED_VECTOR_WGSL,
    CATMULL_ROM_TAPS_WGSL,
    COLOR_SPACES_WGSL,
    DITHER_WGSL,
    RESURRECTION_WGSL,
    clampToExtent,
    ndcToPixel,
  ],
  `
fn exposedShading(g:vec3f)->vec3f{return exposedShadingBy(g,view.preExposure.x);}
fn historyPlace(q:vec2i,closest:vec2i)->vec2f{return ndcToPixel(screenOfQuad(q)-followedVector(closest).vector,view.prevRender.xy/f32(STEP))*view.shadingGrid.zw;}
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
}`,
)
