import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import type { ScreenProbeSettings } from '../../../../../sdk-core/src/bounce/screenProbeOptions.ts'
import { SP_HISTORY_TILE } from './historyTileWgsl.ts'

/**
 * THE LIGHT THAT MOVED (#1598): what a mover gives and takes reaches every pixel's history the image the probes' rays find it, the
 * history keeping its images.
 *
 * Where a mover stands a few metres off a surface, the share of the surface's probes' rays that meet it is a hundredth or less, and
 * the fast update — which cuts a pixel's history by that share, from a fiftieth on (`spFastAmount`), as the reference's does — leaves
 * the pixel its whole history: the light a car gives a wall behind it and the light it hides from it entered that history at one image
 * in eleven and stayed, a red and dark smear that followed the car late and faded once it stopped, ten images to two thirds of it,
 * twenty-four to nine tenths. No count of images can be cut there without bringing the probes' grain back over the whole of the
 * mover's reach. The change is measured where it is known, by direction, and carried into the history as it is.
 *
 * - THE RECORD of a probe, `PROBE_MOVED_WORDS` words a probe, one buffer an image's turn (`ScreenProbeResources.moved`): whether a
 *   ray of it met what moves this image (`SP_MOVED_NOW`), whether its moved light is measured (`SP_MOVED_GATED`: a probe on a lit surface
 *   with a history, a ray of which met what moves, or one of the last image's four probes round where it stood had, `spMovedBefore`), its point and depth, the light its
 *   texels show along its normal (`light`), and the light that came and the light that went along it in the texels whose hit moves
 *   (`came`, `went`), each channel a whole number of `SP_MOVED_ONE`-ths of the brightest ray (`spMovedFixed`), the nearest hit of its
 *   texels whose hit moves (`nearest`, `SP_MOVED_FAR` where none), and the spread of the change round it (`spread`: whether its window
 *   held a measured probe, the change and the light, floats). The composite writes it (`spMovedRecord`, a group a probe: the light
 *   summed in the group's memory), the temporal filter of the probes adds the change to it (`spMovedAdd`), the spread follows
 *   (`spMovedSpread`), the temporal pass reads it (`spMovedShare`).
 * - THE CHANGE, by texel (`spMovedAdd`): where the record is measured, a texel whose hit moves this image (the composite writes its
 *   code negative) or moved at the last image (the history's word negative at one of the last image's probes on its plane round
 *   where it stood) adds what it shows now less what they showed, along the probe's normal. Only those texels: the grain of the
 *   still ones, which the history is there to average, never enters it.
 * - THE SPREAD, by probe (`spMovedSpread`): a probe's change is one draw of what a mover gives its surface — a wall six metres off a
 *   car meets it with one ray of 64 or none, which ray the image's jitter picks —, while what the mover gives or hides there is one
 *   wide field that varies over the mover's own distance. Each uniform probe takes the change of the probes of the window of
 *   `SP_SPREAD_REACH` tiles round its own, on its plane, by a tent of their tiles and by how far they stand against the nearest a
 *   mover was met from the window's measured probes (`SP_MOVED_AT_NEAREST`, the composite's): the change over every probe on the
 *   plane, the light over the measured ones. Measured by its own probe alone, each tile's draw of rays came and went from image to
 *   image all over the wall, soft patches a tile wide that moved with no mover.
 * - THE SHARE, by pixel (`spMovedShare`): the spread change and light of the four uniform probes round the pixel, each by its place in
 *   the tile and how near the pixel's plane it stands (the interpolation's weights, `spInterpolation`, at no jitter), over those whose
 *   window held a measured probe; the share of the light that came is the change over the light now, the share that went the change
 *   over the light before (now less the change), each channel apart, held to one.
 * - THE HISTORY carried (`spMovedLight`, before the blend, `temporalWgsl.ts`): the light that came is the share of this image's
 *   light the pixel reads — never a division by the light before, which is near none on a wall in shade a car comes into the sun
 *   beside, the share near one and right —, the light that went the share of the history: so the history rises at most by the light
 *   the pixel reads now and falls at most to none, whatever the noise of the probes' sums. Its count is untouched. The rough specular is
 *   carried by the same share; the light at the back of a thin sheet, which the probes' rays along its normal do not measure, is not.
 *
 * A still world — no ray of a probe meets what moves this image, none did at the last — measures no probe and writes the words it
 * wrote before, bit for bit.
 */
export const PROBE_MOVED_WORDS = 22

/** The words of the record: its flags, point, depth, light, the light that came and the light that went, the nearest hit that moves, and
 *  the spread: whether it is measured, the change and the light. */
const RECORD = {
  flags: 0,
  point: 1,
  depth: 4,
  light: 5,
  came: 8,
  went: 11,
  nearest: 14,
  spread: 15,
  spreadChange: 16,
  spreadLight: 19,
} as const

/** The record's layout and flags, which every program that reads it shares. */
const SP_MOVED_WORDS = wgslBlock(
  'SP_MOVED_WORDS',
  [],
  wgslConsts({
    SP_MOVED_WORDS: PROBE_MOVED_WORDS,
    SP_MOVED_AT_FLAGS: RECORD.flags,
    SP_MOVED_AT_POINT: RECORD.point,
    SP_MOVED_AT_DEPTH: RECORD.depth,
    SP_MOVED_AT_LIGHT: RECORD.light,
    SP_MOVED_AT_CAME: RECORD.came,
    SP_MOVED_AT_WENT: RECORD.went,
    SP_MOVED_AT_NEAREST: RECORD.nearest,
    SP_MOVED_AT_SPREAD: RECORD.spread,
    SP_MOVED_AT_SPREAD_CHANGE: RECORD.spreadChange,
    SP_MOVED_AT_SPREAD_LIGHT: RECORD.spreadLight,
    SP_MOVED_NOW: 1,
    SP_MOVED_GATED: 2,
    // The greatest finite float's bits: the nearest hit of a probe none of whose hits moves.
    SP_MOVED_FAR: 0x7f7fffff,
  }),
)

/** A light along a probe's normal as the record keeps it (`spMovedFixed`): a texel's share of the sphere (`SP_TEXELS` of them, of one
 *  solid angle each) times its cosine, in `SP_MOVED_ONE`-ths of the brightest a ray may be (`spMaxRay`). A probe's texels add to the
 *  brightest ray's at most, under the 2^32 a word holds. The light given is none or more. */
const SP_MOVED_FIXED = wgslBlock(
  'SP_MOVED_FIXED',
  [],
  `const SP_MOVED_ONE:f32=16777216.0;
fn spMovedFixed(light:vec3f,cosine:f32)->vec3u{
 return vec3u(round(light/spMaxRay()*(cosine/f32(SP_TEXELS))*SP_MOVED_ONE));
}
fn spMovedDirection(t:vec2u)->vec3f{return equalAreaDecode((vec2f(t)+vec2f(0.5))/f32(SP_GATHER));}`,
)

/**
 * THE COMPOSITE'S PART (`spMovedRecord`, `moved` this turn's records, `last` the last image's), a group a probe: `spMovedBegin` empties
 * the group's light; once the texels are written, the group's first thread decides whether the record is measured (`spMovedGate`: the
 * probe on a lit surface with a history, a ray of it on what moves, or one of the last image's four probes round where it stood had one,
 * `spMovedBefore`); where it is, every thread adds its texels' light along the probe's normal (`spMovedMeasured`, `spMovedLightAdd`:
 * the group's memory, three words); then the first thread writes the record (`spMovedWrite`) — the light where it is measured, none
 * come nor gone yet, and the nearest hit of the texels whose hit moves (`spMovedNearest`, a word of the group's memory, its float's
 * bits: the order of positive floats is the order of their bits). A probe whose record is not measured pays the first thread's look at
 * the last image and the record's words alone. A program that names it declares the surfaces' vectors (`spVectors`).
 */
export const spMovedRecord = (moved: number, last: number) =>
  wgslBlock(
    `spMovedRecord(${moved}, ${last})`,
    [SP_MOVED_WORDS, SP_MOVED_FIXED, SP_HISTORY_TILE],
    `@group(0) @binding(${moved}) var<storage,read_write> probeMoved:array<u32>;
@group(0) @binding(${last}) var<storage,read> probeMovedLast:array<u32>;
var<workgroup> movedLight:array<atomic<u32>,3>;
var<workgroup> movedNearest:atomic<u32>;
var<workgroup> movedFlags:u32;
fn spMovedBegin(lane:u32){
 if(lane<3u){atomicStore(&movedLight[lane],0u);}
 if(lane==3u){atomicStore(&movedNearest,SP_MOVED_FAR);}
}
fn spMovedNearest(distance:f32){atomicMin(&movedNearest,bitcast<u32>(max(distance,0.0)));}
fn spMovedBefore(probe:SpProbe,pixel:vec2u)->bool{
 let tile=spHistoryTile(probe,pixel);
 if(tile.z<=0.0){return false;}
 for(var i=0u;i<4u;i++){
  let at=spIndexOf(spHistoryNeighbour(tile.xy,i))*SP_MOVED_WORDS;
  if((probeMovedLast[at+SP_MOVED_AT_FLAGS]&SP_MOVED_NOW)!=0u){return true;}
 }
 return false;
}
fn spMovedGate(probe:SpProbe,pixel:vec2u,moves:bool){
 let gated=probe.depth>0.0&&spFlag(SP_FLAG_MOVING_HISTORY)&&(moves||spMovedBefore(probe,pixel));
 movedFlags=select(0u,SP_MOVED_NOW,moves)|select(0u,SP_MOVED_GATED,gated);
}
fn spMovedMeasured()->bool{return (movedFlags&SP_MOVED_GATED)!=0u;}
fn spMovedLightAdd(shown:vec3f,texel:u32,N:vec3f){
 let added=spMovedFixed(shown,max(dot(spMovedDirection(vec2u(texel%SP_GATHER,texel/SP_GATHER)),N),0.0));
 atomicAdd(&movedLight[0],added.x);
 atomicAdd(&movedLight[1],added.y);
 atomicAdd(&movedLight[2],added.z);
}
fn spMovedWrite(index:u32,probe:SpProbe){
 let at=index*SP_MOVED_WORDS;
 let gated=spMovedMeasured();
 probeMoved[at+SP_MOVED_AT_FLAGS]=movedFlags;
 probeMoved[at+SP_MOVED_AT_POINT]=bitcast<u32>(probe.P.x);
 probeMoved[at+SP_MOVED_AT_POINT+1u]=bitcast<u32>(probe.P.y);
 probeMoved[at+SP_MOVED_AT_POINT+2u]=bitcast<u32>(probe.P.z);
 probeMoved[at+SP_MOVED_AT_DEPTH]=bitcast<u32>(probe.depth);
 probeMoved[at+SP_MOVED_AT_NEAREST]=atomicLoad(&movedNearest);
 for(var k=0u;k<3u;k++){
  probeMoved[at+SP_MOVED_AT_LIGHT+k]=select(0u,atomicLoad(&movedLight[k]),gated);
  probeMoved[at+SP_MOVED_AT_CAME+k]=0u;
  probeMoved[at+SP_MOVED_AT_WENT+k]=0u;
 }
}`,
  )

/**
 * THE TEMPORAL FILTER OF THE PROBES' PART (`spMovedAdd`, `moved` this turn's records): where the probe's record is measured, a texel `t`
 * whose hit moves now (`moves`) or moved at the last image adds what it shows now (`shown`) less what the last image's probes on its
 * plane round where it stood showed (`spShownBefore`: their mean, and whether any of their words is negative, a hit that moved), the
 * light that came and the light that went apart, along the probe's normal. A texel no probe of the last image stood on the plane of adds
 * nothing. A program that names it declares the probes' history (`historyRadiance`) and its plane test (`spHistoryOnPlane`).
 */
export const spMovedAdd = (moved: number) =>
  wgslBlock(
    `spMovedAdd(${moved})`,
    [SP_MOVED_WORDS, SP_MOVED_FIXED, SP_HISTORY_TILE],
    `@group(0) @binding(${moved}) var<storage,read_write> probeMoved:array<atomic<u32>>;
struct SpShownBefore{radiance:vec3f,found:f32,moved:bool,}
fn spShownBefore(probe:SpProbe,pixel:vec2u,t:vec2u)->SpShownBefore{
 var before=SpShownBefore(vec3f(0.0),0.0,false);
 let tile=spHistoryTile(probe,pixel);
 if(tile.z<=0.0){return before;}
 for(var i=0u;i<4u;i++){
  let neighbour=spHistoryNeighbour(tile.xy,i);
  if(!spHistoryOnPlane(probe,neighbour)){continue;}
  let texel=textureLoad(historyRadiance,vec2i(neighbour*SP_GATHER+t),0);
  before.radiance=before.radiance+texel.rgb;
  before.found=before.found+1.0;
  before.moved=before.moved||texel.w<0.0;
 }
 if(before.found>0.0){before.radiance=before.radiance/before.found;}
 return before;
}
fn spMovedAdd(index:u32,probe:SpProbe,pixel:vec2u,t:vec2u,shown:vec3f,moves:bool){
 let at=index*SP_MOVED_WORDS;
 if((atomicLoad(&probeMoved[at+SP_MOVED_AT_FLAGS])&SP_MOVED_GATED)==0u){return;}
 let before=spShownBefore(probe,pixel,t);
 if(before.found<=0.0||!(moves||before.moved)){return;}
 let cosine=max(dot(spMovedDirection(t),probe.N),0.0);
 let change=shown-before.radiance;
 let came=spMovedFixed(max(change,vec3f(0.0)),cosine);
 let went=spMovedFixed(max(-change,vec3f(0.0)),cosine);
 for(var k=0u;k<3u;k++){
  if(came[k]>0u){atomicAdd(&probeMoved[at+SP_MOVED_AT_CAME+k],came[k]);}
  if(went[k]>0u){atomicAdd(&probeMoved[at+SP_MOVED_AT_WENT+k],went[k]);}
 }
}`,
  )

/**
 * THE SPREAD'S PART (`spMovedSpread`, `moved` this turn's records), a thread a uniform probe once the temporal filter of the probes added
 * every texel's change (`spreadMoved`, `probeFilterWgsl.ts`): the change and the light of the probes of the window of `SP_SPREAD_REACH`
 * tiles round the probe's own — the change over every live probe, the light over the measured ones —, each weighed by the tent of its
 * tile (one at the probe's own, a step of one over the reach plus one less each tile off along each axis), by how near the probe's plane it
 * stands, as the share weighs a probe (`exp2(scale · (distance / depth)²)`), and by how far it stands against the nearest a mover was met
 * from the window's measured probes (`exp2(-2 · (distance / nearest)²)`): what a mover gives a surface varies over the mover's own
 * distance — a wall six metres off takes its window whole, the road a wheel stands on its next tiles alone. A window that holds no measured
 * probe spreads none, and the record says so (`SP_MOVED_AT_SPREAD` zero): a still world's every probe. Reads, a probe: the window's flags,
 * 49 words; where one is measured, the nearest each measured one met, the probe's own record (`spProbeOrDead`), then for each live probe of
 * the window its depth, point, flags, change and light, fourteen words. A program that names it declares the probes' records.
 */
export const spMovedSpread = (moved: number) =>
  wgslBlock(
    `spMovedSpread(${moved})`,
    [spMovedAdd(moved)],
    `const SP_SPREAD_REACH:i32=3;
const SP_SPREAD_NONE:u32=0xffffffffu;
fn spMovedWords(at:u32)->vec3u{return vec3u(atomicLoad(&probeMoved[at]),atomicLoad(&probeMoved[at+1u]),atomicLoad(&probeMoved[at+2u]));}
fn spMovedMeasuredAt(at:u32)->bool{return (atomicLoad(&probeMoved[at+SP_MOVED_AT_FLAGS])&SP_MOVED_GATED)!=0u;}
/** The record of the probe of the tile \`step\` tiles from \`tile\`, \`SP_SPREAD_NONE\` past the grid. */
fn spSpreadAt(tile:vec2u,step:vec2i)->u32{
 let q=vec2i(tile)+step;
 if(any(q<vec2i(0))||any(q>=vec2i(sp.grid.xy))){return SP_SPREAD_NONE;}
 return spIndexOf(vec2u(q))*SP_MOVED_WORDS;
}
/** The nearest a mover was met from the measured probes of the window round \`tile\`, below zero where none is measured. */
fn spSpreadNearest(tile:vec2u)->f32{
 var nearest=-1.0;
 for(var y=-SP_SPREAD_REACH;y<=SP_SPREAD_REACH;y++){
  for(var x=-SP_SPREAD_REACH;x<=SP_SPREAD_REACH;x++){
   let at=spSpreadAt(tile,vec2i(x,y));
   if(at==SP_SPREAD_NONE||!spMovedMeasuredAt(at)){continue;}
   let met=bitcast<f32>(atomicLoad(&probeMoved[at+SP_MOVED_AT_NEAREST]));
   nearest=select(min(nearest,met),met,nearest<0.0);
  }
 }
 return nearest;
}
fn spMovedSpread(tile:vec2u){
 let nearest=spSpreadNearest(tile);
 var probe=SpProbe(vec3f(0.0),-1.0,vec3f(0.0),0.0,false,false);
 if(nearest>=0.0){probe=spProbeOrDead(tile);}
 let scale=select(sp.weights.x,sp.foliage.z,probe.foliage);
 let edge=f32(SP_SPREAD_REACH+1);
 var change=vec4f(0.0);
 var light=vec4f(0.0);
 for(var y=-SP_SPREAD_REACH;y<=SP_SPREAD_REACH&&probe.depth>0.0;y++){
  for(var x=-SP_SPREAD_REACH;x<=SP_SPREAD_REACH;x++){
   let at=spSpreadAt(tile,vec2i(x,y));
   if(at==SP_SPREAD_NONE||!(bitcast<f32>(atomicLoad(&probeMoved[at+SP_MOVED_AT_DEPTH]))>0.0)){continue;}
   let Q=bitcast<vec3f>(spMovedWords(at+SP_MOVED_AT_POINT));
   let away=dot(Q-probe.P,probe.N)/probe.depth;
   let far=length(Q-probe.P)/max(nearest,1e-4);
   let w=(1.0-abs(f32(x))/edge)*(1.0-abs(f32(y))/edge)*exp2(scale*away*away-2.0*far*far);
   change+=w*vec4f(vec3f(spMovedWords(at+SP_MOVED_AT_CAME))-vec3f(spMovedWords(at+SP_MOVED_AT_WENT)),1.0);
   if(spMovedMeasuredAt(at)){light+=w*vec4f(vec3f(spMovedWords(at+SP_MOVED_AT_LIGHT)),1.0);}
  }
 }
 let spread=light.w>0.0;
 let own=spIndexOf(tile)*SP_MOVED_WORDS;
 let changed=bitcast<vec3u>(select(vec3f(0.0),change.xyz/change.w,spread));
 let lit=bitcast<vec3u>(select(vec3f(0.0),light.xyz/light.w,spread));
 atomicStore(&probeMoved[own+SP_MOVED_AT_SPREAD],select(0u,1u,spread));
 for(var k=0u;k<3u;k++){
  atomicStore(&probeMoved[own+SP_MOVED_AT_SPREAD_CHANGE+k],changed[k]);
  atomicStore(&probeMoved[own+SP_MOVED_AT_SPREAD_LIGHT+k],lit[k]);
 }
}`,
  )

/**
 * THE TEMPORAL PASS'S PART (`spMovedShare`, `moved` this turn's records): the share of a pixel's light that moved this image, each
 * channel apart, in [-1, 1] — what came over the light now, what went over the light before —, from the spread change and light of the
 * four uniform probes round the pixel `pixel` of surface `s` (bilinear in the tile, the pixel's place cut to a whole pixel once the
 * tile's jitter is out, each by how near the pixel's plane it stands, `exp2(scale · (distance / depth)²)` as the interpolation weighs it);
 * none where no probe on its plane spread one. `spMovedLight` is a history `history` carried by the share `share`, the pixel's light this
 * image `fresh`.
 */
export const spMovedShare = (moved: number) =>
  wgslBlock(
    `spMovedShare(${moved})`,
    [SP_MOVED_WORDS],
    `@group(0) @binding(${moved}) var<storage,read> probeMoved:array<u32>;
fn spMovedRead(at:u32)->vec3f{return bitcast<vec3f>(vec3u(probeMoved[at],probeMoved[at+1u],probeMoved[at+2u]));}
fn spMovedShare(pixel:vec2u,s:SpSurface)->vec3f{
 let size=vec2f(sp.size.xy);
 let full=floor(clamp(vec2f(pixel)-vec2f(spTileJitter(sp.mode.x)),vec2f(0.0),size-vec2f(1.0)));
 let last=max(sp.grid.xy,vec2u(2u))-vec2u(2u);
 let tile=min(vec2u(full/f32(sp.size.z)),last);
 let bilinear=(full-vec2f(tile*sp.size.z)+vec2f(1.0))/f32(sp.size.z+2u);
 let edge=sp.grid.xy-vec2u(1u);
 // A pixel no probe round which spread a change — a still world's every pixel — reads the four words that say so alone.
 var asked=false;
 for(var i=0u;i<4u;i++){
  let at=spIndexOf(min(tile+vec2u(i&1u,i>>1u),edge))*SP_MOVED_WORDS;
  asked=asked||probeMoved[at+SP_MOVED_AT_SPREAD]!=0u;
 }
 if(!asked){return vec3f(0.0);}
 let depth=spDepthOf(s.P);
 let scale=select(sp.weights.x,sp.foliage.z,s.foliage);
 var change=vec3f(0.0);
 var light=vec3f(0.0);
 var total=0.0;
 var measured=0.0;
 for(var i=0u;i<4u;i++){
  let at=spIndexOf(min(tile+vec2u(i&1u,i>>1u),edge))*SP_MOVED_WORDS;
  if(!(bitcast<f32>(probeMoved[at+SP_MOVED_AT_DEPTH])>0.0)){continue;}
  let Q=bitcast<vec3f>(vec3u(probeMoved[at+SP_MOVED_AT_POINT],probeMoved[at+SP_MOVED_AT_POINT+1u],probeMoved[at+SP_MOVED_AT_POINT+2u]));
  let away=dot(Q-s.P,s.N)/depth;
  let along=select(1.0-bilinear.x,bilinear.x,(i&1u)!=0u)*select(1.0-bilinear.y,bilinear.y,(i>>1u)!=0u);
  let w=along*exp2(scale*away*away);
  total+=w;
  if(probeMoved[at+SP_MOVED_AT_SPREAD]==0u){continue;}
  change+=w*spMovedRead(at+SP_MOVED_AT_SPREAD_CHANGE);
  light+=w*spMovedRead(at+SP_MOVED_AT_SPREAD_LIGHT);
  measured+=w;
 }
 if(!(total>SP_MIN_WEIGHT)||!(measured>0.0)){return vec3f(0.0);}
 let moved=change/total;
 let now=light/measured;
 return clamp(moved/max(max(now,now-moved),vec3f(1e-30)),vec3f(-1.0),vec3f(1.0));
}
fn spMovedLight(history:vec3f,fresh:vec3f,share:vec3f)->vec3f{
 return select(history*(vec3f(1.0)+share),history+share*max(fresh,vec3f(0.0)),share>vec3f(0.0));
}`,
  )

/**
 * THE IMAGES THE SCREEN PROBES TAKE TO FOLLOW A MOVER (the ghost proofs' `follows`): what their rays find of it — its light, and the
 * light it hides — is in every pixel's history the image they find it (`spMovedShare`); the screen's answer is the light the last lit
 * image holds, one image old, the scene's this image's — where the image cast both the radiance cache's rays and the scene stage's through
 * the scene's triangles (`traced`: `RadianceCache.traced`, the scene stage's traced run): the cache then holds no mover
 * (`../probeRayTracedWgsl.ts`) and a ray past the screen's reach that crosses a mover's cluster is traced through it (`moversWgsl.ts`). Marched
 * through the global distance field, which merges a mover in, the cache holds it where its rays last met it till its probes are traced
 * again, by no count this law states: `Infinity`.
 *
 * Not counted, even traced: what the cache's probes traced while the mover stood still hold of it — where it stood before it moved, kept
 * till each is traced again, and where it stops, taken in as each is —, at the cache's cycle, and its shade on still surfaces the cards
 * and the cache hold at theirs.
 */
export const imagesToFollow = ({ values }: Pick<ScreenProbeSettings, 'values'>, traced: boolean) =>
  traced ? (values.screenProbeScreenTraces ? 1 : 0) : Infinity
