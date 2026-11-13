import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { ndcToPixel, pixelToNdc, slabPerspective } from '../../../../math/src/wgsl/projection.ts'
import { interleavedGradientNoise } from '../../../../math/src/wgsl/sampling.ts'
import { makeFinite, makeFinite3 } from '../../../../math/src/wgsl/integer.ts'
import { REFLECTION_HISTORY_FORMAT } from './grids.ts'
import { REFLECTION_SIDE } from './constants.ts'
import {
  REFLECTION_LAYER_WGSL,
  REFLECTION_TILES_WGSL,
  REFLECTION_TRACE_BINDINGS as B,
} from './trace/traceBindings.ts'
import { REFLECTION_SURFACES_WGSL } from './surfacesWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from './texelWgsl.ts'
import { ACCUMULATION_WGSL } from '../../post/taa/accumulationWgsl.ts'
import { YCOCG_WGSL } from '../../post/taa/ycocgWgsl.ts'
import {
  SCREEN_PAST_WGSL,
  STILL_PAST_WGSL,
  SURFACE_PAST_WGSL,
} from '../bounce/screen/vectorsWgsl.ts'
import { REFLECTION_VECTORS_WGSL } from './past.ts'

/** The border of the resolved pixels a tile of the accumulation stages around its own, the
 *  neighbourhood's reach (a 5 × 5 window's half), and the side of what it stages. */
const BORDER = 2
const SHARED = REFLECTION_SIDE + 2 * BORDER

/**
 * THE TEMPORAL ACCUMULATION of a surface (`temporalSurface`), a thread a pixel of a resolve tile:
 * each pixel blends its resolved radiance (`temporalIn`, `resolveWgsl.ts`) with its history
 * (`historyIn`, the last image's) and writes the history the next image blends with and the last pass
 * reads (`historyOut`, `bilateralWgsl.ts`). A pixel whose resolve gave nothing writes no history. One
 * rule for every pixel, on every image: a pixel's history is its own, kept or refused by its own
 * surface alone — a change elsewhere in the scene neither shortens nor restarts it.
 *
 * - NEIGHBOURHOOD: the tile's resolved pixels and a border of two staged once in workgroup memory,
 *   denoised and in YCoCg, as halves (two `pack2x16float` words), corners and
 *   pixels past the viewport left out; a pixel's window, 5 × 5 but its corners, its own resolved value
 *   weighing one, gives their mean, the centre, and `clampScale` standard deviations, the extent.
 * - TWO HISTORIES: one reprojected from the surface,
 *   the pixel's point `P` through the last image's view-projection (`ReflectionView.radianceViewProj`,
 *   the one previous view of the engine), the change of jitter between the two images taken out (`stillPast`) — carried further by the surface's own motion where the pixel
 *   moves by itself, the vector the velocity stage drew less the camera's (`temporalOwnMotion`) and the depth step it drew
 *   less the camera's (`temporalOwnDepth`), the hit's history by the same motion —, its four texels kept as their depth lies within
 *   the history distance threshold of the reprojected one, jittered by the image's noise and widened as
 *   the surface turns edge-on; and, for a lobe narrow enough that its direction matters more than the
 *   surface's motion (its dominant-direction factor past ½), one reprojected from the hit, the point the
 *   reflection seems to lie at — the hit's distance on beyond the surface along the pixel's view ray, the
 *   hit's image across a flat mirror's plane, under either projection —, its
 *   texels kept as they hold this mirror: their depth within the same threshold of the depth at which the last eye saw the mirror's
 *   plane where the image lies (`temporalMirrorDepth`) — a reflected point has no depth of its own to test, but the mirror that shows
 *   it has, and a texel an occluder or another surface held there carries another reflection. Either
 *   reads the last image's history inside the last image's drawn size alone
 *   (`ReflectionView.radiance.xy`, its bilinear footprint held within it, so no texel past it bleeds
 *   in), texels without a history left out; none kept, none. A point within `REFLECTION_STILL_READ` of a texel's centre
 *   — a still view's, the change of jitter taken out — reads that texel alone: one read, not four. A near mirror's hit whose motion
 *   is known — still, or moving on the screen, its motion mirrored across the mirror's plane (`temporalHitMotion`) — has its history
 *   read where its image stood; any other hit's, where a still hit's image would stand. No history either where there is none to
 *   read (`reflectionView.traced`): an image whose screen is not traced, or whose history the settings turn off.
 * - CLAMP: each history, in YCoCg, held within the centre ± the window's extent, the neighbourhood's
 *   alone; the surface's taken whole, unless the hit's lies nearer the centre — then 0.8 of the
 *   surface's, a fifth of the hit's, so one error never loses the history at once —, the hit's alone
 *   where the surface has none. The farther the clamp moved it, `length(|Δ| / max(extent, 0.1))` — the
 *   0.1 of its pre-exposed space, this image's pre-exposure divided out (`REFLECTION_CLAMP_FLOOR`) —, the
 *   less it is trusted, `0.75 · saturate(1 − d) + 0.25`. The history's second moment of luminance is
 *   carried for the next image as it is, by the same share of the two histories.
 * - BLEND: the count of the history chosen (the surface's past 0.5 of it) times that
 *   trust, plus one, the history's images at most (`ACCUMULATION_WGSL`, `temporalMostImages`) — the setting's; at full
 *   resolution, for a history read from the surface, from a hit whose motion is not known or bilinearly, and for a true mirror's,
 *   two lerped to the setting's by the top layer's roughness over `REFLECTION_MIRROR_ROUGHNESS` (`reflectionMaxFrames`); for a near
 *   mirror's known hit's history read at rest, a still view's one texel, which softens nothing, the setting's; a mirror's hit's history
 *   whose image moved against its mirror, no more than keep it within half a pixel of where a curved mirror's image stood
 *   (`temporalCurvedShare`) —; the resolved value taken at
 *   one over that count.
 *   What is stored is made finite and held above zero.
 *
 * A RECONSTRUCTED SAMPLE is a pixel that is not its 2 × 2 block's jitter pixel
 * (`reflectionJitter`): its resolved value was interpolated from its neighbours' rays, so its window,
 * less precise, is twice as wide, and it takes its resolved value at one over the count
 * plus four — over a few images it converges to a properly upscaled result.
 */
export const REFLECTION_TEMPORAL_WGSL = wgslBlock(
  'REFLECTION_TEMPORAL_WGSL',
  [
    REFLECTION_LAYER_WGSL,
    REFLECTION_TILES_WGSL,
    REFLECTION_SURFACES_WGSL,
    REFLECTION_TEXEL_WGSL,
    ACCUMULATION_WGSL,
    // YCoCg and back: the clamp's box is tighter around luminance and chroma than around RGB.
    YCOCG_WGSL,
    ndcToPixel,
    pixelToNdc,
    slabPerspective,
    SURFACE_PAST_WGSL,
    STILL_PAST_WGSL,
    REFLECTION_VECTORS_WGSL,
    SCREEN_PAST_WGSL,
    interleavedGradientNoise,
    makeFinite,
    makeFinite3,
  ],
  `@group(0) @binding(${B.temporalIn}) var temporalIn:texture_2d<u32>;
@group(0) @binding(${B.historyIn}) var historyIn:texture_2d<u32>;
@group(0) @binding(${B.historyOut}) var historyOut:texture_storage_2d<${REFLECTION_HISTORY_FORMAT},write>;
/** The tile's resolved pixels and their border, denoised, in YCoCg, their weight in \`w\`, as halves. */
var<workgroup> temporalShared:array<vec2u,${SHARED * SHARED}>;
fn temporalShare(s:vec2i)->vec4f{
 let p=temporalShared[u32(s.y)*${SHARED}u+u32(s.x)];
 return vec4f(unpack2x16float(p.x),unpack2x16float(p.y));
}
/** Stages the resolved pixels of the tile at pixel \`origin\` and their border, thread \`lane\`'s share,
 *  a fixed count of turns: the window's corners and the pixels past the viewport weigh nothing. */
fn temporalStage(origin:vec2i,lane:u32){
 let size=vec2i(reflectionViewport());
 for(var turn=0u;turn<${ceilDiv(SHARED * SHARED, REFLECTION_SIDE * REFLECTION_SIDE)}u;turn++){
  let i=lane+turn*${REFLECTION_SIDE * REFLECTION_SIDE}u;
  if(i<${SHARED * SHARED}u){
   let s=vec2i(i32(i%${SHARED}u),i32(i/${SHARED}u));
   let at=origin+s-vec2i(${BORDER});
   let corner=(s.x==0||s.x==${SHARED - 1})&&(s.y==0||s.y==${SHARED - 1});
   var v=vec4f(0.0);
   if(!corner&&all(at>=vec2i(0))&&all(at<size)){
    let t=textureLoad(temporalIn,at,0).xy;
    if(freshValid(t)){v=vec4f(toYcocg(reflectionDenoised(texelRadiance(t))),1.0);}
   }
   temporalShared[i]=vec2u(pack2x16float(v.xy),pack2x16float(v.zw));
  }
 }
}
/** A window of the neighbourhood around the pixel of the tile \`local\` whose own
 *  value is \`centre\`: its mean, the centre, and its extent, in YCoCg. */
struct TemporalWindow{centre:vec3f,extent:vec3f,}
fn temporalWindow(local:vec2u,centre:vec3f)->TemporalWindow{
 var sum=centre;
 var square=centre*centre;
 var n=1.0;
 for(var k=0;k<25;k++){
  let o=vec2i(k%5-2,k/5-2);
  if((abs(o.x)==2&&abs(o.y)==2)||all(o==vec2i(0))){continue;}
  let v=temporalShare(vec2i(local)+vec2i(${BORDER})+o);
  sum+=v.xyz;
  square+=v.xyz*v.xyz;
  n+=v.w;
 }
 let m=sum/n;
 return TemporalWindow(m,reflectionView.denoise.y*sqrt(max(square/n-m*m,vec3f(0.0))));
}
/** The words the velocity stage drew at the pixel \`coord\` (\`temporalVectors\`), held within its texture. */
fn temporalVectorsAt(coord:vec2i)->vec4u{
 let last=vec2i(textureDimensions(temporalVectors))-vec2i(1);
 return textureLoad(temporalVectors,clamp(coord,vec2i(0),last),0);
}
/** How far, in device position, the surface of the pixel \`coord\` moves by itself beyond the camera's
 *  motion, from the vector the velocity stage drew (\`temporalVectors\`): where the camera alone puts the
 *  surface's point in the last image (\`stillPast\` of \`camera\`, the point's clip position through the last
 *  view-projection) less where the vector says it stood (\`surfacePast\`: the pixel's centre less the vector) —
 *  what a history is carried by in the last image where the pixel is dynamic. Both lie where the history is
 *  read (\`temporalHistory\`), the change of jitter between the two images taken out by the one function every
 *  reprojection shares: the vectors, drawn without a jitter, carry the pixel's centre there, so the difference
 *  holds none. Zero for a pixel that moves by the camera alone, and for the transparents' front surface,
 *  which has no vector. */
fn temporalOwnMotion(coord:vec2i,camera:vec4f)->vec2f{
 if(REFLECTION_LAYER!=0u){return vec2f(0.0);}
 let word=temporalVectorsAt(coord).r;
 let still=stillPast(camera);
 return still-surfacePast(word,pixelToNdc(vec2f(coord)+vec2f(0.5),vec2f(reflectionViewport())),still);
}
/** How far, in device depth, the surface of the pixel \`coord\` moves by itself beyond the camera's motion: the depth step the velocity stage
 *  drew in its flags word (\`depthStepOf\`) less the depth the camera alone takes off the surface, \`nowZ\` its device depth in this image
 *  less \`cameraZ\` the device depth of its point in the last view-projection. Zero for a pixel that moves by the camera alone, and for
 *  the transparents' front surface. */
fn temporalOwnDepth(coord:vec2i,nowZ:f32,cameraZ:f32)->f32{
 if(REFLECTION_LAYER!=0u){return 0.0;}
 let words=temporalVectorsAt(coord);
 if(!hasOwnMotion(words.r)){return 0.0;}
 return depthStepOf(words.g)-(nowZ-cameraZ);
}
/** A history: its radiance in the denoiser's space, its luminance's second moment there, its count,
 *  whether it holds, and whether it was read at rest — a still view's one texel, which softens nothing. */
struct TemporalHistory{radiance:vec3f,moment:f32,count:f32,valid:bool,still:bool,}
/** Whether the history texel \`t\` holds one the read keeps: one that holds, of the surface the read expects — its depth within
 *  \`threshold\` of \`depth\`, the depth the read expects that surface at in the last view, as a share of it (none kept where it expects
 *  none, a depth of zero). */
fn temporalKeeps(t:vec4u,depth:f32,threshold:f32)->bool{
 return historyValid(t)&&abs(historyDepth(t)-depth)<depth*threshold;
}
/** The history of the point the last image saw at \`clip\` (its position through the last view-projection), carried by the surface's
 *  own motion \`own\` (\`temporalOwnMotion\`), its texels kept where they hold the surface the read expects there (\`temporalKeeps\`): its
 *  depth within the history's distance threshold of \`depth\` — the pixel's own surface's, or, for the hit's history, the mirror's plane's
 *  where the last eye saw it (\`temporalMirrorDepth\`) —, the threshold jittered by the image's \`noise\` and widened as the surface of
 *  normal \`N\`, seen from \`V\`, turns edge-on. A point within \`REFLECTION_STILL_READ\` of a texel's centre, a still view's, reads that
 *  texel alone; any other its four, bilinearly. */
fn temporalHistory(clip:vec4f,own:vec3f,depth:f32,N:vec3f,V:vec3f,noise:f32)->TemporalHistory{
 var held=TemporalHistory(vec3f(0.0),0.0,0.0,false,false);
 if(clip.w<=0.0){return held;}
 let size=reflectionView.radiance.xy;
 let screen=ndcToPixel(stillPast(clip)-own.xy,size);
 if(any(screen<vec2f(0.0))||any(screen>size)){return held;}
 let at=clamp(screen,vec2f(0.51),size-vec2f(0.51))-vec2f(0.5);
 let corner=vec2i(floor(at));
 let f=at-floor(at);
 let threshold=reflectionView.denoise.z*mix(0.5,1.5,noise)/clamp(dot(V,N),0.1,1.0);
 let nearest=round(at);
 if(all(abs(at-nearest)<vec2f(REFLECTION_STILL_READ))){
  let t=textureLoad(historyIn,vec2i(nearest),0);
  if(!temporalKeeps(t,depth,threshold)){return held;}
  return TemporalHistory(reflectionDenoised(texelRadiance(t.xy)),historyMoment(t),historyCount(t),true,true);
 }
 var sum=vec3f(0.0);
 var moment=0.0;
 var weights=0.0;
 var count=0.0;
 var kept=false;
 for(var k=0u;k<4u;k++){
  let o=vec2u(k&1u,k>>1u);
  let t=textureLoad(historyIn,corner+vec2i(o),0);
  if(!temporalKeeps(t,depth,threshold)){continue;}
  let w=mix(1.0-f.x,f.x,f32(o.x))*mix(1.0-f.y,f.y,f32(o.y));
  kept=kept||w>0.01;
  sum+=w*reflectionDenoised(texelRadiance(t.xy));
  moment+=w*historyMoment(t);
  count+=w*historyCount(t);
  weights+=w;
 }
 if(!kept){return held;}
 return TemporalHistory(sum/weights,moment/weights,count/weights,true,false);
}
/** The point the reflection at \`P\`, seen from \`V\`, seems to lie at, its ray's hit \`hit\` metres on: the hit's distance on beyond \`P\`
 *  along the pixel's view ray, where a flat mirror shows its hit — the hit's image across the mirror's plane —, under either projection.
 *  Not at the depth plus the hit's distance: that point lies further by the hit's distance times 1 / cos θ − 1, θ the pixel's angle off
 *  the view's axis, and a moving eye would read its history beside the reflection's. */
fn temporalHitPoint(P:vec3f,V:vec3f,hit:f32)->vec3f{return P-V*hit;}
/** The linear depth, in the last view, at which the last image saw the plane of the mirror at \`P\`, of normal \`N\`, where its hit's
 *  image \`image\` lies on that image's screen: the line from the last eye — \`ReflectionView.radianceInverse\`'s third column, a homogeneous
 *  point, a direction under an orthographic projection — to the image crosses the plane there. A history texel at that place holds that
 *  depth where the last image saw the same mirror there; an occluder's, another surface's, does not, and its reflection is not this
 *  mirror's. Arithmetic alone, the eye's words beside the last view-projection. None (zero) where the line runs along the plane or meets it
 *  behind the last eye. */
fn temporalMirrorDepth(P:vec3f,N:vec3f,image:vec3f)->f32{
 let eye=reflectionView.radianceInverse[2];
 let ray=image*eye.w-eye.xyz;
 let along=dot(ray,N);
 if(along==0.0){return 0.0;}
 let crossing=reflectionView.radianceViewProj*vec4f(image+ray*(dot(P-image,N)/along),1.0);
 if(crossing.w<=0.0){return 0.0;}
 return reflectionLinearDepth(crossing);
}
/** The share of the motion of a hit's image on the last image's screen, relative to its mirror's, that the flat mirror's image
 *  (\`temporalHitPoint\`) misplaces where the mirror at \`P\`, of normal \`N\`, seen at the pixel \`coord\` \`depth\` metres down the view,
 *  curves — its hit \`hit\` metres on. Along each axis of the screen, the neighbour on the side nearer flat (the other may be another
 *  surface): the mirror's curvature there, the change of its normal along the step to it over the step's length squared, convex
 *  positive, sets the power g = 2 · curvature · hit, and a mirror of that power shows the hit hit / (1 + g) behind it rather than hit — a
 *  car door of a 2 m radius shows a facade 30 m off about 1 m behind it. Its image then moves on the screen as a point at that distance
 *  does: the share of the flat image's motion it misses is |1/near − 1/far| / |1/depth − 1/far| under a perspective (the parallax of the
 *  three distances along the pixel's ray), |g / (1 + g)| under an orthographic projection; past the mirror's focus (1 + g at or under
 *  zero) the image is anywhere: the whole motion and more. The larger share of the two axes. Ripples of a normal map count as curvature:
 *  their reflection is no flat mirror's either. */
fn temporalCurvedShare(coord:vec2i,P:vec3f,N:vec3f,depth:f32,hit:f32)->f32{
 let last=vec2i(reflectionViewport())-vec2i(1);
 var worst=0.0;
 for(var axis=0;axis<2;axis++){
  var bend=0.0;
  var seen=false;
  for(var side=-1;side<=1;side+=2){
   let at=clamp(coord+select(vec2i(0,side),vec2i(side,0),axis==0),vec2i(0),last);
   if(all(at==coord)){continue;}
   let step=surfacePointAt(REFLECTION_LAYER,at)-P;
   let span=dot(step,step);
   if(!(span>0.0)){continue;}
   let g=2.0*hit*dot(normalize(surfaceNormalAt(at).xyz)-N,step)/span;
   if(!seen||abs(g)<abs(bend)){bend=g;}
   seen=true;
  }
  if(!seen){continue;}
  if(1.0+bend<=0.001){return 1000.0;}
  let far=depth+hit;
  let near=depth+hit/(1.0+bend);
  let share=select(abs(bend/(1.0+bend)),abs(1.0/near-1.0/far)/max(abs(1.0/depth-1.0/far),1e-30),slabPerspective(reflectionView.slab));
  worst=max(worst,share);
 }
 return worst;
}
/** What the accumulation knows of the motion of a near mirror's hit since the last image: whether it knows it (\`known\`), and how far
 *  the hit's image (\`temporalHitPoint\`) moved by the hit's own motion (\`shift\`, in the world). */
struct TemporalHitMotion{known:bool,shift:vec3f,}
/** The motion of the hit of the pixel \`coord\`, its point \`P\` seen from \`V\`, its lobe's normal \`N\`, its ray met \`hit\` metres on
 *  along the mirror direction:
 *  - unknown on a mirror that moves by itself (its vector says so: its reflection moves by the mirror's motion mirrored, which the
 *    surface's own motion follows only roughly) and on the transparents' front surface, which has no vector;
 *  - still for a ray that met nothing within the longest ray a texel holds (\`REFLECTION_DISTANCE_MAX\`, within a half's step there):
 *    the environment, which no object moves;
 *  - unknown where the hit is not on this image's screen — behind the eye, past its edge — or lies behind something there, the depth
 *    seen at its pixel not its own within the history's distance threshold: no vector tells its motion;
 *  - still where its pixel's vector says it moves by the camera alone;
 *  - followed where it says it moves by itself: where it stood — its pixel's past by the one reading of a point's past (\`screenPast\`),
 *    the change of jitter it puts back (\`stillPast\`'s) taken off so that it lies in the last image's own raster, taken back to the
 *    world through the last view's inverse (\`ReflectionView.radianceInverse\`), exactly —, the hit less it, mirrored across the
 *    mirror's plane. */
fn temporalHitMotion(coord:vec2i,P:vec3f,V:vec3f,N:vec3f,hit:f32)->TemporalHitMotion{
 let unknown=TemporalHitMotion(false,vec3f(0.0));
 let still=TemporalHitMotion(true,vec3f(0.0));
 if(REFLECTION_LAYER!=0u||hasOwnMotion(temporalVectorsAt(coord).r)){return unknown;}
 if(hit>=REFLECTION_DISTANCE_MAX-0.5){return still;}
 let H=P+reflect(-V,N)*hit;
 let clip=reflectionView.viewProj*vec4f(H,1.0);
 if(clip.w<=0.0){return unknown;}
 let size=vec2f(reflectionViewport());
 let ndc=clip.xy/clip.w;
 let S=ndcToPixel(ndc,size);
 if(any(S<vec2f(0.0))||any(S>=size)){return unknown;}
 let depth=reflectionLinearDepth(clip);
 if(abs(reflectionLinearOfDevice(surfaceDepthAt(0u,vec2i(S)))-depth)>=depth*reflectionView.denoise.z){return unknown;}
 if(!hasOwnMotion(temporalVectorsAt(vec2i(S)).r)){return still;}
 let past=screenPast(temporalVectors,H,S,clip.z/clip.w);
 // Its device position in the last image's raster: \`screenPast\` puts this image's jitter in place of the last one's, as \`stillPast\` does.
 let raster=pixelToNdc(past.pixel,reflectionView.radiance.xy)-stillPast(vec4f(0.0,0.0,0.0,1.0));
 let before=reflectionView.radianceInverse*vec4f(raster,past.z,1.0);
 if(before.w==0.0){return unknown;}
 let own=H-before.xyz/before.w;
 return TemporalHitMotion(true,own-2.0*dot(own,N)*N);
}
/** Whether a lobe of roughness \`rough\` as the material gives it is a near mirror's, traced at full resolution: rougher than a true mirror,
 *  smoother than \`REFLECTION_MIRROR_ROUGHNESS\`, where the history read from the surface holds fewer images than the setting's. */
fn temporalNearMirror(rough:f32)->bool{
 return all(reflectionBlock()==vec2u(1u))&&rough>0.0&&rough<REFLECTION_MIRROR_ROUGHNESS;
}
/** The images a pixel's history holds at most, \`rough\` the roughness of the lobe it traces as the material gives it, \`still\` whether
 *  the history it carries is the one read from its hit, a hit whose motion is known (\`temporalHitMotion\`), read at rest — a still
 *  view's one texel (\`TemporalHistory.still\`): the setting's. At full resolution the short law, two lerped up to the setting's by the
 *  roughness over \`REFLECTION_MIRROR_ROUGHNESS\` (\`reflectionMaxFrames\`), for a history read from the surface, which a mirror's
 *  reflection moves unlike, from a hit whose motion is not known, or read between texels, and for a true mirror's (a roughness of zero)
 *  whatever it is read from; a near mirror's history read at rest, the setting's: a read that softens nothing, its images averaging
 *  noise alone. In motion every history is resampled, each image softening what it holds, and the short law holds: a sharper kernel
 *  keeps more of the noise at every frequency it keeps more of the content at, so no longer law read through it stays as near the
 *  reference as the short one read bilinearly for every share of noise (\`docs/engine/light-that-bounces.md\`). */
fn temporalMostImages(rough:f32,still:bool)->f32{
 let most=reflectionView.denoise.x;
 if(any(reflectionBlock()!=vec2u(1u))){return most;}
 let short=reflectionMaxFrames(most,rough);
 return select(short,most,still&&rough>0.0);
}
/** The history pixel \`coord\` writes, thread \`local\` of its tile, on the surface \`layer\`. */
fn temporalPixel(coord:vec2i,local:vec2u,layer:u32)->vec4u{
 let mine=temporalShare(vec2i(local)+vec2i(${BORDER}));
 if(mine.w<0.5){return vec4u(0u);}
 var lighting=fromYcocg(mine.xyz);
 // The fresh second moment: the resolved luminance squared, in the denoiser's space.
 var moment=luminance(lighting)*luminance(lighting);
 // The lobe's roughness as the material gives it: the bias toward a mirror (\`reflectionSmoothed\`) is the rays', the resolve's and the filter's, not the accumulation's.
 let top=surfaceTopRawAt(coord,surfaceFlagsAt(coord));
 let P=surfacePointAt(layer,coord);
 let V=viewToEye(P);
 var count=0.0;
 if(reflectionView.traced.x!=0u&&reflectionDone(REFLECTION_TEMPORAL)){
  // The interleaved gradient noise at the pixel, the image's turn modulo eight.
  let noise=interleavedGradientNoise(vec2f(coord),f32(reflectionView.temporal.y));
  let camera=reflectionView.radianceViewProj*vec4f(P,1.0);
  let now=reflectionView.viewProj*vec4f(P,1.0);
  let own=select(vec3f(0.0),vec3f(temporalOwnMotion(coord,camera),temporalOwnDepth(coord,now.z/now.w,camera.z/camera.w)),camera.w>0.0&&now.w>0.0);
  // The depth the last image held the pixel's surface at: where the camera puts its point, less its own step where it moves by itself.
  let depth=select(reflectionLinearDepth(camera),reflectionLinearOfDevice(camera.z/camera.w-own.z),own.z!=0.0);
  var fromHit=TemporalHistory(vec3f(0.0),0.0,0.0,false,false);
  // Whether the motion of a near mirror's hit is known: still, or followed on the screen.
  var known=false;
  // The hit's distance, and how far, in pixels of the last image, the place its history is read at lies from the mirror's own.
  var hit=0.0;
  var parallax=0.0;
  // The dominant-direction factor of the lobe it traces, r its roughness: s·(√s + r), s = 1 − r
  // (Lagarde & de Rousiers 2014).
  let s=saturate(1.0-top.w);
  if(s*(sqrt(s)+top.w)>0.5){
   hit=freshHit(textureLoad(temporalIn,coord,0).xy);
   var image=temporalHitPoint(P,V,hit);
   // A near mirror's hit whose motion is known is read where its image stood: at rest, its one texel, the setting's images. Any other
   // where a still hit's image would stand, under the short law.
   if(temporalNearMirror(top.w)){
    let motion=temporalHitMotion(coord,P,V,top.xyz,hit);
    known=motion.known;
    image-=motion.shift;
   }
   // Its texels kept where they hold this mirror: the depth the last eye saw its plane at there, moved by the mirror's own step.
   let plane=temporalMirrorDepth(P,top.xyz,image);
   let mirror=select(0.0,plane+depth-reflectionLinearDepth(camera),plane>0.0);
   let imageClip=reflectionView.radianceViewProj*vec4f(image,1.0);
   fromHit=temporalHistory(imageClip,own,mirror,top.xyz,V,noise);
   if(imageClip.w>0.0&&camera.w>0.0){parallax=length((stillPast(imageClip)-stillPast(camera))*0.5*reflectionView.radiance.xy);}
  }
  let fromSurface=temporalHistory(camera,own,depth,top.xyz,V,noise);
  if(fromSurface.valid||fromHit.valid){
   let reconstructed=any(vec2u(coord)%reflectionBlock()!=reflectionJitter(vec2u(coord)/reflectionBlock()));
   let window=temporalWindow(local,mine.xyz);
   let hitY=toYcocg(fromHit.radiance);
   let surfaceY=toYcocg(fromSurface.radiance);
   // The surface's history whole where the hit has none, the hit's alone where the surface has none (never weighed against its black).
   var alpha=0.0;
   if(fromSurface.valid&&length(window.centre-hitY)>length(window.centre-surfaceY)+0.01/max(view.preExposure.x,REFLECTION_EPSILON)){alpha=0.8;}
   alpha=select(1.0,alpha,fromHit.valid);
   let history=mix(hitY,surfaceY,alpha);
   // The history's second moment, by the share of the history chosen: carried into the moment it stores as it is.
   let heldMoment=mix(fromHit.moment,fromSurface.moment,alpha);
   let extent=window.extent*select(1.0,2.0,reconstructed);
   let lo=window.centre-extent;
   let hi=window.centre+extent;
   let clamped=mix(clamp(hitY,lo,hi),clamp(surfaceY,lo,hi),alpha);
   let least=vec3f(REFLECTION_CLAMP_FLOOR/max(view.preExposure.x,REFLECTION_EPSILON));
   let trust=0.75*saturate(1.0-length(abs(clamped-history)/max(extent,least)))+0.25;
   // The history chosen: the surface's past 0.5 of it, else the hit's alone, whose count it carries.
   let surfaceChosen=alpha>0.5;
   let held=select(fromHit.count,fromSurface.count,surfaceChosen);
   var most=temporalMostImages(top.w,known&&fromHit.still&&!surfaceChosen);
   // A mirror's hit's history, read where a flat mirror's image stood, holds no more images than keep it within half a pixel of where the
   // curved mirror's image stood: a history of n images under a misplacement of e pixels an image lags (n − 1) e behind it.
   if(!surfaceChosen&&parallax>0.0&&REFLECTION_LAYER==0u&&top.w<REFLECTION_MIRROR_ROUGHNESS){
    let misplaced=parallax*temporalCurvedShare(coord,P,top.xyz,surfaceLinearDepth(P),hit);
    if(misplaced>0.0){most=min(most,1.0+0.5/misplaced);}
   }
   count=accumulationCount(held*trust,1.0,most);
   let fresh=1.0/(count+select(0.0,4.0,reconstructed));
   let kept=fromYcocg(clamped);
   moment=mix(heldMoment,moment,fresh);
   lighting=mix(kept,lighting,fresh);
  }
 }
 // Neither an infinity nor a NaN reaches the history: the radiance and its moment are made finite, then held above zero.
 return historyPack(reflectionLinear(max(makeFinite3(lighting),vec3f(0.0))),surfaceLinearDepth(P),max(makeFinite(moment),0.0),count);
}
@compute @workgroup_size(${REFLECTION_SIDE},${REFLECTION_SIDE})
fn temporalSurface(@builtin(workgroup_id) tile:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_id) local:vec3u,@builtin(local_invocation_index) lane:u32){
 let t=reflectionTileOf(tile,groups);
 if(t==REFLECTION_NO_TILE){return;}
 let origin=reflectionTileOrigin(t);
 temporalStage(vec2i(origin),lane);
 workgroupBarrier();
 let id=origin+local.xy;
 if(any(id>=reflectionViewport())){return;}
 textureStore(historyOut,id,temporalPixel(vec2i(id),local.xy,REFLECTION_LAYER));
}`,
)
