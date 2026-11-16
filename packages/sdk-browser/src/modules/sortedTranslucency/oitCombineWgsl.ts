// THE COMBINATION'S TEXT, the sorted translucency's own pass (`oitResources.ts`, `oitCombinePipelines`): the insertion of a pixel's fragments
// as the reference's multi-layer blending inserts them, the walk that puts them in key order, and the full-screen programs that compose them
// onto the translucency target. The blend programs' stage that collects them, and the packing and addresses both read, are the blend's
// (`../../blend/oit/oitWgsl.ts`).
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { FULLSCREEN_VERTEX } from '../../gpu/shader/fullscreenTriangle.ts'
import { OIT_ADDRESS_WGSL, OIT_PACK_WGSL } from '../../blend/oit/oitWgsl.ts'
import {
  OIT_GLOBAL_DEMAND,
  OIT_GLOBAL_NODES,
  OIT_HEADER_COUNT,
  OIT_HEADER_HEAD,
  OIT_HEADER_SPILL_LIGHT,
  OIT_HEADER_SPILL_SAT,
  OIT_HEADER_SPILL_TRANS,
  OIT_HEADER_WORDS,
  OIT_LIST_BOUND,
  OIT_MAX_SAMPLES,
  OIT_NODE_COLOUR,
  OIT_NODE_DEPTH,
  OIT_NODE_KEY,
  OIT_NODE_NEXT,
  OIT_NODE_TRANS,
  OIT_NODE_TRI,
  OIT_RUN,
  OIT_RUNS,
} from '../../blend/oit/oitLayout.ts'

/**
 * @internal The multi-layer insertion of one fragment into the array of the nearest `samples` (`oitKept`, `oitCount` of them), as the reference's
 * raster-ordered insertion does it: a fragment behind the last stored one whose merged transmittance is under the threshold in every channel is
 * dropped; else it is inserted by depth, and the one the array pushes out (the farthest, the fragment itself when it is behind them all) is
 * merged into the last by `oitMerge` when the array is full, stored at the end when it is not.
 */
export const OIT_INSERT_WGSL = wgslBlock(
  'OIT_INSERT_WGSL',
  [OIT_PACK_WGSL],
  `var<private> oitKept:array<OitFrag,${OIT_MAX_SAMPLES}>;
var<private> oitCount:u32=0u;
fn oitInsert(fragment:OitFrag,samples:u32,threshold:f32){
 var cur=fragment;
 if(oitCount>0u&&oitHidden(oitKept[oitCount-1u],cur.depth,threshold)){return;}
 for(var j=0u;j<oitCount;j++){
  if(cur.depth<oitKept[j].depth){let held=oitKept[j];oitKept[j]=cur;cur=held;}
 }
 if(oitCount>=samples){oitKept[samples-1u]=oitMerge(oitKept[samples-1u],cur);}
 else{oitKept[oitCount]=cur;oitCount++;}
}`,
)

/**
 * @internal THE PIXEL'S FRAGMENTS IN KEY ORDER, read from the buffers `oit` and `oitB` (words) and the parameters `oitParams` the program declares: a fragment is
 * ordered by the triple (the primitive's place in the paint order, its triangle's rank, its place in the pixel's storage), which no two fragments
 * share, so that the order is total and the result the same whatever the order the fragments reached the buffer in. A pixel keeps at most
 * `OIT_LIST_BOUND` fragments in its list (`OIT_RUN` times `OIT_RUNS`), so the walk is bounded whatever the count that reached the pixel: the
 * fragments are taken in runs of `OIT_RUN`: one walk of the pixel's list keeps, in a heap, the `OIT_RUN` smallest past the last run's, which are sorted in place
 * and inserted in order (`OIT_INSERT_WGSL`); a pixel of at most `OIT_RUN` fragments is walked once, and the cost is the walks (the list times the runs, at most
 * `OIT_RUNS`) plus a logarithm of the run for each fragment kept in a heap. Everything the walk reads is sorted. The spill (the fragments past the
 * bound or the pool's end, summed) is merged behind the last kept sample, as the reference merges every fragment past its samples into its last one: its
 * light seen through the last sample's transmittance, the transmittances multiplied.
 */
export const OIT_WALK_WGSL = wgslBlock(
  'OIT_WALK_WGSL',
  [OIT_INSERT_WGSL, OIT_ADDRESS_WGSL],
  `fn oitWord(frag:u32,word:u32)->u32{
 let i=(frag&0x7fffffffu)+word;
 if((frag&OIT_POOL_BIT)!=0u){return oitB[i];}
 return oit[i];
}
// The reference of a pixel's fragment by its rank: a slot below the samples, past them the pool's node of the rank minus the samples (from 0).
fn oitRefAt(header:u32,slotOrNode:u32)->u32{
 if(slotOrNode<oitParams.samples){return oitSlotRef(oitPixOf(header),slotOrNode);}
 return oitNodeRef(slotOrNode-oitParams.samples+1u);
}
fn oitLoad(frag:u32)->OitFrag{
 var f:OitFrag;
 f.depth=bitcast<f32>(oitWord(frag,${OIT_NODE_DEPTH}u));
 f.colour=unpackLight(oitWord(frag,${OIT_NODE_COLOUR}u));
 f.trans=saturate(unpackLight(oitWord(frag,${OIT_NODE_TRANS}u)));
 return f;
}
// A fragment's rank: its primitive's place in the paint order, its triangle's rank, its place in the storage.
fn oitRankAt(frag:u32,slotOrNode:u32)->vec3u{return vec3u(oitWord(frag,${OIT_NODE_KEY}u),oitWord(frag,${OIT_NODE_TRI}u),slotOrNode);}
fn oitBefore(a:vec3u,b:vec3u)->bool{
 if(a.x!=b.x){return a.x<b.x;}
 if(a.y!=b.y){return a.y<b.y;}
 return a.z<b.z;
}
// The heap of a run, its largest rank at the top.
var<private> oitRun:array<vec3u,${OIT_RUN}>;
fn oitSiftDown(root:u32,n:u32){
 var i=root;
 loop{
  let l=2u*i+1u;
  var big=i;
  if(l<n&&oitBefore(oitRun[big],oitRun[l])){big=l;}
  if(l+1u<n&&oitBefore(oitRun[big],oitRun[l+1u])){big=l+1u;}
  if(big==i){break;}
  let held=oitRun[i];oitRun[i]=oitRun[big];oitRun[big]=held;
  i=big;
 }
}
// Keeps the rank among the run's m smallest (the run grows to its size, then replaces its largest).
fn oitKeep(p:vec3u,m:u32)->u32{
 if(m==${OIT_RUN}u){
  if(oitBefore(p,oitRun[0])){oitRun[0]=p;oitSiftDown(0u,m);}
  return m;
 }
 var c=m;
 oitRun[c]=p;
 while(c>0u){
  let parent=(c-1u)/2u;
  if(!oitBefore(oitRun[parent],oitRun[c])){break;}
  let held=oitRun[c];oitRun[c]=oitRun[parent];oitRun[parent]=held;
  c=parent;
 }
 return m+1u;
}
// The heap of m ranks put in ascending order, in place.
fn oitSortRun(m:u32){
 for(var e=m;e>1u;e--){
  let held=oitRun[0];oitRun[0]=oitRun[e-1u];oitRun[e-1u]=held;
  oitSiftDown(0u,e-1u);
 }
}
// Inserts the fragments of a pixel's list in key order, then merges its spill behind the last kept.
fn oitWalk(header:u32,arrived:u32,samples:u32){
 var last=vec3u(0u);
 var started=false;
 let listed=min(arrived,${OIT_LIST_BOUND}u);
 let inSlots=min(listed,oitParams.samples);
 for(var round=0u;round<${OIT_RUNS}u;round++){
  var m=0u;
  var node=oit[header+${OIT_HEADER_HEAD}u];
  for(var v=0u;v<listed;v++){
   var slotOrNode=v;
   if(v>=inSlots){
    if(node==0u){break;}
    slotOrNode=oitParams.samples+node-1u;
    node=oitWord(oitNodeRef(node),${OIT_NODE_NEXT}u);
   }
   let p=oitRankAt(oitRefAt(header,slotOrNode),slotOrNode);
   if(started&&!oitBefore(last,p)){continue;}
   m=oitKeep(p,m);
  }
  if(m==0u){break;}
  oitSortRun(m);
  for(var k=0u;k<m;k++){oitInsert(oitLoad(oitRefAt(header,oitRun[k].z)),samples,oitParams.threshold);}
  last=oitRun[m-1u];
  started=true;
  if(m<${OIT_RUN}u){break;}
 }
 // The spill: the light of the fragments past the list seen through the last kept sample, that sample's transmittance times theirs.
 let flags=oit[header+${OIT_HEADER_SPILL_SAT}u];
 let light=vec3u(oit[header+${OIT_HEADER_SPILL_LIGHT}u],oit[header+${OIT_HEADER_SPILL_LIGHT + 1}u],oit[header+${OIT_HEADER_SPILL_LIGHT + 2}u]);
 let trans=vec3u(oit[header+${OIT_HEADER_SPILL_TRANS}u],oit[header+${OIT_HEADER_SPILL_TRANS + 1}u],oit[header+${OIT_HEADER_SPILL_TRANS + 2}u]);
 if(oitCount>0u&&(any(light!=vec3u(0u))||any(trans!=vec3u(0u)))){
  var behind:OitFrag;
  behind.colour=oitSpillLightOf(light,flags);
  behind.trans=oitSpillTransOf(trans,flags);
  behind.depth=oitKept[oitCount-1u].depth;
  oitKept[oitCount-1u]=oitMerge(oitKept[oitCount-1u],behind);
 }
}
`,
)

/**
 * THE COMBINATION, one full-screen pass over the translucency target after the layers are collected (`oitPass.ts`): each pixel's fragments
 * put in the paint order of their primitives and inserted one after the other as the reference's multi-layer blending inserts them
 * (`OIT_WALK_WGSL`), whatever the method asked (which only names the debug text). The kept fragments are then composed front to back, the light of each weighed by what the nearer ones let
 * through. The target then holds the light plus what it held multiplied, per channel, by the transmittance, as the reference's combine writes it, its
 * alpha replaced by the mean of the channels of the transmittance. A pixel with no fragment is left as it is. The pixel's header is reset by the
 * pass that finishes the pixel, for the next image; the pixel the debug asks for gets its figures written there.
 * On a device with dual-source blending one draw does it all (`oitCombine`: the light the first source, the transmittance the second, the
 * destination multiplied by it); else two draws share one walk: `oitScale` walks, multiplies the target by the transmittance and leaves the pixel's
 * light and alpha in its first slot (which the walk is done with), and `oitLight`, after it, reads them, adds the light and resets the header — the same result.
 */
const COMBINE_TEXT = `@group(0) @binding(0) var<storage,read_write> oit:array<u32>;
@group(0) @binding(1) var<uniform> oitParams:OitParams;
@group(0) @binding(3) var<storage,read_write> oitB:array<u32>;
var<private> oitSum=vec3f(0.0);
var<private> oitThrough=vec3f(1.0);
var<private> oitPixelIndex=0u;
fn oitPut(frag:u32,word:u32,value:u32){
 let i=(frag&0x7fffffffu)+word;
 if((frag&OIT_POOL_BIT)!=0u){oitB[i]=value;}
 else{oit[i]=value;}
}
// The words the pass read are reset for the next image; the slots and the nodes are valid by the count and the links.
fn oitReset(header:u32){
 for(var i=0u;i<${OIT_HEADER_WORDS}u;i++){oit[header+i]=0u;}
}
// Composes the pixel's kept fragments into oitSum and oitThrough; whether it has any. The pass that ends with the pixel (reset) resets its header; the figures asked are written by the pass that walks.
// The first pixel keeps the largest of the image's passes' counts of nodes asked of the pool: the demand the pool is sized by.
fn oitResolve(position:vec4f,reset:bool)->bool{
 let pix=u32(position.y)*oitParams.pitch+u32(position.x);
 if(pix==0u){oit[${OIT_GLOBAL_DEMAND}]=max(oit[${OIT_GLOBAL_DEMAND}],oit[${OIT_GLOBAL_NODES}]);}
 if(pix>=oitParams.pixels){return false;}
 let samples=min(oitParams.samples,${OIT_MAX_SAMPLES}u);
 let header=oitHeaderAt(pix);
 oitPixelIndex=pix;
 let arrived=oit[header+${OIT_HEADER_COUNT}u];
 if(arrived>0u){
  oitWalk(header,arrived,samples);
  if(reset){oitReset(header);}
 }
 if(pix==oitParams.cursor){
  let at=oitDebugAt();
  oitB[at]=oitCount;
  oitB[at+1u]=arrived;
  for(var i=0u;i<oitCount;i++){
   oitB[at+2u+i*3u]=bitcast<u32>(oitKept[i].depth);
   oitB[at+3u+i*3u]=oitPack(oitKept[i].colour);
   oitB[at+4u+i*3u]=oitPack(oitKept[i].trans);
  }
 }
 for(var i=0u;i<oitCount;i++){
  oitSum+=oitKept[i].colour*oitThrough;
  oitThrough=saturate(oitThrough*oitKept[i].trans);
 }
 return oitCount>0u;
}
fn oitAlpha()->f32{return saturate(dot(oitThrough,vec3f(1.0/3.0)));}
@fragment fn oitScale(@builtin(position) position:vec4f)->@location(0) vec4f{
 if(!oitResolve(position,false)){discard;}
 let at=oitSlotRef(oitPixelIndex,0u);
 oitPut(at,0u,bitcast<u32>(oitSum.r));
 oitPut(at,1u,bitcast<u32>(oitSum.g));
 oitPut(at,2u,bitcast<u32>(oitSum.b));
 oitPut(at,3u,bitcast<u32>(oitAlpha()));
 return vec4f(oitThrough,1.0);
}
@fragment fn oitLight(@builtin(position) position:vec4f)->@location(0) vec4f{
 let pix=u32(position.y)*oitParams.pitch+u32(position.x);
 if(pix>=oitParams.pixels){discard;}
 let header=oitHeaderAt(pix);
 if(oit[header+${OIT_HEADER_COUNT}u]==0u){discard;}
 let at=oitSlotRef(pix,0u);
 let shown=vec4f(bitcast<f32>(oitWord(at,0u)),bitcast<f32>(oitWord(at,1u)),bitcast<f32>(oitWord(at,2u)),bitcast<f32>(oitWord(at,3u)));
 oitReset(header);
 return shown;
}`

const COMBINE_USES = [OIT_WALK_WGSL, FULLSCREEN_VERTEX]

/** The combination on a device without dual-source blending: `oitScale` then `oitLight`. */
export const OIT_COMBINE_WGSL = wgslProgram(COMBINE_TEXT, COMBINE_USES)

/** The combination in one draw on a device granted `dual-source-blending`: a module of its own, as the directive is refused where the feature is not granted. */
export const OIT_COMBINE_DUAL_WGSL = wgslProgram(
  `enable dual_source_blending;${COMBINE_TEXT}
struct OitDual{@location(0) @blend_src(0) light:vec4f,@location(0) @blend_src(1) factor:vec4f,}
@fragment fn oitCombine(@builtin(position) position:vec4f)->OitDual{
 if(!oitResolve(position,true)){discard;}
 return OitDual(vec4f(oitSum,oitAlpha()),vec4f(oitThrough,0.0));
}`,
  COMBINE_USES,
)
