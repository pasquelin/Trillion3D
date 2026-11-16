import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { ndcToPixel } from '../../../../../math/src/wgsl/projection.ts'
import { ACCUMULATION_WGSL } from '../../../post/taa/accumulationWgsl.ts'
import { SP_TARGET_DITHER, spCommon, spParams } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { SP_QUANTIZE } from './gatherWgsl.ts'
import { spProbes } from './probesWgsl.ts'
import {
  SCREEN_PROBE_FORMATS as F,
  PROBE_PIXEL_BINDINGS,
  bindingTable,
} from '../../../lighting/bounce/screen/screenProbeLayout.ts'
import { STILL_PAST_WGSL, spVectors } from '../../../lighting/bounce/screen/vectorsWgsl.ts'

/** The temporal filter of the probes' bindings: the probes' records and pixels, the last image's records and radiance history, this image's composited
 *  radiance, the filtered radiance written, the surfaces' vectors, the radiance history written and the probes' share of moving rays. */
export const PROBE_FILTER_BINDINGS = bindingTable({
  ...PROBE_PIXEL_BINDINGS,
  historyInfo: [5, 'float'],
  history: [6, 'float'],
  composite: [7, 'float'],
  filtered: [8, { store: F.gather }],
  vectors: [9, 'uint'],
  historyOut: [10, { store: F.gather }],
  moving: [11, 'buffer-read'],
})

const B = PROBE_FILTER_BINDINGS.at

/** The scale of the plane test of a probe of the last image (`exp2(scale · (distance / depth)²)`) and the weight over which it stands on the probe's plane. */
const PLANE_SCALE = -10000
const PLANE_MIN_WEIGHT = 0.1

/**
 * THE TEMPORAL FILTER OF THE PROBES (`probeFilter`, `screenProbeTemporalFilterProbes`): the radiance a probe's rays composited, blended with the
 * radiance history of the probes round where its surface stood in the last image. A thread a texel of a probe's octahedron. The probe's point goes to
 * where it was in the last image (its own motion, `spMotionOf`, or, still, the camera's alone, the change of sub-pixel jitter between the two images taken
 * out, `stillPast`); inside that image, the four uniform probes round it, in the tiles of
 * the last image's jitter, are read at the same texel — each only where it stands on the probe's plane (`exp2(-10000 · (distance / depth)²)` over a tenth); the
 * probes' radiance is not pre-exposed, so it needs no scaling by the exposure between the images —: their mean, and the fewest images their
 * history holds (`spHistoryRadiance`, none where no probe stood there). The new radiance enters at the engine's accumulation share of the images the
 * history holds (`accumulationShare`), held to `sp.screen.y` images (`probeHistoryMost` of `screenProbeTemporalFilterProbesHistoryWeight`): a young
 * history weighs as many images as it holds, a settled one keeps the setting's share. The result is quantized as the 11-11-10 target of the reference is,
 * dithered by a hash of the texel and the frame's rank plus ten, and written twice: with the code of the texel's nearest hit for the spatial filter, with
 * the images its history now holds (a whole number a half float holds exactly) for the next image. Without a history the radiance is kept as it is, one image.
 *
 * THE MOVING PROBES' HISTORY, without the setting (#1598, `spMovingHistory`): a probe some of whose rays meet what moves against it
 * (`probeMoving` above none: a probe on the road beside a car, one on the car) keeps a history of its texels of its own. Round a moving car
 * the fast update cut the history of every pixel such a probe stands for to a few images, because some of its rays met the car: the
 * probe's few rays of each image showed as a grain over the road that followed the car. A texel is blended with the history of the
 * probes round where it stood, on its plane as the setting's, each read only where its texel's nearest hit lay as far as this image's
 * (`spHitsAgree`: a step of the code apart, or a quarter of the farther — a probe stands up to a tile from where the last image's
 * stood, and a step of the code is some six hundredths at ten metres): a direction where the car came or went, its hit nearer or
 * farther, takes this image's rays whole, the others keep theirs — the rejection by direction, not by probe. Up to `SP_MOVING_IMAGES`
 * images, each weighing as much: the light of what moves is seven images old at most, and gone at once where it leaves a direction. The
 * history keeps the code of the nearest hit beside the images (`spMovingWord`). A texel no ray fell in, a probe no ray of which meets
 * a mover and a texel without a history are written as the composite left them, bit for bit.
 */
const SP_PROBE_FILTER = wgslBlock(
  'SP_PROBE_FILTER',
  [ndcToPixel, SP_QUANTIZE, SP_TARGET_DITHER, STILL_PAST_WGSL, ACCUMULATION_WGSL],
  `const SP_FILTER_PLANE_SCALE:f32=${PLANE_SCALE};
const SP_FILTER_MIN_WEIGHT:f32=${PLANE_MIN_WEIGHT};
@group(0) @binding(${B.pixels}) var<storage,read> probePixels:array<u32>;
@group(0) @binding(${B.historyInfo}) var historyInfo:texture_2d<f32>;
@group(0) @binding(${B.history}) var historyRadiance:texture_2d<f32>;
@group(0) @binding(${B.composite}) var composite:texture_2d<f32>;
@group(0) @binding(${B.filtered}) var filtered:texture_storage_2d<${F.gather},write>;
@group(0) @binding(${B.historyOut}) var historyOut:texture_storage_2d<${F.gather},write>;
@group(0) @binding(${B.moving}) var<storage,read> probeMoving:array<f32>;
/** The last image's radiance history of the probes round a point: their mean, how many stood there and the fewest images their history holds. */
struct SpProbeHistory{radiance:vec3f,found:f32,held:f32,}
/** Where the point of \`probe\`, standing on pixel \`pixel\`, stood in the last image, in the tiles of that image's jitter (\`xy\`: the four
 *  uniform probes round it are the one at its floor and the three after it), \`z\` one; none where it stood off that image. */
fn spHistoryTile(probe:SpProbe,pixel:vec2u)->vec3f{
 let clip=reflectionView.radianceViewProj*vec4f(probe.P,1.0);
 let size=reflectionView.radiance.xy;
 if(clip.w<=0.0){return vec3f(0.0);}
 let px=ndcToPixel(spMotionOf(vec2i(pixel),probe.P,stillPast(clip)).ndc,size);
 if(any(px<vec2f(0.0))||any(px>size)){return vec3f(0.0);}
 return vec3f((px-vec2f(0.5)-vec2f(spTileJitter(sp.mode.y)))/f32(sp.size.z),1.0);
}
/** The last image's uniform probe \`i\` of the four round \`at\` (\`spHistoryTile\`), held in its grid. */
fn spHistoryNeighbour(at:vec2f,i:u32)->vec2u{
 return vec2u(clamp(at+vec2f(f32(i&1u),f32(i>>1u)),vec2f(0.0),vec2f(sp.grid.xy-vec2u(1u))));
}
/** Whether the last image's probe \`neighbour\` stood on a lit surface on the plane of \`probe\` (\`exp2(-10000 · (distance / depth)²)\` over a tenth). */
fn spHistoryOnPlane(probe:SpProbe,neighbour:vec2u)->bool{
 let kept=textureLoad(historyInfo,vec2i(neighbour),0);
 if(!(kept.w>0.0)){return false;}
 let away=abs(dot(kept.xyz,probe.N)-dot(probe.P,probe.N))/probe.depth;
 return exp2(SP_FILTER_PLANE_SCALE*away*away)>SP_FILTER_MIN_WEIGHT;
}
/** The last image's radiance history of the probes round the point of \`probe\`, standing on pixel \`pixel\`, at texel \`t\` of their octahedra. */
fn spHistoryRadiance(probe:SpProbe,pixel:vec2u,t:vec2u)->SpProbeHistory{
 let none=SpProbeHistory(vec3f(0.0),0.0,0.0);
 let tile=spHistoryTile(probe,pixel);
 if(tile.z<=0.0){return none;}
 var radiance=vec3f(0.0);
 var total=0.0;
 var held=sp.screen.y;
 for(var i=0u;i<4u;i++){
  let neighbour=spHistoryNeighbour(tile.xy,i);
  if(spHistoryOnPlane(probe,neighbour)){
   let texel=textureLoad(historyRadiance,vec2i(neighbour*SP_GATHER+t),0);
   radiance+=texel.rgb;
   held=min(held,texel.w);
   total+=1.0;
  }
 }
 if(total<=0.0){return none;}
 return SpProbeHistory(radiance/total,total,held);
}
/** The images a moving probe's texel keeps at most (\`spMovingHistory\`), and the share of the farther of two hits they may lie apart. */
const SP_MOVING_IMAGES:f32=7.0;
const SP_MOVING_HIT_SHARE:f32=0.25;
/** The history's \`w\` of a moving probe's texel: the code of its nearest hit and the images it holds, \`code · 8 + images\`, a whole number
 *  under 2048 a half float holds exactly. */
fn spMovingWord(code:f32,images:f32)->f32{return code*8.0+images;}
/** Whether a texel's nearest hit of code \`was\` and one of code \`now\` lie as far: a step of the code apart, or a quarter of the farther's
 *  distance; a texel no ray fell in (the code 0) agrees with none but another, the nearest hit (the code 1) too. */
fn spHitsAgree(was:f32,now:f32)->bool{
 if(was<=0.0||now<=0.0){return was==now;}
 if(abs(was-now)<=1.0){return true;}
 let a=spHitFromCode(was);
 let b=spHitFromCode(now);
 return abs(a-b)<=SP_MOVING_HIT_SHARE*max(a,b);
}
/** The last image's history of a moving probe's texel \`t\` (\`probe\`, standing on pixel \`pixel\`): the mean of the probes round where it
 *  stood, on its plane, whose texel's nearest hit lay as far as this image's (code \`code\`), and the fewest images they hold. */
fn spMovingHistory(probe:SpProbe,pixel:vec2u,t:vec2u,code:f32)->SpProbeHistory{
 let none=SpProbeHistory(vec3f(0.0),0.0,0.0);
 let tile=spHistoryTile(probe,pixel);
 if(tile.z<=0.0){return none;}
 var radiance=vec3f(0.0);
 var total=0.0;
 var held=SP_MOVING_IMAGES;
 for(var i=0u;i<4u;i++){
  let neighbour=spHistoryNeighbour(tile.xy,i);
  if(!spHistoryOnPlane(probe,neighbour)){continue;}
  let texel=textureLoad(historyRadiance,vec2i(neighbour*SP_GATHER+t),0);
  let word=u32(max(texel.w,0.0));
  let images=f32(word&7u);
  if(images>0.0&&spHitsAgree(f32(word>>3u),code)){
   radiance+=texel.rgb;
   held=min(held,images);
   total+=1.0;
  }
 }
 if(total<=0.0){return none;}
 return SpProbeHistory(radiance/total,total,held);
}
@compute @workgroup_size(8,8)
fn probeFilter(@builtin(global_invocation_id) id:vec3u){
 let atlas=id.xy/SP_GATHER;
 if(atlas.x>=sp.grid.x||atlas.y>=sp.grid.z){return;}
 let t=id.xy%SP_GATHER;
 let fresh=textureLoad(composite,vec2i(id.xy),0);
 let probe=spProbeOrDead(atlas);
 let index=spIndexOf(atlas);
 var out=fresh;
 // A history of this image alone, where the probe keeps none.
 var images=1.0;
 let filtering=spFlag(SP_FLAG_PROBE_TEMPORAL);
 if(probe.depth>0.0&&filtering){
  let own=probePixels[index];
  let kept=spHistoryRadiance(probe,vec2u(own&0xffffu,own>>16u),t);
  let mixed=mix(kept.radiance,fresh.rgb,accumulationShare(kept.held,1.0,sp.screen.y));
  images=accumulationCount(kept.held,1.0,sp.screen.y);
  let dither=spTargetDither(id.xy,10);
  out=vec4f(spQuantize(mixed,dither),fresh.w);
 }else if(probe.depth>0.0&&spFlag(SP_FLAG_MOVING_HISTORY)&&probeMoving[index]>0.0&&fresh.w>0.0){
  let own=probePixels[index];
  let kept=spMovingHistory(probe,vec2u(own&0xffffu,own>>16u),t,fresh.w);
  if(kept.found>0.0){
   images=min(kept.held+1.0,SP_MOVING_IMAGES);
   out=vec4f(spQuantize(mix(kept.radiance,fresh.rgb,1.0/images),spTargetDither(id.xy,10)),fresh.w);
  }
 }
 textureStore(filtered,vec2i(id.xy),out);
 textureStore(historyOut,vec2i(id.xy),vec4f(out.rgb,select(spMovingWord(fresh.w,images),images,filtering)));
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
