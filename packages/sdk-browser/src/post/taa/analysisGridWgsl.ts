import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { uvToNdc } from '../../../../math/src/wgsl/projection.ts'
import { REJECTION_BITS } from './rejectionBits.ts'
import { REPROJECTED_FLAGS_WGSL, WITNESS_SHIFT } from './reprojectWgsl.ts'

/**
 * THE GRID THE SHADING ANALYSIS RUNS ON (`rejectionWgsl.ts`): a grid texel `q` is the quad of `STEP`
 * × `STEP` render texels from `quadCorner(q)`, its step the program's pipeline constant
 * (`analysisStepOf`): 1, the render texels themselves, each read alone; 2, the mean of a 2×2. A quad
 * past the drawn image's right or bottom edge (an odd render size) holds its texels inside it.
 * - `gridSize`: this image's grid, its drawn render texels over the step, rounded up.
 * - `quadCentre`: the quad's centre in render pixels, held to the last drawn texel's — where its
 *   pooled reads tap —; `screenOfQuad` the device position, unjittered, of its grid texel's own
 *   centre, never held — where the quad's histories are brought from: at rest a quad past the odd
 *   edge reads its own grid texel, as every other does.
 * - The pooled reads of quad `q`: `quadColor`, the mean of the image's four texels (four loads, the
 *   image is bound unfiltered); `quadMeasuredLuma`, the mean of the flicker luma's four (one
 *   bilinear tap at the quad's centre); by one gather each (`nearestSampler`,
 *   `heldQuad` keeping the quad inside the image): `quadWord`, the reprojection words' flags by OR —
 *   restart, pixel animation, disocclusion, off screen —, their reprojection edges' least and their
 *   still witnesses' most (`stillWitness`: a quad holds still thin geometry where a texel of it does);
 *   `quadMoving`, how far the texels move to the flicker measure (`marks`' third channel), the most;
 *   `quadClosest`, the texel of the closest surface (the greatest device depth, reversed), whose
 *   vector the quad's histories follow; `quadRestartsAlike`, whether its four texels restart
 *   alike (`isRestarted`), all or none — the one texel at the step 1 —: a quad the analysis may
 *   resurrect, since the history update then sends each of its texels to the frame it is
 *   resurrected from.
 * The program binds the image `current`, the flicker luma `measuredLuma`, the reprojection word
 * `reprojected`, the `marks`, the `depth`, the bilinear `historySampler` and the `nearestSampler`.
 */
export const ANALYSIS_GRID_WGSL = wgslBlock(
  'ANALYSIS_GRID_WGSL',
  [uvToNdc, REPROJECTED_FLAGS_WGSL],
  `
override STEP:i32=2;
fn gridSize()->vec2i{return (vec2i(view.render.xy)+vec2i(STEP-1))/STEP;}
fn quadCorner(q:vec2i)->vec2i{return q*STEP;}
fn quadCentre(q:vec2i)->vec2f{return min((vec2f(q)+0.5)*f32(STEP),view.render.xy-0.5);}
fn screenOfQuad(q:vec2i)->vec2f{return uvToNdc((vec2f(q)+0.5)*f32(STEP)*view.render.zw);}
/** Where a gather of quad \`q\` reads in a texture of the render targets' size: on the corner its four texels share. */
fn quadGatherAt(q:vec2i)->vec2f{return vec2f(quadCorner(q)+vec2i(1))*view.analysisGrid.zw;}
/** A gather's four (left bottom, right bottom, right top, left top), those past the drawn image's right or bottom edge the ones beside them inside it. */
fn heldQuad(v:vec4u,q:vec2i)->vec4u{
 let out=quadCorner(q)+vec2i(1)>=vec2i(view.render.xy);
 var g=v;
 if(out.x){g.y=g.x;g.z=g.w;}
 if(out.y){g.x=g.w;g.y=g.z;}
 return g;
}
fn quadColor(q:vec2i)->vec3f{
 if(STEP==1){return textureLoad(current,q,0).rgb;}
 let c=quadCorner(q);let last=vec2i(view.render.xy)-vec2i(1);
 let a=textureLoad(current,c,0).rgb;let b=textureLoad(current,min(c+vec2i(1,0),last),0).rgb;
 let d=textureLoad(current,min(c+vec2i(0,1),last),0).rgb;let e=textureLoad(current,min(c+vec2i(1),last),0).rgb;
 return (a+b+d+e)*0.25;
}
fn quadMeasuredLuma(q:vec2i)->f32{
 if(STEP==1){return textureLoad(measuredLuma,q,0).r;}
 return textureSampleLevel(measuredLuma,historySampler,quadCentre(q)*view.analysisGrid.zw,0.0).r;
}
fn quadWord(q:vec2i)->u32{
 if(STEP==1){return textureLoad(reprojected,q,0).r;}
 let w=heldQuad(textureGather(0,reprojected,nearestSampler,quadGatherAt(q)),q);
 let edges=(w>>vec4u(8u))&vec4u(0xffu);
 let witness=max(max(w.x,w.y),max(w.z,w.w))>>${WITNESS_SHIFT}u;
 return ((w.x|w.y|w.z|w.w)&0xffu)|(min(min(edges.x,edges.y),min(edges.z,edges.w))<<8u)|(witness<<${WITNESS_SHIFT}u);
}
fn quadMoving(q:vec2i)->u32{
 if(STEP==1){return textureLoad(marks,q,0).b;}
 let m=heldQuad(textureGather(2,marks,nearestSampler,quadGatherAt(q)),q);
 return max(max(m.x,m.y),max(m.z,m.w));
}
fn quadClosest(q:vec2i)->vec2i{
 if(STEP==1){return q;}
 let z=bitcast<vec4u>(textureGather(depth,nearestSampler,quadGatherAt(q)));
 let held=bitcast<vec4f>(heldQuad(z,q));
 let c=quadCorner(q);
 var at=c;var nearest=held.w;
 if(held.z>nearest){nearest=held.z;at=c+vec2i(1,0);}
 if(held.x>nearest){nearest=held.x;at=c+vec2i(0,1);}
 if(held.y>nearest){at=c+vec2i(1);}
 return min(at,vec2i(view.render.xy)-vec2i(1));
}
fn quadRestartsAlike(q:vec2i)->bool{
 if(STEP==1){return true;}
 let w=heldQuad(textureGather(0,reprojected,nearestSampler,quadGatherAt(q)),q);
 let restarting=select(0u,1u,isRestarted(w.x))+select(0u,1u,isRestarted(w.y))+select(0u,1u,isRestarted(w.z))+select(0u,1u,isRestarted(w.w));
 return restarting==0u||restarting==4u;
}`,
)

/**
 * THE SHADING ANALYSIS READ AT A RENDER TEXEL by the passes after it (`spatialAntiAliasingWgsl.ts`,
 * `resolveWgsl.ts`), its grid's step the uniform's (`view.shadingStep`), from the binding
 * `rejection`: `analysisCell`, the grid texel holding render texel `c`; `analysisBitsAt`, its
 * rejection's bits (`REJECTION_BITS`), never interpolated; `analysisAt` (the program binds the
 * bilinear `historySampler`), the rejection's three words at the texel's centre — at the step 1 the
 * texel's own, at 2 the grid read bilinearly there, held half a grid texel inside this image's
 * grid — beside the bits of the grid texel holding it. The bilinear read blends words of one frame
 * only: where the grid texels it reads (one gather of their bits) are some resurrected and some
 * not, their words measure two histories, and the texel takes those of the grid texel holding it,
 * whose history it takes (`resolveWgsl.ts`) — a texel never applies the words of a history it did
 * not take.
 */
export const ANALYSIS_CELL_WGSL = wgslBlock(
  'ANALYSIS_CELL_WGSL',
  [],
  `
fn analysisCell(c:vec2i)->vec2i{return vec2i(vec2f(c)*view.shadingStep.y);}
fn analysisBitsAt(c:vec2i)->u32{return u32(round(textureLoad(rejection,analysisCell(c),0).a*255.0));}`,
)
export const ANALYSIS_READ_WGSL = wgslBlock(
  'ANALYSIS_READ_WGSL',
  [ANALYSIS_CELL_WGSL],
  `
fn analysisAt(c:vec2i)->vec4f{
 if(view.shadingStep.x==1.0){return textureLoad(rejection,c,0);}
 let own=textureLoad(rejection,analysisCell(c),0);
 let at=clamp((vec2f(c)+0.5)*view.shadingStep.y,vec2f(0.5),view.shadingStep.zw-vec2f(0.5))*view.shadingGrid.zw;
 let around=vec4u(round(textureGather(3,rejection,historySampler,at)*255.0))&vec4u(${REJECTION_BITS.resurrected}u);
 let resurrected=around.x+around.y+around.z+around.w;
 if(resurrected!=0u&&resurrected!=${4 * REJECTION_BITS.resurrected}u){return own;}
 return vec4f(textureSampleLevel(rejection,historySampler,at,0.0).rgb,own.a);
}`,
)
