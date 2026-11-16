import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { ndcToPixel, pixelToNdc, slabPerspective } from '../../../../math/src/wgsl/projection.ts'
import { interleavedGradientNoise } from '../../../../math/src/wgsl/sampling.ts'
import { makeFinite, makeFinite3 } from '../../../../math/src/wgsl/integer.ts'
import { weightedTonemap, weightedUntonemap } from '../../../../math/src/wgsl/youngHistory.ts'
import { REFLECTION_HISTORY_FORMAT } from './grids.ts'
import { REFLECTION_NOISE_TURNS, REFLECTION_SIDE } from './constants.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import {
  REFLECTION_LAYER_WGSL,
  REFLECTION_TILES_WGSL,
  REFLECTION_TRACE_BINDINGS as B,
} from './trace/traceBindings.ts'
import { REFLECTION_SURFACES_WGSL } from './surfacesWgsl.ts'
import { REFLECTION_TEXEL_WGSL } from './texelWgsl.ts'
import { ACCUMULATION_WGSL } from '../../post/taa/accumulationWgsl.ts'
import { YCOCG_WGSL } from '../../post/taa/ycocgWgsl.ts'
import { DITHER_INTO_FLOAT_WGSL, ditherIntoFloat } from '../../post/taa/colorSpaceWgsl.ts'
import {
  SCREEN_PAST_WGSL,
  STILL_PAST_WGSL,
  SURFACE_PAST_WGSL,
} from '../bounce/screen/vectorsWgsl.ts'
import { REFLECTION_VECTORS_WGSL } from './past.ts'
import { surfaceReflects } from '../../materials/surface/surfaceModel.ts'
import { LAYER_APART } from '../../post/taa/reprojectHelpersWgsl.ts'
import { REFLECTION_MOVERS_WGSL } from './moversWgsl.ts'

/** The border of the resolved pixels a tile of the accumulation stages around its own, the
 *  neighbourhood's reach (a 5 × 5 window's half), and the side of what it stages. */
const BORDER = 2
const SHARED = REFLECTION_SIDE + 2 * BORDER

/**
 * THE TEMPORAL ACCUMULATION of a surface (`temporalSurface`), a thread a pixel of a resolve tile:
 * each pixel blends its resolved radiance (`temporalIn`, `resolveWgsl.ts`) with its history
 * (`historyIn`, the last image's) and writes the history the next image blends with and the last pass
 * reads (`historyOut`, `bilateralWgsl.ts`). A pixel whose resolve gave nothing writes no history, but at rest, where it hands on the
 * one its texel holds to the next image (`temporalHeld`: a pixel the jitter puts on a rough frame one image, on the glass the next). One
 * rule for every pixel, on every image: a pixel's history is its own, kept or refused by its own
 * surface alone — a change elsewhere in the scene neither shortens nor restarts it. The lobe it reads is the one traced: its roughness
 * biased toward a mirror (`surfaceTopAt`, `reflectionSmoothed`), as the rays are drawn from it (`reflectionCastRay`), the resolve weighs it
 * and the last filter's law reads it.
 *
 * - NEIGHBOURHOOD: the tile's resolved pixels and a border of two staged once in workgroup memory,
 *   denoised and in YCoCg, as halves (two `pack2x16float` words), corners and
 *   pixels past the viewport left out; a pixel's window, 5 × 5 but its corners, its own resolved value
 *   weighing one, gives their mean, the centre, and `clampScale` standard deviations, the extent, and the least and the most of the
 *   3 × 3 round it, its own included.
 * - TWO HISTORIES: one reprojected from the surface,
 *   the pixel's point `P` through the last image's view-projection (`ReflectionView.radianceViewProj`,
 *   the one previous view of the engine), the change of jitter between the two images taken out (`stillPast`) — carried further by the surface's own motion where the pixel
 *   moves by itself, the vector the velocity stage drew less the camera's (`temporalOwnMotion`) and the depth step it drew
 *   less the camera's (`temporalOwnDepth`), the hit's history by the same motion —, its four texels kept as their depth lies within
 *   the history distance threshold of the reprojected one, jittered by the image's noise and widened as
 *   the surface turns edge-on; and, for a lobe narrow enough that its direction matters more than the
 *   surface's motion (its dominant-direction factor past ½), one reprojected from the hit, where the reflection seems to lie: a flat
 *   mirror's image of the hit, its distance on beyond the surface along the pixel's view ray (`temporalHitPoint`); a curved mirror's,
 *   a mirror's lobe in motion, read per axis of the screen where the image a mirror of that axis's curvature shows stood
 *   (`temporalMirrorOf`, `temporalCurvedRead`) —, its texels kept as they hold this mirror: each one's depth within the threshold, unwidened,
 *   of the depth at which the last eye saw the mirror's plane — the plane its neighbours' points span, whatever its normal map — at that
 *   texel (`temporalPlaneDepth`): a reflected point has no depth of its own to test, but the mirror that shows it has, and a texel an
 *   occluder or another surface held there, even one standing on the mirror, carries another reflection. Either
 *   reads the last image's history inside the last image's drawn size alone
 *   (`ReflectionView.radiance.xy`, its bilinear footprint held within it, so no texel past it bleeds
 *   in), texels without a history left out; none kept, none. A point within `REFLECTION_STILL_READ` of a texel's centre
 *   — a still view's, the change of jitter taken out — reads that texel alone: one read, not four; where that texel holds another
 *   surface (an edge the change of jitter moves the pixel across), the four round where the last image drew the point, bilinearly.
 *   A hit whose motion
 *   is known — still, or moving on the screen, its motion mirrored across the mirror's plane (`temporalHitMotion`) — has its history
 *   read where its image stood, whatever the lobe; any other hit's, where a still hit's image would stand. A history whose texels
 *   reflected what moves by itself (`historyMover`: the hit followed, or, whatever the lobe, the resolved light a mover's, when it was
 *   written, and carried by the history while it is kept, a restart clearing it) holds it where it stood, on an image that mover may have
 *   moved (`temporalMoverMoved`: a box of the movers' list of the image before crosses the pixel's lobe, `moverListRead`; anything moving by
 *   its vectors where the list holds none): the surface's, which follows the surface, is never kept; the hit's only where this image's light
 *   still holds a mover — where the mover's reflection left the pixel neither is, so no trail of it is left (a wheel's on a road). A mover that
 *   stops and stands keeps its light marked however long it stands, and its light is dropped where it leaves; a history no mark tells is held
 *   to the box like any other, never restarted for a mover's tail. On an image where nothing moves by itself
 *   (`reflectionNoMovers`) no hit's motion is read: every one moved by the camera alone. The transparents' front surface, which has no
 *   vector, stands where no see-through surface moves by itself (`reflectionFrontStill`), whatever else does, or where the layer that
 *   covers the pixel drew no motion of its own (`frontStillAt`): its hit's motion is then read as the opaque surface's. A still image
 *   (`reflectionImageStill`, the engine's own stillness of the image) reads no neighbour, nor a mirror whose point and flat image the
 *   last eye saw along one line of sight (`temporalAligned`: an eye that stood still, though cars drive elsewhere in the image): its hit's
 *   image lies where its mirror's point does, whatever the curvature.
 *   No history either where there is none to read (`reflectionView.traced`): an image whose screen is not traced, or whose history the
 *   settings turn off.
 * - CLAMP: each history, in YCoCg, held within the box of the neighbourhood: the centre ± the window's extent for a rough lobe, the
 *   least and the most of the 3 × 3 for a mirror — its rays carry no lobe's noise, a highlight a jittered pixel sees one image in two stays
 *   within them, a ghost does not —, between by the roughness over `REFLECTION_MIRROR_ROUGHNESS`; the hit's taken whole, unless the
 *   surface's lies nearer the centre — then 0.8 of the
 *   surface's, a fifth of the hit's, so one error never loses the history at once, less by the lobe's share of a mirror, none for a true
 *   mirror, whose light is its hit's alone —, the surface's alone where the hit has none. A history read at rest, a still view's one texel, is held no nearer the centre than the setting's
 *   deviations (`ReflectionView.denoise.y`) of its own noise, the spread its moment gives, at the window's light — the history's own
 *   where the light holds or grows, less as it falls, none on a light gone out —: the centre of pixels that share their rays swings by
 *   that noise image after image, past the window's extent, and a converged history held within the extent alone was clamped, its count
 *   cut, at every image; a change past it is held, and its count cut, at once. The farther the clamp moved it,
 *   `length(|Δ| / max(extent, 0.1))` — the 0.1 of its pre-exposed space, this image's pre-exposure divided out (`REFLECTION_CLAMP_FLOOR`) —, the
 *   less it is trusted, `0.75 · saturate(1 − d) + 0.25`. The history's second moment of luminance, by the same share of the two
 *   histories, is carried for the next image with the light the clamp left the history at: its spread round its own luminance kept,
 *   round the clamped one's — a light that changed is never taken for the history's noise, which the last filter reads
 *   (`bilateralTop`) and the box at rest reaches.
 * - BLEND: the count of the history chosen (the surface's past 0.5 of it) — one at least: a restart's history, written where none was
 *   kept, counts none for the last filter but holds the image it was written on — times that
 *   trust, plus one, the history's images at most (`ACCUMULATION_WGSL`, `temporalMostImages`) — the setting's; at full
 *   resolution the short law, two lerped to the setting's by the lobe's roughness over `REFLECTION_MIRROR_ROUGHNESS`
 *   (`reflectionHistoryLaw`), but for a near mirror's known hit's history read at rest, a still view's one texel, which softens nothing:
 *   the setting's —; a mirror's lobe's, whichever history it carries, no more than its hit's read can hold: within half a pixel of the
 *   curved image whose place the incidence leaves unknown (`temporalCurvedRead`). SETTLED — read at rest, its hit not followed moving,
 *   its surface's stillness told (the front surface's where its layer moves by nothing of its own, `frontStillAt`), the box this image
 *   alone draws, its widening at rest aside, leaving it where it was — longer than the setting's law takes to forget what it held before
 *   (`ReflectionView.forgetImages`, its run of settled images `historySettled`; the setting's until then), a history gains an image up to the setting's for each turn of the view's noise, a mirror's (`temporalRestImages`,
 *   `REFLECTION_NOISE_TURNS`: 96 of 12 for a true mirror, 54 for a lobe of 0.025, the setting's from 0.05 on), and is never shortened
 *   while it stays so: a still mirror's rays turn between answers image after image, by draws whose cycle (8) and the jitter's (a prime)
 *   never repeat in step, and an average of twelve keeps a third of a toggle's swing; settled, its swing over twelve images is under
 *   twelve over its count of the two answers apart, its mean theirs. A history at rest the widening alone keeps from the clamp — its own
 *   spread, which a leftover it carries swells — holds the setting's images at most. Any clamp, any motion, cuts the count to the
 *   setting's before its trust, then to the law, as before. The resolved value taken at one over that count, in
 *   light tonemapped by the denoiser's scale times the roughness over a mirror's: linear for a mirror, which keeps a highlight's energy,
 *   the denoiser's space for a rough lobe (`temporalBlend`). What is stored is made finite, held above zero and rounded into its
 *   halves by chance (`temporalStored`).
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
    weightedTonemap,
    weightedUntonemap,
    surfaceReflects,
    DITHER_INTO_FLOAT_WGSL,
    REFLECTION_MOVERS_WGSL,
  ],
  `@group(0) @binding(${B.temporalIn}) var temporalIn:texture_2d<u32>;
@group(0) @binding(${B.layerMotion}) var frontMotion:texture_2d<f32>;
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
 *  value is \`centre\`: its mean, the centre, its extent, and the least and the most of the 3 × 3 round it that hold a value, its own
 *  included (\`low\`, \`high\`), in YCoCg. */
struct TemporalWindow{centre:vec3f,extent:vec3f,low:vec3f,high:vec3f,}
fn temporalWindow(local:vec2u,centre:vec3f)->TemporalWindow{
 var sum=centre;
 var square=centre*centre;
 var n=1.0;
 var low=centre;
 var high=centre;
 for(var k=0;k<25;k++){
  let o=vec2i(k%5-2,k/5-2);
  if((abs(o.x)==2&&abs(o.y)==2)||all(o==vec2i(0))){continue;}
  let v=temporalShare(vec2i(local)+vec2i(${BORDER})+o);
  sum+=v.xyz;
  square+=v.xyz*v.xyz;
  n+=v.w;
  if(all(abs(o)<=vec2i(1))&&v.w>0.5){low=min(low,v.xyz);high=max(high,v.xyz);}
 }
 let m=sum/n;
 return TemporalWindow(m,reflectionView.denoise.y*sqrt(max(square/n-m*m,vec3f(0.0))),low,high);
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
/** Whether the image is still, the engine's own word for it (\`ReflectionView.temporal.w\`'s lowest bit, the velocity stage's
 *  \`imageStill\`): its camera where it stood, nothing in it moved. */
fn reflectionImageStill()->bool{return (reflectionView.temporal.w&1u)!=0u;}
/** Whether nothing in the image moves by itself (\`ReflectionView.temporal.w\`'s second bit, the velocity stage's \`imageMovers\`): every
 *  point of it moves by the camera alone. */
fn reflectionNoMovers()->bool{return (reflectionView.temporal.w&2u)!=0u;}
/** Whether the transparents' front surface moves by the camera alone all over the image: no see-through surface moves by itself
 *  (\`ReflectionView.temporal.w\`'s third bit, the velocity stage's \`layerMovers\`), whatever else does, or nothing in the image does
 *  (\`reflectionNoMovers\`). The transparents' poses tell it for the image. */
fn reflectionFrontStill()->bool{return (reflectionView.temporal.w&6u)!=0u;}
/** Whether the front surface at the pixel \`coord\` moves by the camera alone: all over the image (\`reflectionFrontStill\`), or, where the
 *  view says the layers' motion the last image drew is their own at this image's pixels (\`ReflectionView.temporal.w\`'s fourth bit,
 *  \`layersOwnMotion\`: drawn by the image before, the camera standing since, on this grid), where the layer covering the pixel there drew
 *  none of its own, within \`LAYER_APART\` of a render pixel on each axis — an unknown motion or no layer, \`NO_LAYER_MOTION\`, lies past it.
 *  A tower's pane stands beside a car's window that drives: the front surface has no vector, its layer's motion tells it pixel by pixel. A
 *  layer that began to move this image, or stopped, is told so an image late, its history then held to the box as any other. */
fn frontStillAt(coord:vec2i)->bool{
 if(reflectionFrontStill()){return true;}
 if((reflectionView.temporal.w&8u)==0u){return false;}
 return all(abs(textureLoad(frontMotion,coord,0).rg)<=vec2f(${wgslF32(LAYER_APART)}));
}
/** A history: its radiance in the denoiser's space, its luminance's second moment there, its count,
 *  whether it holds, whether it was read at rest — a still view's one texel, which softens nothing —, whether what it reflected
 *  moved by itself (\`historyMover\`, any texel it kept), and the images in a row it stood settled (\`historySettled\`; none for a read
 *  between texels, which is no read at rest). */
struct TemporalHistory{radiance:vec3f,moment:f32,count:f32,valid:bool,still:bool,mover:bool,settled:u32,}
/** Whether the history texel \`t\` holds one the read keeps: one that holds, of the surface the read expects — its depth within
 *  \`threshold\` of \`depth\`, the depth the read expects that surface at in the last view, as a share of it (none kept where it expects
 *  none, a depth of zero). */
fn temporalKeeps(t:vec4u,depth:f32,threshold:f32)->bool{
 return historyValid(t)&&abs(historyDepth(t)-depth)<depth*threshold;
}
/** The mirror's plane through \`P\`, of normal \`N\`, as the last view saw it: its crossing with the last eye's line of sight through a
 *  device position of that view's raster is affine in it — π·Q, π the plane, Q = \`radianceInverse\` · (x, y, 0, 1) —, so four dots
 *  give it everywhere: along x, along y and the constant (\`across\`), and the plane at the last eye, the inverse's third column
 *  (\`eye\`). */
struct TemporalPlane{across:vec3f,eye:f32,}
fn temporalPlaneOf(P:vec3f,N:vec3f)->TemporalPlane{
 let plane=vec4f(N,-dot(N,P));
 let inverse=reflectionView.radianceInverse;
 return TemporalPlane(vec3f(dot(plane,inverse[0]),dot(plane,inverse[1]),dot(plane,inverse[3])),dot(plane,inverse[2]));
}
/** The linear depth, in the last view, at which the last eye saw the plane \`plane\` at the device position \`at\` of its raster: the
 *  crossing X = (π·E) Q − (π·Q) E of its line of sight — from the eye E through Q — with the plane, whose clip position through the last
 *  view-projection is ((π·E) at, −π·Q, π·E) over X's \`w\`: its \`w\`, π·E over X's, under a perspective; its \`z\`, −π·Q over X's, under
 *  an orthographic projection (E a direction there, its \`w\` zero). None (zero) where the line runs along the plane or meets it behind
 *  the last eye. */
fn temporalPlaneDepth(plane:TemporalPlane,at:vec2f)->f32{
 let inverse=reflectionView.radianceInverse;
 let crosses=dot(plane.across,vec3f(at,1.0));
 let along=plane.eye*dot(vec3f(inverse[0].w,inverse[1].w,inverse[3].w),vec3f(at,1.0))-crosses*inverse[2].w;
 if(along==0.0){return 0.0;}
 return max(select(-crosses,plane.eye,slabPerspective(reflectionView.slab))/along,0.0);
}
/** What a history read expects its texels to hold: a surface's \`depth\`, its pixel's own as the last view saw it; or, for a hit's history
 *  (\`mirror\`), the depth at which the last eye saw the mirror's plane \`plane\` at each texel's centre, moved by the mirror's own step
 *  \`depth\`; within \`threshold\` of it, a share (\`temporalKeeps\`). */
struct TemporalExpect{depth:f32,plane:TemporalPlane,mirror:bool,threshold:f32,}
fn temporalExpected(expect:TemporalExpect,texel:vec2f)->f32{
 if(!expect.mirror){return expect.depth;}
 let plane=temporalPlaneDepth(expect.plane,pixelToNdc(texel+vec2f(0.5),reflectionView.radiance.xy));
 return select(0.0,plane+expect.depth,plane>0.0);
}
/** The history at \`screen\`, pixels of the last image, its four texels bilinearly, each kept where it holds what the read expects
 *  (\`temporalKeeps\`, \`temporalExpected\`). */
fn temporalBilinear(screen:vec2f,expect:TemporalExpect)->TemporalHistory{
 var held=TemporalHistory(vec3f(0.0),0.0,0.0,false,false,false,0u);
 let size=reflectionView.radiance.xy;
 if(any(screen<vec2f(0.0))||any(screen>size)){return held;}
 let at=clamp(screen,vec2f(0.51),size-vec2f(0.51))-vec2f(0.5);
 let corner=vec2i(floor(at));
 let f=at-floor(at);
 var sum=vec3f(0.0);
 var moment=0.0;
 var weights=0.0;
 var count=0.0;
 var kept=false;
 var mover=false;
 for(var k=0u;k<4u;k++){
  let o=vec2u(k&1u,k>>1u);
  let texel=corner+vec2i(o);
  let t=textureLoad(historyIn,texel,0);
  if(!temporalKeeps(t,temporalExpected(expect,vec2f(texel)),expect.threshold)){continue;}
  let w=mix(1.0-f.x,f.x,f32(o.x))*mix(1.0-f.y,f.y,f32(o.y));
  kept=kept||w>0.01;
  mover=mover||(w>0.01&&historyMover(t));
  sum+=w*reflectionDenoised(texelRadiance(t.xy));
  moment+=w*historyMoment(t);
  count+=w*historyCount(t);
  weights+=w;
 }
 if(!kept){return held;}
 return TemporalHistory(sum/weights,moment/weights,count/weights,true,false,mover,0u);
}
/** The history at \`screen\`, pixels of the last image, the change of jitter taken out, \`seen\` the place the last image drew the point at
 *  (the jitter left in), its texels kept where they hold what the read expects. A point within \`REFLECTION_STILL_READ\` of a texel's
 *  centre, a still view's, reads that texel alone, a read at rest; where that texel holds another surface — an edge the change of jitter
 *  moves the pixel across, a window's frame under one image's jitter and its glass under the next's —, the four round \`seen\`,
 *  bilinearly, which hold the point's own surface: such a pixel lost its history at every image the jitter moved it across. Any other
 *  point reads its four, bilinearly. */
fn temporalHistory(screen:vec2f,seen:vec2f,expect:TemporalExpect)->TemporalHistory{
 let size=reflectionView.radiance.xy;
 if(any(screen<vec2f(0.0))||any(screen>size)){return TemporalHistory(vec3f(0.0),0.0,0.0,false,false,false,0u);}
 let at=clamp(screen,vec2f(0.51),size-vec2f(0.51))-vec2f(0.5);
 let nearest=round(at);
 if(!all(abs(at-nearest)<vec2f(REFLECTION_STILL_READ))){return temporalBilinear(screen,expect);}
 let t=textureLoad(historyIn,vec2i(nearest),0);
 if(temporalKeeps(t,temporalExpected(expect,nearest),expect.threshold)){
  return TemporalHistory(reflectionDenoised(texelRadiance(t.xy)),historyMoment(t),historyCount(t),true,true,historyMover(t),historySettled(t));
 }
 return temporalBilinear(seen,expect);
}
/** The point the reflection at \`P\`, seen from \`V\`, seems to lie at, its ray's hit \`hit\` metres on: the hit's distance on beyond \`P\`
 *  along the pixel's view ray, where a flat mirror shows its hit — the hit's image across the mirror's plane —, under either projection.
 *  Not at the depth plus the hit's distance: that point lies further by the hit's distance times 1 / cos θ − 1, θ the pixel's angle off
 *  the view's axis, and a moving eye would read its history beside the reflection's. */
fn temporalHitPoint(P:vec3f,V:vec3f,hit:f32)->vec3f{return P-V*hit;}
/** Along the screen's axis \`axis\` from the pixel \`coord\`, its point \`P\` on a mirror of lobe normal \`N\` whose ray met the scene \`hit\`
 *  metres on: the neighbour on the side nearer flat (the other may be another surface), its lobe's normal against the pixel's — the
 *  coat's with a coat's, the base's with a base's (\`surfaceTopRawAt\`, as the pixel's own) —, the step to it signed along the axis
 *  (\`xyz\`), and the power g = 2 · curvature · hit of a mirror of the curvature the two measure, the change of the normal along the step
 *  over the step's length squared, convex positive (\`w\`): a mirror of that power shows the hit hit / (1 + g) behind it — a car door
 *  of a 2 m radius shows a facade 30 m off about 1 m behind it; ripples of a normal map count, their reflection no flat mirror's either.
 *  None (zero) where no neighbour along the axis lies in the viewport. */
fn temporalBendAlong(coord:vec2i,P:vec3f,N:vec3f,hit:f32,axis:vec2i)->vec4f{
 let last=vec2i(reflectionViewport())-vec2i(1);
 var nearest=vec4f(0.0);
 var seen=false;
 for(var side=-1;side<=1;side+=2){
  let at=clamp(coord+axis*side,vec2i(0),last);
  if(all(at==coord)){continue;}
  let step=surfacePointAt(REFLECTION_LAYER,at)-P;
  let span=dot(step,step);
  if(!(span>0.0)){continue;}
  let g=2.0*hit*dot(surfaceTopRawAt(at,surfaceFlagsAt(at)).xyz-N,step)/span;
  if(!seen||abs(g)<abs(nearest.w)){nearest=vec4f(step*f32(side),g);}
  seen=true;
 }
 return nearest;
}
/** The mirror at the pixel \`coord\` as its neighbours tell it (\`temporalBendAlong\`), its point \`P\` seen from \`V\`, its lobe's normal \`N\`,
 *  its hit \`hit\` metres on: its power along each axis of the screen (\`bend\`), and the normal of the plane its geometry lies in, the
 *  two steps' (\`normal\`, facing the eye; the lobe's where they span none), which a normal map does not turn. */
struct TemporalMirror{bend:vec2f,normal:vec3f,}
fn temporalMirrorOf(coord:vec2i,P:vec3f,N:vec3f,V:vec3f,hit:f32)->TemporalMirror{
 let x=temporalBendAlong(coord,P,N,hit,vec2i(1,0));
 let y=temporalBendAlong(coord,P,N,hit,vec2i(0,1));
 let across=cross(x.xyz,y.xyz);
 if(!(dot(across,across)>0.0)){return TemporalMirror(vec2f(x.w,y.w),N);}
 return TemporalMirror(vec2f(x.w,y.w),normalize(across)*select(1.0,-1.0,dot(across,V)<0.0));
}
/** Where, in the last image's raster (device position, the change of jitter taken out: \`stillPast\`), the image a mirror of power \`g\`
 *  showed: on the line from the mirror's point to the flat mirror's image, at 1 / (1 + g) of it, whose clip position through the last
 *  view-projection is g · \`camera\` + \`image\` (the point's and the flat image's) over 1 + g — the place on the screen that line's
 *  point projects to whatever the sign of 1 + g, so affine in g, exact under either projection: the flat image itself at g = 0, the
 *  mirror's own point as g grows (a bump's glint moves with its surface), past it toward the eye where 1 + g falls under zero (a real
 *  image before a concave mirror) (\`xy\`); and that clip position's \`w\` (\`z\`), none where the image stood on the last eye's plane, its
 *  place at no finite point of the screen, its sign turning as the image crosses that plane. */
fn temporalCurvedPast(camera:vec4f,image:vec4f,g:f32)->vec3f{
 let clip=camera*g+image;
 return vec3f(stillPast(clip),clip.w);
}
/** Whether the last eye saw the mirror's point and its flat image along one line of sight: their clip positions through the last
 *  view-projection (\`camera\`, \`image\`, both before it) at one place of its raster, within \`REFLECTION_STILL_READ\` of a pixel — an eye
 *  that stood still, turned, or moved along the pixel's line of sight. The image a mirror of any power shows lies on that line (its clip
 *  position g · \`camera\` + \`image\`, whatever the sign of its \`w\`), so its place is that one whatever the mirror's curvature and the
 *  incidence: there is nothing to measure nor to bound (\`temporalCurvedRead\`). */
fn temporalAligned(camera:vec4f,image:vec4f)->bool{
 if(!(camera.w>0.0&&image.w>0.0)){return false;}
 let gap=abs(camera.xy/camera.w-image.xy/image.w)*0.5*reflectionView.radiance.xy;
 return all(gap<vec2f(REFLECTION_STILL_READ));
}
/** Where a mirror's hit's history is read in the last image's raster (\`past\`), whether it is seen there (\`valid\`: the flat image
 *  before the last eye, neither axis's image on its plane), and the most images that place can hold (\`images\`; a mirror the last eye
 *  saw along one line with its image is read flat, \`temporalAligned\`, its place known whatever its power): astigmatic, a curved
 *  mirror's image lies at one distance along each axis of the screen, so each axis is read where the image of its own power \`bend\` stood
 *  (\`temporalCurvedPast\`) — one point, two shares —; the powers its neighbours measure are a normal incidence's, the true one along an
 *  axis lies between g · cos θ and g / cos θ (Coddington's sagittal and tangential; \`facing\` the cosine), so the place is known to within
 *  the farther of the two ends' places, e pixels an image, and a history of n images lags (n − 1) e behind its reflection: 1 + 0.5 / e
 *  images keep it within half a pixel, continuously; none bound on a flat mirror, e nil; one where the image may cross the last eye's
 *  plane between the two ends (the sign of its \`w\` turns: it is linear in g), its place anywhere. \`camera\` and \`image\` are the
 *  mirror's point's and the flat image's clip positions through the last view-projection. */
struct TemporalCurved{past:vec2f,valid:bool,images:f32,}
fn temporalCurvedRead(camera:vec4f,image:vec4f,bend:vec2f,facing:f32)->TemporalCurved{
 let x=temporalCurvedPast(camera,image,bend.x);
 let y=temporalCurvedPast(camera,image,bend.y);
 let past=vec2f(x.x,y.y);
 let c=clamp(facing,1e-3,1.0);
 var off=vec2f(0.0);
 var seen=true;
 // A flat mirror's ends are its read itself (a still image's, which reads no neighbour): nothing to measure.
 for(var end=0;end<select(0,2,any(bend!=vec2f(0.0)));end++){
  let k=select(1.0/c,c,end==0);
  let ex=temporalCurvedPast(camera,image,bend.x*k);
  let ey=temporalCurvedPast(camera,image,bend.y*k);
  seen=seen&&ex.z*x.z>0.0&&ey.z*y.z>0.0;
  off=max(off,abs(vec2f(ex.x,ey.y)-past));
 }
 let e=length(off*0.5*reflectionView.radiance.xy);
 return TemporalCurved(past,image.w>0.0&&x.z!=0.0&&y.z!=0.0,select(1.0,1.0+0.5/max(e,1e-30),seen));
}
/** What the accumulation knows of the motion of a pixel's hit since the last image: whether it knows it (\`known\`), how far the hit's
 *  image (\`temporalHitPoint\`) moved by the hit's own motion (\`shift\`, in the world), and whether it was followed, the hit moving by
 *  itself (\`moves\`). */
struct TemporalHitMotion{known:bool,shift:vec3f,moves:bool,}
/** The motion of the hit of the pixel \`coord\`, its point \`P\` seen from \`V\`, its lobe's normal \`N\`, its ray met \`hit\` metres on
 *  along the mirror direction:
 *  - still on a still image (\`reflectionImageStill\`) and on one where nothing moves by itself (\`reflectionNoMovers\`): the hit moved
 *    by the camera alone, if at all, on the screen or off it, seen or hidden, on either surface — no vector is read;
 *  - unknown on a mirror that moves by itself (its vector says so: its reflection moves by the mirror's motion mirrored, which the
 *    surface's own motion follows only roughly) and on the transparents' front surface, which has no vector, but where no see-through
 *    surface moves by itself, nor the layer covering the pixel (\`frontStillAt\`): it then stands, and its hit is read as below;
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
 let unknown=TemporalHitMotion(false,vec3f(0.0),false);
 let still=TemporalHitMotion(true,vec3f(0.0),false);
 if(reflectionImageStill()||reflectionNoMovers()){return still;}
 if(REFLECTION_LAYER!=0u){if(!frontStillAt(coord)){return unknown;}}
 else if(hasOwnMotion(temporalVectorsAt(coord).r)){return unknown;}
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
 if(!reflectionMovesAt(S)){return still;}
 let past=screenPast(temporalVectors,H,S,clip.z/clip.w);
 // Its device position in the last image's raster: \`screenPast\` puts this image's jitter in place of the last one's, as \`stillPast\` does.
 let raster=pixelToNdc(past.pixel,reflectionView.radiance.xy)-stillPast(vec4f(0.0,0.0,0.0,1.0));
 let before=reflectionView.radianceInverse*vec4f(raster,past.z,1.0);
 if(before.w==0.0){return unknown;}
 let own=H-before.xyz/before.w;
 return TemporalHitMotion(true,own-2.0*dot(own,N)*N,true);
}
/** What the light of the pixel at \`P\`, of a lobe of roughness \`rough\`, spans about its lobe's axis: in metres at the pixel (\`x\`), the pixels its
 *  resolve weighs — its block's longer side, or the disc of neighbours where it reads one (\`reflectionReuseRadius\`) — at the angle a pixel
 *  spans at the eye (\`ReflectionView.eyeSpread\`), over the pixel's distance from it; per metre along the axis (\`y\`), that angle's tangent and
 *  the lobe's (\`reflectionLobeTangent\`). The lobe's alone under an orthographic projection, whose pixel spans no angle. */
fn temporalSpan(P:vec3f,rough:f32)->vec2f{
 let pixel=tan(reflectionView.eyeSpread);
 let pixels=max(reflectionReuseRadius(rough),f32(max(reflectionBlock().x,reflectionBlock().y)));
 return vec2f(viewEyeDistance(P)*pixel*pixels,pixel+reflectionLobeTangent(rough));
}
/** Whether the axis \`R\` of a lobe from \`P\` crosses, before \`P\` or about it, the box \`low\`–\`high\` grown by what the lobe's light spans
 *  (\`temporalSpan\`, \`span\`) at the distance of the box's centre (\`moverBoxEntry\`: its entry not past its exit). */
fn temporalCrosses(low:vec3f,high:vec3f,P:vec3f,R:vec3f,span:vec2f)->bool{
 let grown=vec3f(span.x+span.y*distance((low+high)*0.5,P));
 let at=moverBoxEntry(low-grown,high+grown,P,R);
 return at.x<=at.y;
}
/** Whether what a marked history of the pixel at \`P\` — its lobe's axis \`R\`, of roughness \`rough\` — reflected may have moved this image: where
 *  the movers' list holds this image's movers, a cluster's box of the image before (\`moverLowBefore\`, \`moverHighBefore\`) crosses its lobe
 *  (\`temporalCrosses\`), the light the history took of it no longer where it was; elsewhere, whether anything in the image moves by itself
 *  (\`reflectionNoMovers\`), a mover the list does not hold — a skinned body's limbs — told by its vectors alone. None on an image where
 *  nothing moves, nor where only movers whose box never crossed the lobe do: a mover that stopped, or stands, keeps its light marked. */
fn temporalMoverMoved(P:vec3f,R:vec3f,rough:f32)->bool{
 if(!reflectionMoversListed()){return !reflectionNoMovers();}
 let span=temporalSpan(P,rough);
 let held=moverList.held.x;
 for(var c=0u;c<MOVER_CLUSTERS;c++){
  if((held&(1u<<c))!=0u&&temporalCrosses(moverLowBefore(c),moverHighBefore(c),P,R,span)){return true;}
 }
 return false;
}
/** The images a pixel's history holds at most, \`rough\` the roughness of the lobe it traces, \`still\` whether the history it carries is
 *  the one read from its hit, a hit whose motion is known (\`temporalHitMotion\`), read at rest — a still view's one texel
 *  (\`TemporalHistory.still\`): the setting's. At full resolution the short law (\`reflectionHistoryLaw\`), two lerped up to the setting's
 *  by the roughness over \`REFLECTION_MIRROR_ROUGHNESS\`, for a history read from the surface, which a mirror's reflection moves unlike,
 *  from a hit whose motion is not known, or read between texels, and for a true mirror's (a roughness of zero) whatever it is read from;
 *  a near mirror's history read at rest, the setting's: a read that softens nothing, its images averaging noise alone. In motion every
 *  history is resampled, each image softening what it holds, and the short law holds: a sharper kernel keeps more of the noise at every
 *  frequency it keeps more of the content at, so no longer law read through it stays as near the reference as the short one read
 *  bilinearly for every share of noise (\`docs/engine/light-that-bounces.md\`). A history settled at rest, the clamp leaving it in place,
 *  holds more, whatever it is read from (\`temporalRestImages\`). */
fn temporalMostImages(rough:f32,still:bool)->f32{
 let full=all(reflectionBlock()==vec2u(1u));
 return select(reflectionHistoryLaw(rough,full),reflectionView.denoise.x,still&&full&&rough>0.0);
}
/** The images a settled history holds (\`temporalPixel\`: read at rest, its hit not followed moving, the clamp leaving it in place), \`most\`
 *  the images its lobe holds otherwise, \`mirror\` the lobe's share of a mirror (one less its roughness over \`REFLECTION_MIRROR_ROUGHNESS\`):
 *  a mirror's, the setting's for each turn of the view's noise (\`REFLECTION_NOISE_TURNS\`), 96 of 12, its one ray a pixel shared with no
 *  neighbour, so its noise is its own and the box round it holds its mean; a rough lobe's, whose rays its neighbours share and whose noise
 *  swings the box with it, the setting's; lerped between by the share, never under \`most\`. */
const REFLECTION_NOISE_TURNS:f32=${wgslF32(REFLECTION_NOISE_TURNS)};
fn temporalRestImages(most:f32,mirror:f32)->f32{
 return max(most,reflectionView.denoise.x*mix(1.0,REFLECTION_NOISE_TURNS,mirror));
}
/** The box a history is held to, in YCoCg (\`temporalPixel\`): the window's centre ± \`extent\` for a rough lobe, the 3 × 3's least and most
 *  for a mirror, between by \`mirror\`, the lobe's share of a mirror; widened to \`scatter\` round the centre at least. */
struct TemporalBox{lo:vec3f,hi:vec3f,}
fn temporalBox(window:TemporalWindow,extent:vec3f,scatter:f32,mirror:f32)->TemporalBox{
 let wide=max(extent,vec3f(scatter));
 return TemporalBox(min(mix(window.centre-wide,window.low,mirror),window.centre-vec3f(scatter)),max(mix(window.centre+wide,window.high,mirror),window.centre+vec3f(scatter)));
}
/** The two histories, the hit's \`hit\` and the surface's \`surface\`, each held to \`box\`, mixed by the surface's share \`alpha\`. */
fn temporalHeldTo(hit:vec3f,surface:vec3f,alpha:f32,box:TemporalBox)->vec3f{
 return mix(clamp(hit,box.lo,box.hi),clamp(surface,box.lo,box.hi),alpha);
}
/** The history \`kept\` and this image's \`now\`, both in the denoiser's space, blended at the share \`share\` of the latter, in light
 *  tonemapped by the denoiser's scale times the lobe's roughness \`rough\` over \`REFLECTION_MIRROR_ROUGHNESS\` (whole past it): a rough
 *  lobe's in the denoiser's space, where one bright sample of its tail weighs as the range, as it is read; a mirror's in linear light,
 *  its one ray a pixel no lobe's tail, so a highlight a jittered pixel sees one image in two keeps its energy where the denoiser's space
 *  would darken it; between, by the roughness, no step. Given back in the denoiser's space, the store's. */
fn temporalBlend(kept:vec3f,now:vec3f,share:f32,rough:f32)->vec3f{
 let full=reflectionToneScale();
 let scale=full*saturate(rough/REFLECTION_MIRROR_ROUGHNESS);
 if(scale==full){return mix(kept,now,share);}
 let a=weightedTonemap(reflectionLinear(kept),scale);
 let b=weightedTonemap(reflectionLinear(now),scale);
 return reflectionDenoised(weightedUntonemap(mix(a,b,share),scale));
}
/** The history a pixel that resolves nothing this image writes (\`temporalPixel\`), on the surface \`layer\`: a reflecting pixel whose lobe
 *  traces no ray this image — the jitter put it on a rough frame beside the glass it showed the image before — keeps, at rest, the history
 *  its texel holds as the last image left it, for the next image that resolves one there to read whole: its own point drawn at that
 *  texel's centre in the last image, within \`REFLECTION_STILL_READ\`, the change of jitter taken out, its surface moved by nothing of its
 *  own (the front surface has no vector to tell it: only where its layer moves by nothing of its own, \`frontStillAt\`). None
 *  elsewhere, nor where no history is read. Such a pixel lost the glass's history at every image the jitter moved it onto the frame, and read it back young.
 *  The front surface hands it on so too where it reflects nothing at the pixel this image — none of it there: the jitter put the pixel on
 *  a tower's mullion beside the pane it showed the image before —, its place told by the opaque surface's point there, the front layer
 *  holding none: a pixel on a mullion's edge, on the pane one image in two, read its history back from none at every image it came back
 *  to the pane, never past a count of one or two, under a camera that stood. The last pass reads no history of a pixel with no surface's
 *  normal (\`bilateralTop\`). */
fn temporalHeld(coord:vec2i,layer:u32)->vec4u{
 let none=vec4u(0u);
 if(reflectionView.traced.x==0u||!reflectionDone(REFLECTION_TEMPORAL)){return none;}
 let reflects=surfaceReflects(surfaceFlagsAt(coord));
 if(layer==0u){if(!reflects||hasOwnMotion(temporalVectorsAt(coord).r)){return none;}}
 else if(!frontStillAt(coord)){return none;}
 let P=surfacePointAt(select(0u,layer,reflects),coord);
 let camera=reflectionView.radianceViewProj*vec4f(P,1.0);
 if(!(camera.w>0.0)){return none;}
 let at=ndcToPixel(stillPast(camera),reflectionView.radiance.xy)-vec2f(0.5);
 if(any(abs(at-vec2f(coord))>=vec2f(REFLECTION_STILL_READ))){return none;}
 let held=textureLoad(historyIn,coord,0);
 // A marked history whose mover may have moved (\`temporalMoverMoved\`) is handed on by no light of this image that would keep it: none.
 if(historyMover(held)){
  let top=surfaceTopAt(coord,surfaceFlagsAt(coord));
  if(temporalMoverMoved(P,reflect(-viewToEye(P),top.xyz),top.w)){return none;}
 }
 return held;
}
/** The light \`light\` the history of the pixel \`coord\` stores, rounded into its halves (\`historyPack\`) up or down with the odds that
 *  make it right on average (\`ditherIntoFloat\`), by a draw of the pixel at the image's index, which runs on: no cycle of draws biases a
 *  pixel's mean. Rounded by the device, to the nearest half or toward zero, a history blended at one over 96 moved by nothing where the
 *  blend moved it by less than half a step of its halves, and kept for ever a leftover under 48 steps, 2.4 to 4.9 % of its light. The
 *  noise it adds is about √(count / 12) steps of a half: at 96 images, about a fifth of an 8-bit display's step. */
fn temporalStored(light:vec3f,coord:vec2i)->vec3f{
 return ${ditherIntoFloat('light', 'frameRandom(coord,reflectionView.temporal.z).x', 'rgba16float')};
}
/** The history pixel \`coord\` writes, thread \`local\` of its tile, on the surface \`layer\`. */
fn temporalPixel(coord:vec2i,local:vec2u,layer:u32)->vec4u{
 let mine=temporalShare(vec2i(local)+vec2i(${BORDER}));
 if(mine.w<0.5){return temporalHeld(coord,layer);}
 var lighting=fromYcocg(mine.xyz);
 // The fresh second moment: the resolved luminance squared, in the denoiser's space.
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
  // A history that reflected what moves by itself holds it where it stood: on an image what it reflected may have moved
  // (\`temporalMoverMoved\`), the surface's, which follows the surface, never stands for it; the hit's only where this image's light still
  // holds a mover. Where the mover's reflection left the pixel, neither is kept: no trail of it. On an image where it did not move — it
  // stopped, it stands, another mover elsewhere moved —, both are kept, their mark with them: the light it left while it stood is told so
  // when it leaves, however long it stood. A history no mark tells is kept, held to the neighbourhood's box like any other: a lobe whose
  // tail grazed a mover's place took a small share of its light, which the box and the law take out, where a restart showed a young
  // history's grain over a band of the plate at every place a mover left.
  if(fromSurface.mover||fromHit.mover){
   let moved=temporalMoverMoved(P,reflect(-V,top.xyz),top.w);
   if(fromSurface.mover&&moved){fromSurface.valid=false;}
   if(fromHit.mover&&!moverHit&&moved){fromHit.valid=false;}
  }
  if(fromSurface.valid||fromHit.valid){
   let reconstructed=any(vec2u(coord)%reflectionBlock()!=reflectionJitter(vec2u(coord)/reflectionBlock()));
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
   let centreLuminance=luminance(fromYcocg(window.centre));
   let atLight=saturate(centreLuminance/max(heldLuminance,REFLECTION_EPSILON));
   let scatter=select(0.0,reflectionView.denoise.y*sqrt(heldSpread)*atLight,atRest);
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
   // Whichever history is chosen, no more images than the hit's read can hold: the count never flips with the chooser.
   let most=min(temporalMostImages(top.w,known&&fromHit.still&&!surfaceChosen),held);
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
