import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { ACCUMULATION_WGSL } from '../../../post/taa/accumulationWgsl.ts'
import { SP_TARGET_DITHER, spCommon, spParams } from './commonWgsl.ts'
import { SP_QUANTIZE } from './gatherWgsl.ts'
import { SP_HISTORY_TILE } from './historyTileWgsl.ts'
import { spProbes } from './probesWgsl.ts'
import {
  SCREEN_PROBE_FORMATS as F,
  PROBE_PIXEL_BINDINGS,
  bindingTable,
} from './screenProbeLayout.ts'
import { spVectors } from './vectorsWgsl.ts'

/** The temporal filter of the probes' bindings: the probes' records and pixels, the last image's records and
 *  radiance history, this image's composited radiance, the filtered radiance written, the surfaces' vectors, the
 *  radiance history written. */
export const PROBE_FILTER_BINDINGS = bindingTable({
  ...PROBE_PIXEL_BINDINGS,
  historyInfo: [5, 'float'],
  history: [6, 'float'],
  composite: [7, 'float'],
  filtered: [8, { store: F.gather }],
  vectors: [9, 'uint'],
  historyOut: [10, { store: F.gather }],
})

const B = PROBE_FILTER_BINDINGS.at

/** The scale of the plane test of a probe of the last image (`exp2(scale · (distance / depth)²)`) and the weight
 *  over which it stands on the probe's plane. */
const PLANE_SCALE = -10000
const PLANE_MIN_WEIGHT = 0.1

/** The images a moving probe's direction keeps at most (`SP_MOVING_IMAGES`): its own light changes as it moves. */
const MOVING_IMAGES = 7

/**
 * THE WORD A DIRECTION'S HISTORY KEEPS, the `w` of the probes' radiance history (`SCREEN_PROBE_FORMATS.gather`, a
 * half float): `±(hit · 16 + images)`. `hit` is the code of the nearest hit the direction last saw, halved
 * (`spHitCode` over two; 0 none known: no ray ever fell in it, or a hit under a centimetre); `images` the images its
 * light holds on four bits, each image a step where the pixels' longest (`sp.counts.x`) is 15 or fewer, a fifteenth
 * of the longest past it; the sign says the light it holds is a mover's (`spWordMover`: a ray of the image that
 * wrote it met what moves), which a word of an image at least carries. A whole number under 2048: a half float
 * holds it exactly.
 */
export const SP_DIRECTION_WORD = wgslBlock(
  'SP_DIRECTION_WORD',
  [],
  `const SP_WORD_CODES:f32=15.0;
fn spWordStep()->f32{return max(f32(sp.counts.x),SP_WORD_CODES)/SP_WORD_CODES;}
fn spHistoryWord(hit:f32,images:f32,mover:bool)->f32{
 // A step at least where it holds an image: a history of one past fifteen images is no history of none.
 let coded=clamp(round(images/spWordStep()),select(0.0,1.0,images>0.0),SP_WORD_CODES);
 return select(1.0,-1.0,mover)*(hit*16.0+coded);
}
fn spWordImages(word:f32)->f32{return f32(u32(abs(word))&15u)*spWordStep();}
fn spWordHit(word:f32)->f32{return f32(u32(abs(word))>>4u);}
fn spWordMover(word:f32)->bool{return word<0.0;}`,
)

/**
 * THE MEMORY OF THE PROBES' LIGHT, by direction (`probeFilter`, a thread a texel of a probe's octahedron): the
 * radiance a probe's rays composited this image, blended with the history each of its directions keeps, wherever
 * the history is read (`SP_FLAG_TEMPORAL`: the last image's is there and `screenProbeTemporal` asks it). A
 * direction's history is that of the last image's uniform probes round where the probe's point stood
 * (`spHistoryTile`: its own motion, or the camera's alone, the change of sub-pixel jitter taken out), bilinear by
 * where it fell among them, each only where it stood on the probe's plane (`exp2(-10000 · (distance / depth)²)`
 * over a tenth), at the same texel (`spDirectionHistory`). It is kept as long as what it saw still stands:
 * - a direction this image's ray of which met what moves (the composite's mark, the code's sign) takes this
 *   image's light alone and is marked a mover's: a mover's light is never accumulated;
 * - a neighbour's history marked a mover's is not read: the image a mover leaves a direction, the direction takes
 *   its still light again;
 * - a neighbour's history whose hit lay elsewhere is not read (`spHitsAgree`: a step of the halved code, or a
 *   quarter of the farther's distance); a texel no ray fell in this image, or whose hit was never known, agrees.
 * The marks are a still probe's (its surface's speed none); a probe on a mover sees the still world move against
 * it at every ray: it keeps no mark, its directions held by their hits alone, `SP_MOVING_IMAGES` images at most.
 * The new light enters at the engine's accumulation share of the images the history holds, the weighed mean of the
 * neighbours read (`accumulationShare`), held to the pixels' longest (`sp.counts.x`,
 * `screenProbeMaxFramesAccumulated`): a still direction averages as many images as a pixel's history did. A texel
 * no ray fell in mixes its none at that share — a ray lands in one of four texels by the tile's noise, the
 * composite's — and keeps the history's hit; one with no history and no ray knows nothing (no image, no code: the
 * spatial filter fills it from its neighbours). The result is quantized as the 11-11-10 target of the reference is,
 * dithered by a hash of the texel and the frame's rank plus ten, and written twice: with the code of its nearest hit
 * for the spatial filter, with its word (`SP_DIRECTION_WORD`) for the next image.
 */
const SP_PROBE_FILTER = wgslBlock(
  'SP_PROBE_FILTER',
  [SP_QUANTIZE, SP_TARGET_DITHER, SP_HISTORY_TILE, ACCUMULATION_WGSL, SP_DIRECTION_WORD],
  `const SP_FILTER_PLANE_SCALE:f32=${PLANE_SCALE};
const SP_FILTER_MIN_WEIGHT:f32=${PLANE_MIN_WEIGHT};
const SP_MOVING_IMAGES:f32=${MOVING_IMAGES}.0;
const SP_HIT_SHARE:f32=0.25;
@group(0) @binding(${B.pixels}) var<storage,read> probePixels:array<u32>;
@group(0) @binding(${B.historyInfo}) var historyInfo:texture_2d<f32>;
@group(0) @binding(${B.history}) var historyRadiance:texture_2d<f32>;
@group(0) @binding(${B.composite}) var composite:texture_2d<f32>;
@group(0) @binding(${B.filtered}) var filtered:texture_storage_2d<${F.gather},write>;
@group(0) @binding(${B.historyOut}) var historyOut:texture_storage_2d<${F.gather},write>;
/** A direction's history read round a point: the light, the weight found, the images held, the farthest halved hit. */
struct SpProbeHistory{radiance:vec3f,found:f32,held:f32,hit:f32,}
/** Whether the last image's probe \`neighbour\` stood on a lit surface on the plane of \`probe\`. */
fn spHistoryOnPlane(probe:SpProbe,neighbour:vec2u)->bool{
 let kept=textureLoad(historyInfo,vec2i(neighbour),0);
 if(!(kept.w>0.0)){return false;}
 let away=abs(dot(kept.xyz,probe.N)-dot(probe.P,probe.N))/probe.depth;
 return exp2(SP_FILTER_PLANE_SCALE*away*away)>SP_FILTER_MIN_WEIGHT;
}
/** Whether halved hits \`was\` and \`now\` lie as far: one not known, a step apart, or a quarter of the farther's. */
fn spHitsAgree(was:f32,now:f32)->bool{
 if(was<=0.0||now<=0.0||abs(was-now)<=1.0){return true;}
 let a=spHitFromCode(2.0*was);
 let b=spHitFromCode(2.0*now);
 return abs(a-b)<=SP_HIT_SHARE*max(a,b);
}
/** The bilinear share of the last image's uniform probe \`i\` of the four round the place \`at\`, in tiles. */
fn spCornerShare(at:vec2f,i:u32)->f32{
 let f=fract(at);
 return select(1.0-f.x,f.x,(i&1u)!=0u)*select(1.0-f.y,f.y,(i>>1u)!=0u);
}
/** The history of texel \`t\` of \`probe\` (on pixel \`pixel\`), whose ray this image saw the halved hit \`hit\`: the
 *  last image's probes round where it stood, on its plane, holding an image, not a mover's where \`marks\`, whose
 *  hit agrees; none where none. */
fn spDirectionHistory(probe:SpProbe,pixel:vec2u,t:vec2u,hit:f32,marks:bool)->SpProbeHistory{
 let none=SpProbeHistory(vec3f(0.0),0.0,0.0,0.0);
 let tile=spHistoryTile(probe,pixel);
 if(tile.z<=0.0){return none;}
 var sum=vec4f(0.0);
 var held=0.0;
 var farthest=0.0;
 for(var i=0u;i<4u;i++){
  let neighbour=spHistoryNeighbour(tile.xy,i);
  if(!spHistoryOnPlane(probe,neighbour)){continue;}
  let texel=textureLoad(historyRadiance,vec2i(neighbour*SP_GATHER+t),0);
  let images=spWordImages(texel.w);
  let was=spWordHit(texel.w);
  if(!(images>0.0)||(marks&&spWordMover(texel.w))||!spHitsAgree(was,hit)){continue;}
  let w=spCornerShare(tile.xy,i);
  sum+=vec4f(texel.rgb,1.0)*w;
  held+=images*w;
  farthest=max(farthest,was);
 }
 if(!(sum.w>0.0)){return none;}
 return SpProbeHistory(sum.rgb/sum.w,sum.w,round(held/sum.w),farthest);
}
@compute @workgroup_size(8,8)
fn probeFilter(@builtin(global_invocation_id) id:vec3u){
 let atlas=id.xy/SP_GATHER;
 if(atlas.x>=sp.grid.x||atlas.y>=sp.grid.z){return;}
 let t=id.xy%SP_GATHER;
 let fresh=textureLoad(composite,vec2i(id.xy),0);
 let probe=spProbeOrDead(atlas);
 let code=abs(fresh.w);
 let hit=floor(code*0.5);
 // A probe whose surface does not move marks a direction a mover met; one on a mover keeps none.
 let marks=probe.speed==0.0;
 let mover=marks&&fresh.w<0.0;
 var out=vec4f(fresh.rgb,code);
 var images=select(0.0,1.0,code>0.0);
 var kept=hit;
 if(probe.depth>0.0&&spFlag(SP_FLAG_TEMPORAL)&&!mover){
  let own=probePixels[spIndexOf(atlas)];
  let history=spDirectionHistory(probe,vec2u(own&0xffffu,own>>16u),t,hit,marks);
  if(history.found>0.0){
   let longest=f32(sp.counts.x);
   let most=select(min(SP_MOVING_IMAGES,longest),longest,marks);
   let mixed=mix(history.radiance,fresh.rgb,accumulationShare(history.held,1.0,most));
   images=accumulationCount(history.held,1.0,most);
   kept=select(history.hit,hit,code>0.0);
   out=vec4f(spQuantize(mixed,spTargetDither(id.xy,10)),select(2.0*kept,code,code>0.0));
  }
 }
 textureStore(filtered,vec2i(id.xy),out);
 textureStore(historyOut,vec2i(id.xy),vec4f(out.rgb,spHistoryWord(kept,images,mover)));
}`,
)

/** The temporal filter of the probes' program over `gather × gather` texels a probe and `samples` of a tile. */
export const probeFilterShader = (gather: number, samples: readonly [number, number]) =>
  wgslProgram(
    `${spParams(B.params)}
${wgslConsts({ SP_GATHER: gather })}`,
    [
      spCommon(samples),
      spProbes(B.info, B.normal, B.counts),
      spVectors(B.vectors),
      SP_PROBE_FILTER,
    ],
  )
