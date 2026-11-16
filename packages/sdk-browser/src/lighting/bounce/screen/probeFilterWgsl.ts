import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { TAU } from '../../../../../math/src/constants.ts'
import { ACCUMULATION_WGSL } from '../../../post/taa/accumulationWgsl.ts'
import { SP_TARGET_DITHER, spCommon, spParams } from './commonWgsl.ts'
import { SP_QUANTIZE } from './gatherWgsl.ts'
import { SP_HISTORY_TILE, SP_ON_PLANE } from './historyTileWgsl.ts'
import { spProbes } from './probesWgsl.ts'
import {
  SCREEN_PROBE_FORMATS as F,
  PROBE_PIXEL_BINDINGS,
  bindingTable,
} from './screenProbeLayout.ts'
import { SP_GROUP_PROBES, groupSpan } from './spatialWgsl.ts'
import { spVectors } from './vectorsWgsl.ts'

/** The temporal filter of the probes' bindings: the probes' records and pixels, the last image's records and
 *  radiance history, this image's composited radiance, the filtered radiance written, the surfaces' vectors, the
 *  radiance history written, and the last image's lists of the adaptive probes of each tile (`spAdaptiveHistory`). */
export const PROBE_FILTER_BINDINGS = bindingTable({
  ...PROBE_PIXEL_BINDINGS,
  historyInfo: [5, 'float'],
  history: [6, 'float'],
  composite: [7, 'float'],
  filtered: [8, { store: F.gather }],
  vectors: [9, 'uint'],
  historyOut: [10, { store: F.gather }],
  lastHeader: [11, 'buffer-read'],
  lastIndices: [12, 'buffer-read'],
})

const B = PROBE_FILTER_BINDINGS.at

/** The square root of the sphere's solid angle: a texel of the equal-area map of `G` texels a side spans `√(4π) / G` of an angle, the
 *  root of its own solid angle (`SP_TEXEL_ANGLE`). */
const TEXEL_ANGLE_SIDE = Math.sqrt(2 * TAU)

/**
 * THE WORD A DIRECTION'S HISTORY KEEPS, the `w` of the probes' radiance history (`SCREEN_PROBE_FORMATS.gather`, a
 * half float): `±(hit · 16 + images)`. `hit` is the code of the nearest hit the direction last saw, halved
 * (`spHitCode` over two; 0 none known: no ray ever fell in it, or a hit under a centimetre); `images` the images its
 * light holds on four bits: each one up to fourteen, the code fifteen the longest (`sp.counts.x`) once it holds that
 * many or fifteen, so that a history climbs an image at a time to the longest whatever it is; the sign says the light
 * it holds is a mover's (`spWordMover`: a ray of the image that wrote it met what moves), which a word of an image at
 * least carries. A whole number under 2048: a half float holds it exactly.
 */
export const SP_DIRECTION_WORD = wgslBlock(
  'SP_DIRECTION_WORD',
  [],
  `const SP_WORD_CODES:f32=15.0;
fn spHistoryWord(hit:f32,images:f32,mover:bool)->f32{
 // An image at least where it holds one; the last code the longest.
 let full=images>=min(f32(sp.counts.x),SP_WORD_CODES);
 let coded=select(clamp(round(images),select(0.0,1.0,images>0.0),SP_WORD_CODES-1.0),SP_WORD_CODES,full);
 return select(1.0,-1.0,mover)*(hit*16.0+coded);
}
fn spWordImages(word:f32)->f32{
 let code=f32(u32(abs(word))&15u);
 return select(code,f32(sp.counts.x),code>=SP_WORD_CODES);
}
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
 * over a tenth), at the same texel (`spDirectionHistory`). Where none of the four stood on its plane — a face narrower than a tile, which
 * adaptive probes alone stand on — it is that of the last image's adaptive probe nearest it on its plane, of the tile where it stood
 * (`spAdaptiveHistory`, that image's lists of the tiles): such a probe read none, and showed one image of rays at every image, at rest
 * too (#1598: the pillar's narrow face flickered). It is kept as long as no mover touched it:
 * - a direction this image's ray of which met what moves (the composite's mark, the code's sign) takes this
 *   image's light alone and is marked a mover's: a mover's light is never accumulated;
 * - a neighbour's history marked a mover's is not read: the image a mover leaves a direction, the direction takes
 *   its still light again;
 * - a texel beside one a mover's ray met (the composite's `SP_BESIDE_MOVER` on its code: its eight neighbours across the
 *   octahedron's folds, `spBesideMover`, `compositeWgsl.ts`) reads no history, whether a ray fell in it or not: a ray lands in
 *   one of the four texels round its point, so a texel's history holds the light of the directions up to a texel from its
 *   centre. A texel no ray fell in: a quarter of the texels a mover newly covers had no ray the image it came, and kept the
 *   light it hid as a still history — where it stopped, a strip at its leading edge took that light at a tenth an image;
 *   shown none, the spatial filter fills it, its next ray counts whole. A texel a ray fell in: its ray passed beside the
 *   mover, its history held the mover's light too — where a box left, the texels round the directions it filled kept its
 *   red, 0.5 level over the floor's light at the first image, leaving at a tenth an image (#1598); its own ray alone is
 *   shown. The composite marks it from its workgroup's memory, where the probe's texels are; no load here.
 * No hit is weighed against the history's: a texel's nearest hit is one image's least of the one to four rays the
 * composite's noise lands in it, over a texel of the octahedron's breadth, and on any surface seen aslant it ranged
 * past a quarter of its distance from image to image — a still direction lost its history at every few images and
 * a still wall boiled. What moves is told by the marks. The marks are a still probe's (its surface's speed none); a
 * probe on a mover sees the still world move against it at every ray: it reads its history whatever the marks, each
 * direction held to the images over which the probe moves across its hit by half a texel at most (`spMovingImages`: half a
 * texel's breadth, `SP_TEXEL_ANGLE`, times the hit's distance over the probe's speed, one image at least) — the light it
 * keeps was seen from places whose view of that hit differs by less than the texel's own breadth, which the landing
 * blurs already. It writes its directions still, so the image it stops it reads them on and climbs to the longest (#1598:
 * held to seven images whatever its hits, a block stopped at 6 m/s kept a metre of its path and its lit face took seven
 * to ten images to settle; every direction dropped the image it stopped, its faces showed one image of rays, the worst
 * block of a stop 27 to 29 at the first image against 2.7 to 4 at rest).
 * The new light enters at the engine's accumulation share of the images the history holds, the weighed mean of the
 * neighbours read (`accumulationShare`), held to the pixels' longest (`sp.counts.x`,
 * `screenProbeMaxFramesAccumulated`): a still direction averages as many images as a pixel's history did. A texel
 * no ray fell in mixes its none at that share — a ray lands in one of four texels by the tile's noise, the
 * composite's — and keeps the history's hit; one with no history and no ray knows nothing (no image, no code: the
 * spatial filter fills it from its neighbours). The result is written twice: quantized as the 11-11-10 target of the
 * reference is, dithered by a hash of the texel and the frame's rank plus ten, with the code of its nearest hit, for
 * the spatial filter; unrounded, with its word (`SP_DIRECTION_WORD`), for the next image — rounded again at every
 * image, a settled history walked a step of the target up and down by the dither's draw.
 * What a probe's texels read alike — its record, its pixel, where it stood (its vectors' texel and a projection) and the
 * four last-image records round it with their plane tests — is made once for each probe the workgroup's texels lie in
 * (`spFillFilterProbes`, workgroup memory, `SpFilterProbe`), where each texel made it: of a texel's fourteen loads nine
 * go, the composite's texel and the four history texels stay, the values and the sums the same, bit for bit.
 */
const SP_PROBE_FILTER = wgslBlock(
  'SP_PROBE_FILTER',
  [
    SP_QUANTIZE,
    SP_TARGET_DITHER,
    SP_HISTORY_TILE,
    SP_ON_PLANE,
    ACCUMULATION_WGSL,
    SP_DIRECTION_WORD,
    SP_GROUP_PROBES,
  ],
  `const SP_TEXEL_ANGLE:f32=${wgslF32(TEXEL_ANGLE_SIDE)}/f32(SP_GATHER);
@group(0) @binding(${B.pixels}) var<storage,read> probePixels:array<u32>;
@group(0) @binding(${B.historyInfo}) var historyInfo:texture_2d<f32>;
@group(0) @binding(${B.history}) var historyRadiance:texture_2d<f32>;
@group(0) @binding(${B.composite}) var composite:texture_2d<f32>;
@group(0) @binding(${B.filtered}) var filtered:texture_storage_2d<${F.gather},write>;
@group(0) @binding(${B.historyOut}) var historyOut:texture_storage_2d<${F.gather},write>;
@group(0) @binding(${B.lastHeader}) var<storage,read> lastHeader:array<u32>;
@group(0) @binding(${B.lastIndices}) var<storage,read> lastIndices:array<u32>;
/** A direction's history read round a point: the light, the weight found, the images held, the farthest halved hit. */
struct SpProbeHistory{radiance:vec3f,found:f32,held:f32,hit:f32,}
/** The images a direction of a probe on a mover keeps at most: those over which the probe, moving \`speed\` metres an image, moves across
 *  the direction's hit (\`hit\`, its code halved, \`SP_DIRECTION_WORD\`) by half a texel at most — one at least, \`longest\` at most. */
fn spMovingImages(speed:f32,hit:f32,longest:f32)->f32{
 return clamp(floor(0.5*SP_TEXEL_ANGLE*spHitFromCode(2.0*hit)/speed),1.0,longest);
}
/** What every texel of a probe reads alike (\`spFilterProbeOf\`): its signed depth and its surface's speed, and the last image's four
 *  uniform probes round where it stood (\`spHistoryNeighbour\`, each packed \`x | y << 16\`) with the bilinear share of each that stood on
 *  its plane (\`spCornerShare\`), -1 for one that did not, and for all four where the history is not read or it stood off the last image;
 *  where none stood on its plane, the adaptive probe \`spAdaptiveHistory\` finds, first and whole. */
struct SpFilterProbe{depth:f32,speed:f32,neighbours:vec4u,shares:vec4f,}
/** The probes of the workgroup's texels, row by row from the first (\`spGroupProbes\`), made once before its texels read them. */
var<workgroup> spFilterProbes:array<SpFilterProbe,SP_FILTER_PROBES>;
/** Whether the last image's probe \`neighbour\` stood on a lit surface on the plane of \`probe\`. */
fn spHistoryOnPlane(probe:SpProbe,neighbour:vec2u)->bool{
 let kept=textureLoad(historyInfo,vec2i(neighbour),0);
 return kept.w>0.0&&spOnPlane(kept.xyz,probe.P,probe.N,probe.depth);
}
/** The last image's adaptive probe nearest the point of \`probe\` on its plane (\`spHistoryOnPlane\`), among those that image kept for the
 *  tile where the point stood (\`at\`, in the tiles of that image's jitter, \`spHistoryTile\`; its lists \`lastHeader\` and \`lastIndices\`, a
 *  probe numbered past the atlas's rows left out): its atlas place packed \`x | y << 16\`, all ones for none. */
fn spAdaptiveHistory(probe:SpProbe,at:vec2f)->u32{
 let tile=vec2u(clamp(floor(at+vec2f(0.5/f32(sp.size.z))),vec2f(0.0),vec2f(sp.grid.xy-vec2u(1u))));
 let tileIndex=tile.y*sp.grid.x+tile.x;
 var kept=lastHeader[tileIndex];
 var best=0xffffffffu;
 var nearest=0.0;
 while(kept!=0u){
  let rank=firstTrailingBit(kept);
  kept^=1u<<rank;
  let number=lastIndices[tileIndex*SP_SAMPLES+rank];
  if(number>=sp.grid.w){continue;}
  let place=spAtlasOf(sp.counts.y+number);
  if(!spHistoryOnPlane(probe,place)){continue;}
  let apart=distance(textureLoad(historyInfo,vec2i(place),0).xyz,probe.P);
  if(best==0xffffffffu||apart<nearest){
   best=place.x|(place.y<<16u);
   nearest=apart;
  }
 }
 return best;
}
/** The bilinear share of the last image's uniform probe \`i\` of the four round the place \`at\`, in tiles. */
fn spCornerShare(at:vec2f,i:u32)->f32{
 let f=fract(at);
 return select(1.0-f.x,f.x,(i&1u)!=0u)*select(1.0-f.y,f.y,(i>>1u)!=0u);
}
/** What the texels of the probe at the atlas place \`atlas\` read alike: its record's depth (none past the atlas or past the probes placed)
 *  and speed, and, where its history is read (\`SP_FLAG_TEMPORAL\`), the last image's probes round where its point stood
 *  (\`spHistoryTile\`, from its pixel) on its plane with their shares. */
fn spFilterProbeOf(atlas:vec2u)->SpFilterProbe{
 var out=SpFilterProbe(-1.0,0.0,vec4u(0u),vec4f(-1.0));
 if(atlas.x>=sp.grid.x||atlas.y>=sp.grid.z){return out;}
 let probe=spProbeOrDead(atlas);
 out.depth=probe.depth;
 out.speed=probe.speed;
 if(!(probe.depth>0.0)||!spFlag(SP_FLAG_TEMPORAL)){return out;}
 let own=probePixels[spIndexOf(atlas)];
 let tile=spHistoryTile(probe,vec2u(own&0xffffu,own>>16u));
 if(tile.z<=0.0){return out;}
 for(var i=0u;i<4u;i++){
  let neighbour=spHistoryNeighbour(tile.xy,i);
  out.neighbours[i]=neighbour.x|(neighbour.y<<16u);
  if(spHistoryOnPlane(probe,neighbour)){out.shares[i]=spCornerShare(tile.xy,i);}
 }
 // No uniform probe stood on its plane: the last image's adaptive probe nearest it there, whole.
 if(all(out.shares<vec4f(0.0))){
  let adaptive=spAdaptiveHistory(probe,tile.xy);
  if(adaptive!=0xffffffffu){
   out.neighbours[0]=adaptive;
   out.shares[0]=1.0;
  }
 }
 return out;
}
/** Each lane of the workgroup \`wg\` makes its share of the probes its texels lie in (\`spFilterProbeOf\`). */
fn spFillFilterProbes(wg:vec2u,lane:u32){
 let probes=spGroupProbes(wg);
 for(var p=lane;p<probes.span.x*probes.span.y;p+=64u){
  spFilterProbes[p]=spFilterProbeOf(probes.first+vec2u(p%probes.span.x,p/probes.span.x));
 }
}
/** The history of texel \`t\` of the probe \`own\` (\`SpFilterProbe\`): the last image's probes round where it stood, on its plane,
 *  holding an image, not a mover's where \`marks\`; none where none. */
fn spDirectionHistory(own:SpFilterProbe,t:vec2u,marks:bool)->SpProbeHistory{
 let none=SpProbeHistory(vec3f(0.0),0.0,0.0,0.0);
 var sum=vec4f(0.0);
 var held=0.0;
 var farthest=0.0;
 for(var i=0u;i<4u;i++){
  let w=own.shares[i];
  if(w<0.0){continue;}
  let neighbour=vec2u(own.neighbours[i]&0xffffu,own.neighbours[i]>>16u);
  let texel=textureLoad(historyRadiance,vec2i(neighbour*SP_GATHER+t),0);
  let images=spWordImages(texel.w);
  let was=spWordHit(texel.w);
  if(!(images>0.0)||(marks&&spWordMover(texel.w))){continue;}
  sum+=vec4f(texel.rgb,1.0)*w;
  held+=images*w;
  farthest=max(farthest,was);
 }
 if(!(sum.w>0.0)){return none;}
 return SpProbeHistory(sum.rgb/sum.w,sum.w,round(held/sum.w),farthest);
}
/** The texel \`id\` of the workgroup \`wg\` filtered, its probe made (\`spFillFilterProbes\`). */
fn spFilterTexel(id:vec2u,wg:vec2u){
 let atlas=id/SP_GATHER;
 if(atlas.x>=sp.grid.x||atlas.y>=sp.grid.z){return;}
 let t=id%SP_GATHER;
 let fresh=textureLoad(composite,vec2i(id),0);
 let probes=spGroupProbes(wg);
 let probe=spFilterProbes[(atlas.y-probes.first.y)*probes.span.x+atlas.x-probes.first.x];
 // The composite's code: the nearest hit's, with \`SP_BESIDE_MOVER\` on it beside a texel a mover's ray met.
 let word=abs(fresh.w);
 let beside=word>=SP_BESIDE_MOVER;
 let code=word-select(0.0,SP_BESIDE_MOVER,beside);
 let hit=floor(code*0.5);
 // A probe whose surface does not move drops a direction a mover met; one on a mover reads its history whatever the marks.
 let marks=probe.speed==0.0;
 let mover=marks&&fresh.w<0.0;
 var out=vec4f(fresh.rgb,code);
 var light=fresh.rgb;
 var images=select(0.0,1.0,code>0.0);
 var kept=hit;
 if(probe.depth>0.0&&spFlag(SP_FLAG_TEMPORAL)&&!mover){
  let history=spDirectionHistory(probe,t,marks);
  // A still probe's texel beside one a mover's ray met cannot vouch for its history: it holds the light of the directions round it.
  if(history.found>0.0&&!(marks&&beside)){
   kept=select(history.hit,hit,code>0.0);
   // A probe on a mover keeps a direction as long as its view of the hit moves by half a texel at most.
   var most=f32(sp.counts.x);
   if(!marks){most=spMovingImages(probe.speed,kept,most);}
   light=mix(history.radiance,fresh.rgb,accumulationShare(history.held,1.0,most));
   images=accumulationCount(history.held,1.0,most);
   out=vec4f(spQuantize(light,spTargetDither(id,10)),select(2.0*kept,code,code>0.0));
  }
 }
 textureStore(filtered,vec2i(id),out);
 // A probe on a mover writes its directions still: the image it stops, it reads them on.
 textureStore(historyOut,vec2i(id),vec4f(light,spHistoryWord(kept,images,mover)));
}
@compute @workgroup_size(8,8)
fn probeFilter(@builtin(global_invocation_id) id:vec3u,@builtin(workgroup_id) wg:vec3u,@builtin(local_invocation_index) lane:u32){
 spFillFilterProbes(wg.xy,lane);
 workgroupBarrier();
 spFilterTexel(id.xy,wg.xy);
}`,
)

/** The temporal filter of the probes' program over `gather × gather` texels a probe and `samples` of a tile. */
export const probeFilterShader = (gather: number, samples: readonly [number, number]) =>
  wgslProgram(
    `${spParams(B.params)}
${wgslConsts({ SP_GATHER: gather, SP_FILTER_PROBES: groupSpan(gather) ** 2 })}`,
    [
      spCommon(samples),
      spProbes(B.info, B.normal, B.counts),
      spVectors(B.vectors),
      SP_PROBE_FILTER,
    ],
  )
