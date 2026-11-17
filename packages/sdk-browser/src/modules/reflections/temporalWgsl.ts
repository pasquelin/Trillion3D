import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { ndcToPixel } from '../../../../math/src/wgsl/projection.ts'
import { interleavedGradientNoise } from '../../../../math/src/wgsl/sampling.ts'
import { makeFinite, makeFinite3 } from '../../../../math/src/wgsl/integer.ts'
import { REFLECTION_HISTORY_FORMAT } from '../../lighting/reflections/grids.ts'
import { REFLECTION_SIDE } from '../../lighting/reflections/constants.ts'
import {
  REFLECTION_LAYER_WGSL,
  REFLECTION_TILES_WGSL,
  REFLECTION_TRACE_BINDINGS as B,
} from '../../lighting/reflections/trace/traceBindings.ts'
import { REFLECTION_SURFACES_WGSL } from '../../lighting/reflections/surfacesWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from '../../lighting/reflections/texelWgsl.ts'
import { ACCUMULATION_WGSL } from '../../post/taa/accumulationWgsl.ts'
import { YCOCG_WGSL } from '../../post/taa/ycocgWgsl.ts'
import { STILL_PAST_WGSL } from '../../lighting/bounce/screen/vectorsWgsl.ts'
import { REFLECTION_TEMPORAL_WINDOW_WGSL, TEMPORAL_BORDER } from './temporalWindowWgsl.ts'
import { REFLECTION_TEMPORAL_MOTION_WGSL } from './temporalMotionWgsl.ts'
import { REFLECTION_TEMPORAL_READ_WGSL } from './temporalReadWgsl.ts'
import { REFLECTION_TEMPORAL_MIRROR_WGSL } from './temporalMirrorWgsl.ts'
import { REFLECTION_TEMPORAL_BLEND_WGSL } from './temporalBlendWgsl.ts'

/**
 * THE TEMPORAL ACCUMULATION of a surface (`temporalSurface`), a thread a pixel of a resolve tile:
 * each pixel blends its resolved radiance (`temporalIn`, `resolveWgsl.ts`) with its history
 * (`historyIn`, the last image's) and writes the history the next image blends with and the last pass
 * reads (`historyOut`, `bilateralWgsl.ts`). A pixel whose resolve gave nothing writes no history, but at rest, where it hands on the
 * one its texel holds to the next image (`temporalHeld`: a pixel the jitter puts on a rough frame one image, on the glass the next). One
 * rule for every pixel, on every image: a pixel's history is its own, kept or refused by its own
 * surface alone — a change elsewhere in the scene neither shortens nor restarts it. The lobe it reads is the one traced: its roughness
 * biased toward a mirror (`surfaceTopAt`, `reflectionSmoothed`), as the rays are drawn from it (`reflectionCastRay`), the resolve weighs it
 * and the last filter's law reads it. Its parts, each its own block:
 * - the NEIGHBOURHOOD, the window of resolved pixels round the pixel (`temporalWindowWgsl.ts`);
 * - WHAT MOVED since the last image, the surface, the image, the hit, a mover (`temporalMotionWgsl.ts`);
 * - the TWO HISTORIES read, the surface's and the hit's (`temporalReadWgsl.ts`), the hit's where its mirror shows it
 *   (`temporalMirrorWgsl.ts`);
 * - the CLAMP of each to the neighbourhood's box and the BLEND (`temporalBlendWgsl.ts`).
 *
 * A RECONSTRUCTED SAMPLE is a pixel that is not the pixel its block's ray was cast from (`reflectionPickedPixel`: the block's jitter pixel,
 * held to the viewport — the last column's or row's of an odd width or height) and holds no ray of its own (`resolvedOwn`,
 * `temporalReconstructed`): its resolved value was interpolated from
 * its neighbours' rays, so its window, less precise, is twice as wide, and it takes its resolved value at one over the count
 * plus four — over a few images it converges to a properly upscaled result. A pixel whose light is its own ray's alone — a block's
 * other pixel where the block casts their own rays (`../../lighting/reflections/resolveWgsl.ts`, `resolveOwnRay`) — is held and blended
 * as a pixel of a block of one, and keeps the law of a pixel that holds its own ray (`temporalMostImages`).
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
    STILL_PAST_WGSL,
    interleavedGradientNoise,
    makeFinite,
    makeFinite3,
    REFLECTION_TEMPORAL_WINDOW_WGSL,
    REFLECTION_TEMPORAL_MOTION_WGSL,
    REFLECTION_TEMPORAL_READ_WGSL,
    REFLECTION_TEMPORAL_MIRROR_WGSL,
    REFLECTION_TEMPORAL_BLEND_WGSL,
  ],
  `@group(0) @binding(${B.historyOut}) var historyOut:texture_storage_2d<${REFLECTION_HISTORY_FORMAT},write>;
/** Whether the pixel \`coord\`, its resolved texel \`resolved\`, is a reconstructed sample: not the pixel its block's ray was cast from
 *  (\`reflectionPickedPixel\`), its light not its own ray's. */
fn temporalReconstructed(coord:vec2i,resolved:vec2u)->bool{
 return !resolvedOwn(resolved)&&any(vec2u(coord)!=reflectionPickedPixel(vec2u(coord)/reflectionBlock()));
}
/** The history pixel \`coord\` writes, thread \`local\` of its tile, on the surface \`layer\`. */
fn temporalPixel(coord:vec2i,local:vec2u,layer:u32)->vec4u{
 let mine=temporalShare(vec2i(local)+vec2i(${TEMPORAL_BORDER}));
 // Whether the rays round the pixel went through a place a mover left (\`temporalLeftAround\`), read where the list is this image's alone.
 let left=reflectionMoversListed()&&temporalLeftAround(local);
 if(mine.w<0.5){return temporalHeld(coord,layer,left);}
 var lighting=fromYcocg(mine.xyz);
 // The fresh second moment: the resolved luminance squared, in the denoiser's space; a restart's carries its rays' spread too (below).
 var moment=luminance(lighting)*luminance(lighting);
 // The lobe as it is traced: its roughness biased toward a mirror (\`reflectionSmoothed\`), the rays', the resolve's and the last filter's.
 let top=surfaceTopAt(coord,surfaceFlagsAt(coord));
 let P=surfacePointAt(layer,coord);
 let V=viewToEye(P);
 var count=0.0;
 // The images in a row its history has stood settled, this one included (\`historySettled\`): none but where it settles.
 var settledRun=0u;
 // Whether the pixel's hit moves by itself and was followed (\`temporalHitMotion\`), or the light the resolve gave it is, whole or in part,
 // that of a surface that moves by itself (\`freshMoves\`: a texel it weighs, its own ray's or a neighbour's, took a mover's light): what
 // its history is told it reflected (\`historyPack\`). Judged by its own ray alone, a pixel that borrowed the mover's light from its
 // neighbours' rays was told it reflected none, and kept that light once the mover had left it.
 var moverHit=false;
 // Whether the history kept carries a mover's mark into the light it blends (\`historyMover\`, by the share of it each history keeps): the
 // mark lasts while the history does, a restart clearing it, so a mover that stops and stands keeps its light marked.
 var carried=false;
 if(reflectionView.traced.x!=0u&&reflectionDone(REFLECTION_TEMPORAL)){
  // The interleaved gradient noise at the pixel, the image's turn modulo eight.
  let noise=interleavedGradientNoise(vec2f(coord),f32(reflectionView.temporal.y));
  // The history's distance threshold, jittered by the noise; widened as the surface turns edge-on where the depth read is its own at
  // a point a texel's centre may lie a pixel from.
  let threshold=reflectionView.denoise.z*mix(0.5,1.5,noise);
  let widened=threshold/clamp(dot(V,top.xyz),0.1,1.0);
  let size=reflectionView.radiance.xy;
  let camera=reflectionView.radianceViewProj*vec4f(P,1.0);
  let now=reflectionView.viewProj*vec4f(P,1.0);
  let own=select(vec3f(0.0),vec3f(temporalOwnMotion(coord,camera),temporalOwnDepth(coord,now.z/now.w,camera.z/camera.w)),camera.w>0.0&&now.w>0.0);
  // The depth the last image held the pixel's surface at: where the camera puts its point, less its own step where it moves by itself.
  let depth=select(reflectionLinearDepth(camera),reflectionLinearOfDevice(camera.z/camera.w-own.z),own.z!=0.0);
  // Where the last image drew a point: where it is read, less the change of jitter \`stillPast\` puts back.
  let jitterMoved=stillPast(vec4f(0.0,0.0,0.0,1.0));
  var fromHit=TemporalHistory(vec3f(0.0),0.0,0.0,false,false,false,0u);
  // Whether the motion of the pixel's hit is known: still, or followed on the screen; and whether it was followed, moving by itself.
  var known=false;
  var followed=false;
  // The most images a mirror's hit's read can hold (\`temporalCurvedRead\`): none bound but on a curved mirror in motion.
  var held=1e30;
  // Whatever the lobe, whether its light is a mover's: a history that reads no hit is told so too.
  let resolved=textureLoad(temporalIn,coord,0).xy;
  moverHit=freshMoves(resolved);
  // The dominant-direction factor of the lobe it traces, r its roughness: s·(√s + r), s = 1 − r
  // (Lagarde & de Rousiers 2014).
  let s=saturate(1.0-top.w);
  if(s*(sqrt(s)+top.w)>0.5){
   let hit=freshHit(resolved);
   var image=temporalHitPoint(P,V,hit);
   // A hit whose motion is known is read where its image stood, whatever the lobe — a hit moving by itself followed, the history then
   // carried by following it alone —; a near mirror's so known holds, at rest, the setting's images. Any other where a still hit's image
   // would stand, a near mirror's under the short law.
   let motion=temporalHitMotion(coord,P,V,top.xyz,hit);
   known=motion.known;
   followed=motion.moves;
   moverHit=moverHit||followed;
   image-=motion.shift;
   let imaged=reflectionView.radianceViewProj*vec4f(image,1.0);
   // A mirror's lobe in motion reads its neighbours: its curvature and the plane of its geometry, against which its texels are held
   // to the threshold itself. A still image reads none, nor a mirror whose point and image the last eye saw along one line (a still
   // eye's, though something else in the image moves: \`temporalAligned\`) — the image of any power stands at that place, and a bound
   // measured there held a grazing pane whose neighbours' normals turn by a tenth of a degree to one image —, its mirror flat, its plane
   // through its point, which its own texel holds; a rougher lobe neither: its plane faces the eye through its point — the surface's
   // depth, as its own history is read, the threshold widened as the surface's —, never the lobe's normal, which a normal map may turn
   // edge-on and put the plane anywhere a texel away.
   let measured=!(reflectionImageStill()||temporalAligned(camera,imaged))&&top.w<REFLECTION_MIRROR_ROUGHNESS;
   var mirror=TemporalMirror(vec2f(0.0),V);
   if(measured){mirror=temporalMirrorOf(coord,P,top.xyz,V,hit);}
   let read=temporalCurvedRead(camera,imaged,mirror.bend,dot(V,top.xyz));
   held=read.images;
   // Its texels kept where they hold this mirror: the depth the last eye saw its plane at there, moved by the mirror's own step.
   if(read.valid){
    let kept=select(widened,threshold,measured);
    let expect=TemporalExpect(depth-reflectionLinearDepth(camera),temporalPlaneOf(P,mirror.normal),true,kept);
    fromHit=temporalHistory(ndcToPixel(read.past-own.xy,size),ndcToPixel(read.past-jitterMoved-own.xy,size),expect);
   }
  }
  var fromSurface=TemporalHistory(vec3f(0.0),0.0,0.0,false,false,false,0u);
  if(camera.w>0.0){
   let expect=TemporalExpect(depth,TemporalPlane(vec3f(0.0),0.0),false,widened);
   let past=stillPast(camera)-own.xy;
   fromSurface=temporalHistory(ndcToPixel(past,size),ndcToPixel(past-jitterMoved,size),expect);
  }
  // A history that reflected what moves by itself holds it where it stood: on an image what it reflected may have moved — a ray round the
  // pixel went through a place a mover left (\`temporalMoverMoved\`) —, the surface's, which follows the surface, never stands for it; the
  // hit's only where this image's light still holds a mover. Where the mover's reflection left the pixel, neither is kept: no trail of it.
  // On an image where it did not move — it stopped, it stands, another mover elsewhere moved —, both are kept, their mark with them: the
  // light it left while it stood is told so when it leaves, however long it stood. A history no mark tells is kept, held to the
  // neighbourhood's box like any other: no ray it weighed ever met a mover, and a restart showed a young history's grain over a band of
  // the plate at every place a mover left.
  if(fromSurface.mover||fromHit.mover){
   let moved=temporalMoverMoved(left);
   if(fromSurface.mover&&moved){fromSurface.valid=false;}
   if(fromHit.mover&&!moverHit&&moved){fromHit.valid=false;}
  }
  if(fromSurface.valid||fromHit.valid){
   let reconstructed=temporalReconstructed(coord,resolved);
   let window=temporalWindow(local,mine.xyz);
   let hitY=toYcocg(fromHit.radiance);
   let surfaceY=toYcocg(fromSurface.radiance);
   // The lobe's share of a mirror: one less its roughness over \`REFLECTION_MIRROR_ROUGHNESS\`.
   let mirrorShare=1.0-saturate(top.w/REFLECTION_MIRROR_ROUGHNESS);
   // The surface's history whole where the hit has none, the hit's alone where the surface has none (never weighed against its black).
   // Where both hold, the surface's 0.8 of it where the hit's lies farther from the window's centre, for a lobe whose light follows its
   // surface about as much as its hit; less by the lobe's share of a mirror, none for a true mirror: a mirror's light is its hit's, which
   // the surface's history, read where the surface stood, shows only where nothing the mirror reflects differs from its neighbour — under
   // a moving eye it brought a reflection's edge from where the surface had seen it, which the 3 × 3 round an edge holds.
   var alpha=0.0;
   if(fromSurface.valid&&length(window.centre-hitY)>length(window.centre-surfaceY)+0.01/max(view.preExposure.x,REFLECTION_EPSILON)){alpha=0.8*(1.0-mirrorShare);}
   alpha=select(1.0,alpha,fromHit.valid);
   carried=(fromHit.valid&&fromHit.mover&&alpha<1.0)||(fromSurface.valid&&fromSurface.mover&&alpha>0.0);
   let history=mix(hitY,surfaceY,alpha);
   // The history's second moment, by the share of the history chosen, and its spread round the history's own luminance: what of the
   // moment is the history's noise, not its light.
   let heldMoment=mix(fromHit.moment,fromSurface.moment,alpha);
   let heldLuminance=luminance(fromYcocg(history));
   let heldSpread=max(heldMoment-heldLuminance*heldLuminance,0.0);
   // The history chosen: the surface's past 0.5 of it, else the hit's alone, whose count it carries; read at rest or not.
   let surfaceChosen=alpha>0.5;
   let atRest=select(fromHit.still,fromSurface.still,surfaceChosen);
   // At rest the window's centre swings, image after image, by as much as one pixel's own noise wherever its pixels share their rays,
   // past the window's extent: the box reaches the setting's deviations of the history's own noise round it, at the window's light —
   // as much where the light holds, less as it falls, none on a light gone out —, so a converged history is not clamped by the noise.
   // A rough lobe's alone, none for a true mirror, between by the lobe's share of a mirror: a mirror's ray is its own pixel's, shared with
   // no neighbour, so the 3 × 3 round it holds its answers' mean, and a widening by its own spread only ever kept what this image no
   // longer shows — where a mover's reflection had stood, the light it left there, swelling the very spread that kept it (a thin outline
   // along the old silhouette, the setting's images long).
   let centreLuminance=luminance(fromYcocg(window.centre));
   let atLight=saturate(centreLuminance/max(heldLuminance,REFLECTION_EPSILON));
   let scatter=select(0.0,reflectionView.denoise.y*sqrt(heldSpread)*atLight*(1.0-mirrorShare),atRest);
   let spread=window.extent*select(1.0,2.0,reconstructed);
   let extent=max(spread,vec3f(scatter));
   // The box: the mean ± the extent for a rough lobe, the 3 × 3's least and most for a mirror, between by the roughness, at rest no
   // nearer the centre than the scatter.
   let clamped=temporalHeldTo(hitY,surfaceY,alpha,temporalBox(window,spread,scatter,mirrorShare));
   let least=vec3f(REFLECTION_CLAMP_FLOOR/max(view.preExposure.x,REFLECTION_EPSILON));
   let trust=0.75*saturate(1.0-length(abs(clamped-history)/max(extent,least)))+0.25;
   // A history counts at least the image that wrote it: one a restart wrote (no history kept there) counts none, the last filter's
   // youngest (\`bilateralTop\`), yet holds that image's light. Counted as none, the fresh light was taken whole and the image the pixel
   // restarted on dropped: its block's jitter pixel one image's rays, its neighbours four fifths of the last, a grain behind a mover.
   let chosen=max(select(fromHit.count,fromSurface.count,surfaceChosen),1.0);
   // Whichever history is chosen, no more images than the hit's read can hold: the count never flips with the chooser; a mirror's light
   // that is a mover's, its own image (\`temporalMostImages\`).
   let most=min(temporalMostImages(top.w,known&&fromHit.still&&!surfaceChosen,moverHit,resolvedOwn(resolved)),held);
   // Settled: read at rest, the hit not followed moving, the surface's own stillness told (the front surface's where its layer moves
   // by nothing of its own, \`frontStillAt\`), the box this image alone draws leaving it where it was. Its rays' answers turn image after image between what
   // the per-image draws pick — a hit or the next stage, the screen's light or the cache's, a step of the march — and a still eye's jitter, whose cycle is prime, never
   // repeats them in step: an average of twelve images keeps a third of a toggle's swing. Settled, a history gains an image up to the
   // setting's for each turn of the view's noise (\`temporalRestImages\`), never shortened while it stays so but to what its hit's read can
   // hold; any clamp, any motion, cuts it back to the setting's before its trust, as before. The widening at rest is the history's own
   // spread, which a leftover it carries swells by as much as the leftover: a history never vouches for itself, so one the widening
   // alone keeps from the clamp holds the setting's images at most and a leftover falls by the setting's law — where it settled, a
   // mirror kept a reflection that had left it for hundreds of images. A settled history grows past the setting's only once it stood
   // settled longer than the setting's law takes to forget what it held before (\`ReflectionView.forgetImages\`, \`historySettled\`): until
   // then, the setting's. What the eye's motion left in it — an edge resampled between texels, a reflection read from a place the
   // mirror's neighbours hold too — lies within the box an edge's 3 × 3 draws, which tells it from nothing, and a history that grew from
   // the image the eye stopped at kept its count over its count and the images since of it: 12 / 82 at the 70 images twelve forget in,
   // where the setting's law keeps under a display's step.
   let still=atRest&&!moverHit&&(layer==0u||frontStillAt(coord))&&all(clamped==history);
   let settled=still&&all(temporalHeldTo(hitY,surfaceY,alpha,temporalBox(window,spread,0.0,mirrorShare))==history);
   if(settled){settledRun=select(fromHit.settled,fromSurface.settled,surfaceChosen)+1u;}
   if(settled&&f32(settledRun)>reflectionView.forgetImages){count=min(min(chosen+1.0,max(temporalRestImages(most,mirrorShare),chosen)),held);}
   else if(still){count=min(min(chosen+1.0,reflectionView.denoise.x),held);}
   else{count=accumulationCount(min(chosen,reflectionView.denoise.x)*trust,1.0,most);}
   let fresh=1.0/(count+select(0.0,4.0,reconstructed));
   // The moment carried with the light the clamp left the history at: its spread kept round that luminance, so a light that changed is
   // never taken for the history's noise.
   let clampedLuminance=luminance(fromYcocg(clamped));
   moment=mix(heldSpread+clampedLuminance*clampedLuminance,moment,fresh);
   lighting=temporalBlend(fromYcocg(clamped),lighting,fresh,top.w);
  }
  else if(top.w>0.0){
   // A restart, no history kept: its moment holds the noise this image's rays round it show (\`temporalRaysSpread\`), a rough lobe's —
   // none for a true mirror, whose rays carry no lobe's noise, a share between by the roughness over \`REFLECTION_MIRROR_ROUGHNESS\`.
   // Seeded with its light alone, its spread none, a restarted history at rest was held within the window's extent alone, which the
   // centre of pixels sharing their rays swings past at every image: clamped at every image by more than the extent, its trust a
   // quarter, its count held at 4 / 3 — one image's light and the clamp's — and its moment learning the clamped light's spread alone,
   // never its own noise: a grain behind every place a mover left, until chance let it through, about a second. Its own images measure
   // the spread down (the seed's share falls as one over the count) and the last filter reads it noisy while it holds (\`bilateralTop\`).
   moment+=temporalRaysSpread(coord,layer,P,top.w)*saturate(top.w/REFLECTION_MIRROR_ROUGHNESS);
  }
 }
 // Neither an infinity nor a NaN reaches the history: the radiance and its moment are made finite, then held above zero.
 return historyPack(temporalStored(reflectionLinear(max(makeFinite3(lighting),vec3f(0.0))),coord),surfaceLinearDepth(P),max(makeFinite(moment),0.0),count,moverHit||carried,settledRun);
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
