/**
 * THE SHADOW MASK DENOISE (`denoisePass.ts`), a deliberate addition beyond the reference (`shadowDenoise`,
 * `contracts/shadowMapOptions.ts`): an edge-aware a-trous filter over the masks the projection wrote, run
 * after it and before the lighting reads them. Each pass is a 5x5 kernel of the binomial taps 1 4 6 4 1,
 * their step doubling from one pass to the next (1, 2, 4, 8) and widening, up to twice, with the penumbra
 * the local variance of the mask shows (`dnReach`). A tap's weight is the product of
 *   - its distance to the plane of the pixel's surface, relative to the pixel's depth (`dnPlaneError`: the
 *     plane through the pixel with its normal, met by the tap's own ray), so a tap on another surface weighs
 *     nothing, and a tap on the same slanted one weighs as a tap on a flat one;
 *   - the normals' dot, to a power (`DN_NORMAL_POWER`);
 *   - the shadow value's difference, as a Gaussian (`DN_VALUE_SHARPNESS`), which keeps the hard edges.
 * A pixel whose probe (13 samples out to two steps: `dnProbed`) is wholly 0 or wholly 1 (fully shadowed, fully lit) is written as it is: the
 * lit and shadowed regions cost a read of thirteen texels and stay sharp, and a small block in a deep penumbra,
 * which sits within two texels of one of another value, is filtered. Only the lanes of a packed texel that vary are weighed, walked four at a time in registers. The sky (depth 0) is never
 * a tap, and the taps are held to the rect the pass filters (the pixels a per-light mask was written over).
 *
 * Three masks, one filter each: the suns' (`r32float`, a layer a sun), the per-light path's (`rgba8unorm`,
 * a layer a light: the square root of the share in every channel, the blue one read), and the one-pass
 * projection's packed lanes (4 bits a light, one to four words), each lane filtered alone and requantized
 * to 4 bits. The filter runs only over the tiles of 8 x 8 pixels a tile pass (`denoiseTilesWgsl.ts`) listed: those
 * with a penumbra within the reach of every pass (the others are wholly 0 or wholly 1 there, which the probe skips
 * anyway). A pass reads one texture and writes another (two scratches of its own, in turn: no texture is read and
 * written by one dispatch); the first reads the mask, the others the scratch, but for a neighbour in an unlisted
 * tile (never written), which they read from the mask (`dnOrig`, `dn.phase.z`); a last copy (`dn.phase.y`) of the
 * listed tiles writes the mask, so every other pixel is the mask as the projection wrote it.
 */
import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { ONE_PASS_MASK_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'

/** The side of a group of the filter's kernels, and of a tile of the penumbra tile list in pixels (the filter's groups are one tile each). */
export const DENOISE_GROUP = 8

/** The masks the filter runs on: the suns' array, a per-light layer, and the one-pass projection's packed
 *  mask by the format its words make; and the suns' array again for the penumbra their disk spreads where they trace no
 *  ray (`penumbra`, `penumbraWgsl.ts`), which no denoise is. */
export type DenoiseKind = 'sun' | 'light' | 'r32uint' | 'rg32uint' | 'rgba32uint' | 'penumbra'

/** The words of a packed mask's texel, by its kind. */
export const PACKED_WORDS = { r32uint: 1, rg32uint: 2, rgba32uint: 4 } as const

/** The format of the storage texture each kind is written in. */
export const DENOISE_FORMAT: Record<DenoiseKind, GPUTextureFormat> = {
  sun: 'r32float',
  light: 'rgba8unorm',
  r32uint: 'r32uint',
  rg32uint: 'rg32uint',
  rgba32uint: 'rgba32uint',
  penumbra: 'r32float',
}

/** Whether a kind's mask is the suns' array, a layer a sun. */
export const sunsArray = (kind: DenoiseKind) => kind === 'sun' || kind === 'penumbra'

/** The suns whose penumbra the uniform carries (`DenoiseParams.suns`): a sun past them keeps the filtered read's edge. */
export const PENUMBRA_SUNS = 4

/** The words of the filter's uniform (`DenoiseParams`): twelve vectors of four. */
export const DENOISE_PARAM_WORDS = 48

/** The tiles of a row of the dispatch the marked tiles are dispatched in (the indirect arguments split a long list into rows). */
const DENOISE_LIST_ROW = 1024

/** The bindings of the filter, in group 0: `orig` the mask as the projection wrote it (read where a neighbour lies in an unmarked tile), `flags` a word a tile (1 when marked), `list` the count of marked tiles and then the tiles. */
export const DENOISE_BINDING = {
  params: 0,
  depth: 1,
  normals: 2,
  source: 3,
  result: 4,
  orig: 5,
  flags: 6,
  list: 7,
} as const

/** The bindings of the tile pass (`denoiseTilesWgsl.ts`), in group 0 (the source is the filter's). */
export const TILE_BINDING = {
  params: 0,
  source: 3,
  stats: 5,
  flags: 6,
  list: 7,
  args: 8,
  counter: 9,
} as const

/**
 * What every kind of the filter shares: its uniform, the depth and the normals, and the geometry
 * weights. The uniform: `rect` the pixels filtered (first column and row, one past the last), `depthMap`
 * the view depth of a depth value (`clip.z = a z + b`, `clip.w = c z + e`, as (a, b, c, e)), `scale` the
 * projection's x and y scales and the target's two pixel sizes in clip units, `row0..2` the rotation of
 * world to view, `phase` the pass's step in pixels (the penumbra's reach), whether it only copies, whether it reads a
 * scratch and the tiles its marks reach, `extra` the layers of a suns' array (the dispatch's z) and the first layer of
 * their occluders' distances, and `suns` the penumbra's suns (`penumbraWgsl.ts`): the direction toward each, world, and the
 * tangent of its angular radius.
 */
export const DENOISE_PARAMS_WGSL = wgslBlock(
  'DENOISE_PARAMS_WGSL',
  [],
  /* wgsl */ `
struct DenoiseParams{
 rect:vec4i,
 depthMap:vec4f,
 scale:vec4f,
 row0:vec4f,
 row1:vec4f,
 row2:vec4f,
 phase:vec4f,
 extra:vec4i,
 suns:array<vec4f,${PENUMBRA_SUNS}>,
};
@group(0) @binding(${DENOISE_BINDING.params}) var<uniform> dn:DenoiseParams;
const DN_TILE:i32=${DENOISE_GROUP};
const DN_LIST_ROW:u32=${DENOISE_LIST_ROW}u;
fn dnClampTo(p:vec2i)->vec2i{return clamp(p,dn.rect.xy,dn.rect.zw-vec2i(1));}
fn dnInRect(p:vec2i)->bool{return all(p<dn.rect.zw);}
/** The tiles of a row of the rect's grid. */
fn dnTilesX()->i32{return (dn.rect.z-dn.rect.x+DN_TILE-1)/DN_TILE;}
/** The word of the tile holding the pixel p (inside the rect) in the tile buffers. */
fn dnTileIndex(p:vec2i)->u32{
 let t=(p-dn.rect.xy)/DN_TILE;
 return u32(t.y*dnTilesX()+t.x);
}
`,
)

/** The geometry the filters weigh their taps by: the view of a pixel's depth and normal, the plane through it, a tap's
 *  distance to that plane and their weights. */
export const DENOISE_GEOMETRY_WGSL = wgslBlock(
  'DENOISE_GEOMETRY_WGSL',
  [DENOISE_PARAMS_WGSL],
  /* wgsl */ `
@group(0) @binding(${DENOISE_BINDING.depth}) var dnDepth:texture_depth_2d;
@group(0) @binding(${DENOISE_BINDING.normals}) var dnNormals:texture_2d<f32>;
const DN_DEPTH_SHARPNESS:f32=150.0;
const DN_NORMAL_POWER:f32=16.0;
const DN_VALUE_SHARPNESS:f32=2.0;
const DN_PENUMBRA_GAIN:f32=4.0;
fn dnNdc(p:vec2i)->vec2f{return vec2f((f32(p.x)+0.5)*dn.scale.z-1.0,1.0-(f32(p.y)+0.5)*dn.scale.w);}
fn dnViewZ(d:f32)->f32{return (dn.depthMap.w*d-dn.depthMap.y)/(dn.depthMap.x-dn.depthMap.z*d);}
fn dnNormalView(p:vec2i)->vec3f{
 let n=textureLoad(dnNormals,p,0).xyz;
 return vec3f(dot(dn.row0.xyz,n),dot(dn.row1.xyz,n),dot(dn.row2.xyz,n));
}
/** The binomial tap of offset o: 1 4 6 4 1. */
fn dnTapWeight(o:i32)->f32{
 let a=abs(o);
 return select(select(1.0,4.0,a==1),6.0,a==0);
}
/** Whether the offset (i, j) of the pass's probe is one of its 13 samples: the axes out to two steps and the four corners at two steps. The probe tells the uniform regions from the penumbra (and its spread sizes the reach): a feature a few texels wide is met by it as the taps would meet it. */
fn dnProbed(i:i32,j:i32)->bool{return i==0||j==0||(abs(i)==2&&abs(j)==2);}
fn dnProbeAt(p:vec2i,i:i32,j:i32)->vec2i{return dnClampTo(p+vec2i(i,j)*i32(dn.phase.x));}
/** The offset of tap o at the pass's reach, in whole pixels: the inner taps stand one step away (the grain of a texel is always met), the outer ones at the reach, which the penumbra widens. */
fn dnTapOffset(o:i32,reach:f32)->i32{
 let outer=select(-1,1,o>0)*i32(round(2.0*reach));
 return select(o*i32(dn.phase.x),outer,abs(o)==2);
}
/** The reach of a pass at a pixel: its step, up to twice as wide where the 3x3 neighbourhood's values spread (the penumbra's size, from the variance). */
fn dnReach(sd:f32)->f32{return dn.phase.x*(1.0+clamp(sd*DN_PENUMBRA_GAIN,0.0,1.0));}
/** The offset of the plane through the pixel p (its depth z, normal n, view space) from the view origin along n. */
fn dnPlaneOffset(z:f32,n:vec3f,p:vec2i)->f32{
 let ndc=dnNdc(p);
 let w=dn.depthMap.z*z+dn.depthMap.w;
 return dot(n,vec3f(ndc.x*w/dn.scale.x,ndc.y*w/dn.scale.y,z));
}
/** The distance, relative to the pixel's depth z, of the surface at the tap q (its view depth zq) to the pixel's plane (offset d, normal n) along q's ray. */
fn dnPlaneError(d:f32,z:f32,n:vec3f,q:vec2i,zq:f32)->f32{
 let ndc=dnNdc(q);
 let k=n.x*ndc.x/dn.scale.x+n.y*ndc.y/dn.scale.y;
 let den=dn.depthMap.z*k+n.z;
 let safe=select(den,select(-1e-6,1e-6,den>=0.0),abs(den)<1e-6);
 let expected=(d-dn.depthMap.w*k)/safe;
 return abs(zq-expected)/max(abs(z),1e-6);
}
/** The geometry's weight of the tap q for the pixel (depth z, view normal n, plane offset d): 0 on the sky and on another surface, 1 on its own plane. */
fn dnGeometryWeight(d:f32,z:f32,n:vec3f,q:vec2i)->f32{
 let depth=textureLoad(dnDepth,q,0);
 if(depth<=0.0){return 0.0;}
 let error=dnPlaneError(d,z,n,q,dnViewZ(depth));
 let facing=pow(max(dot(n,dnNormalView(q)),0.0),DN_NORMAL_POWER);
 return exp(-error*DN_DEPTH_SHARPNESS)*facing;
}
/** The value's weight of a tap whose value differs by dv from the pixel's. */
fn dnValueWeight(dv:f32)->f32{return exp(-DN_VALUE_SHARPNESS*dv*dv);}
`,
)

/** What the filters share of the tile list: the flag of each tile (marked or not), the list of the marked ones, and the pixel a thread of the indirect dispatch filters (outside the rect where its group is past the list). */
export const DENOISE_LIST_WGSL = wgslBlock(
  'DENOISE_LIST_WGSL',
  [DENOISE_PARAMS_WGSL],
  /* wgsl */ `
@group(0) @binding(${DENOISE_BINDING.flags}) var<storage,read> dnFlags:array<u32>;
@group(0) @binding(${DENOISE_BINDING.list}) var<storage,read> dnList:array<u32>;
/** Whether the tile of the pixel p is in the list: the others are as the projection wrote them. */
fn dnTileMarked(p:vec2i)->bool{return dnFlags[dnTileIndex(p)]!=0u;}
fn dnListPixel(wid:vec3u,lid:vec3u)->vec2i{
 let i=wid.y*DN_LIST_ROW+wid.x;
 if(i>=dnList[0]){return dn.rect.zw;}
 let t=dnList[1u+i];
 let w=u32(dnTilesX());
 return dn.rect.xy+vec2i(i32(t%w),i32(t/w))*DN_TILE+vec2i(lid.xy);
}
`,
)

/** A scalar mask's bindings, and its texel read and written as a share: as it is, or with `rooted` the root the mask
 *  holds in every channel (the per-light layer's encoding, `../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts`), its channel `valueOf`
 *  squared on the read and the share's root written — a mean of roots, squared, would darken every penumbra. */
const scalarTexels = (
  array: boolean,
  format: GPUTextureFormat,
  valueOf: string,
  rooted: boolean,
) => {
  const stored = rooted ? `vec4f(sqrt(max(v.${valueOf},0.0)))` : 'v'
  return /* wgsl */ `
@group(0) @binding(${DENOISE_BINDING.source}) var dnSrc:${array ? 'texture_2d_array<f32>' : 'texture_2d<f32>'};
@group(0) @binding(${DENOISE_BINDING.orig}) var dnOrig:${array ? 'texture_2d_array<f32>' : 'texture_2d<f32>'};
@group(0) @binding(${DENOISE_BINDING.result}) var dnDst:${array ? 'texture_storage_2d_array' : 'texture_storage_2d'}<${format},write>;
/** The texel p: of the pass's source, or, past the first pass, where p lies in a tile not in the list (never written), of the mask itself. */
fn ${rooted ? 'dnTexel' : 'dnLoad'}(p:vec2i,layer:i32)->vec4f{
 if(dn.phase.z>0.5){
  if(!dnTileMarked(p)){return ${array ? 'textureLoad(dnOrig,p,layer,0)' : 'textureLoad(dnOrig,p,0)'};}
 }
 return ${array ? 'textureLoad(dnSrc,p,layer,0)' : 'textureLoad(dnSrc,p,0)'};
}${rooted ? `\n/** The share at texel p: its root squared. */\nfn dnLoad(p:vec2i,layer:i32)->vec4f{let s=dnTexel(p,layer).${valueOf};return vec4f(s*s);}` : ''}
fn dnStore(p:vec2i,layer:i32,v:vec4f){${array ? `textureStore(dnDst,p,layer,${stored});` : `textureStore(dnDst,p,${stored});`}}`
}

/** The suns' array's bindings and its texels, read and written as they are (`scalarTexels`): the suns' filter's and their
 *  penumbra's (`penumbraWgsl.ts`), which lists them; the texels of a tile no pass wrote read from the list's flags. */
export const SUN_TEXELS_WGSL = /* @__PURE__ */ wgslBlock(
  'SUN_TEXELS_WGSL',
  [DENOISE_LIST_WGSL],
  scalarTexels(true, DENOISE_FORMAT.sun, 'r', false),
)

/** A scalar mask's kernel: the suns' array or a per-light layer (`rooted`, `scalarTexels`). The value is `valueOf`, the
 *  channel the lighting reads. */
const scalarKernel = (
  array: boolean,
  format: GPUTextureFormat,
  valueOf: string,
  rooted = false,
) => /* wgsl */ `${scalarTexels(array, format, valueOf, rooted)}
fn dnValue(v:vec4f)->f32{return v.${valueOf};}
/** The pixel p of the layer, filtered: itself where its probe (dnProbed) finds 0 everywhere or 1 everywhere. */
fn dnSmooth(p:vec2i,layer:i32)->vec4f{
 let c=dnLoad(p,layer);
 if(dn.phase.y>0.5){return c;}
 let cv=dnValue(c);
 var lo=cv;var hi=cv;var sum=0.0;var sum2=0.0;
 for(var j=-2;j<=2;j++){
  for(var i=-2;i<=2;i++){
   if(dnProbed(i,j)){
    let v=dnValue(dnLoad(dnProbeAt(p,i,j),layer));
    lo=min(lo,v);hi=max(hi,v);sum+=v;sum2+=v*v;
   }
  }
 }
 if(hi<=0.0||lo>=1.0){return c;}
 let depth=textureLoad(dnDepth,p,0);
 if(depth<=0.0){return c;}
 let z=dnViewZ(depth);
 let n=dnNormalView(p);
 let d=dnPlaneOffset(z,n,p);
 let mean=sum/13.0;
 let reach=dnReach(sqrt(max(sum2/13.0-mean*mean,0.0)));
 var acc=vec4f(0.0);var total=0.0;
 for(var j=-2;j<=2;j++){
  for(var i=-2;i<=2;i++){
   var w=dnTapWeight(i)*dnTapWeight(j);
   var v=c;
   if(i!=0||j!=0){
    let q=dnClampTo(p+vec2i(dnTapOffset(i,reach),dnTapOffset(j,reach)));
    v=dnLoad(q,layer);
    w=w*dnGeometryWeight(d,z,n,q)*dnValueWeight(dnValue(v)-cv);
   }
   acc+=v*w;total+=w;
  }
 }
 return acc/total;
}
@compute @workgroup_size(${DENOISE_GROUP},${DENOISE_GROUP},1)
fn pagedShadowDenoise(@builtin(workgroup_id) wid:vec3u,@builtin(local_invocation_id) lid:vec3u){
 let p=dnListPixel(wid,lid);
 if(!dnInRect(p)){return;}
 let layer=i32(wid.z);
 dnStore(p,layer,dnSmooth(p,layer));
}
`

/** The packed mask's kernel, over `words` words a texel. Each lane (a light's 4 bits) is smoothed alone, the geometry weights shared; a lane uniformly 0 or 15 over the probe stays as it is. The lanes that vary are gathered in a bitmask and walked four at a time, a chunk's sums and weights held in `vec4f` registers (not in arrays sized by every lane of the texel, which spill), so the cost follows the lanes that vary, not the format's width. Known trade-off: a pixel with more than four varying lanes takes one more pass of the probe and the 25 taps (texture loads and geometry weights again) per further chunk of four; the common case (4 lights or fewer varying at a pixel) pays once. Keeping every chunk's accumulators alive at once would bring back the register pressure the chunking removed. */
const packedKernel = (format: GPUTextureFormat, words: number) => /* wgsl */ `
/** dnValueWeight on four differences at once (a chunk of lanes). */
fn dnValueWeight4(dv:vec4f)->vec4f{return exp(-DN_VALUE_SHARPNESS*dv*dv);}
const DN_WORDS:u32=${words}u;
const DN_NONE:u32=32u;
@group(0) @binding(${DENOISE_BINDING.source}) var dnSrc:texture_2d<u32>;
@group(0) @binding(${DENOISE_BINDING.orig}) var dnOrig:texture_2d<u32>;
@group(0) @binding(${DENOISE_BINDING.result}) var dnDst:texture_storage_2d<${format},write>;
/** The texel p: of the pass's source, or, past the first pass, where p lies in a tile not in the list (never written), of the mask itself. */
fn dnWords(p:vec2i)->vec4u{
 if(dn.phase.z>0.5){
  if(!dnTileMarked(p)){return textureLoad(dnOrig,p,0);}
 }
 return textureLoad(dnSrc,p,0);
}
fn dnShare(word:u32,lane:u32)->f32{return f32((word>>(lane*ONE_PASS_MASK_BITS))&ONE_PASS_MASK_MAX)/f32(ONE_PASS_MASK_MAX);}
fn dnQuantize(v:f32)->u32{return u32(round(clamp(v,0.0,1.0)*f32(ONE_PASS_MASK_MAX)));}
/** Whether a lane of the word is neither 0 in all nine texels (orWord) nor 15 in all (andWord). */
fn dnLaneVaries(andWord:u32,orWord:u32,lane:u32)->bool{
 let o=(orWord>>(lane*ONE_PASS_MASK_BITS))&ONE_PASS_MASK_MAX;
 let a=(andWord>>(lane*ONE_PASS_MASK_BITS))&ONE_PASS_MASK_MAX;
 return o!=0u&&a!=ONE_PASS_MASK_MAX;
}
/** The word k of a texel's words, by selects (no dynamic indexing of the vector): 0 past the fourth, which an empty slot of a chunk reads. */
fn dnWordAt(w:vec4u,k:u32)->u32{return select(select(select(select(0u,w.w,k==3u),w.z,k==2u),w.y,k==1u),w.x,k==0u);}
/** The share of the lane m (k*ONE_PASS_MASK_LANES+l across the words k) of a texel's words. */
fn dnLaneShare(w:vec4u,m:u32)->f32{return dnShare(dnWordAt(w,m/ONE_PASS_MASK_LANES),m%ONE_PASS_MASK_LANES);}
/** The shares of a chunk's four lanes (an empty slot, DN_NONE, reads 0). */
fn dnChunkShares(w:vec4u,lanes:vec4u)->vec4f{return vec4f(dnLaneShare(w,lanes.x),dnLaneShare(w,lanes.y),dnLaneShare(w,lanes.z),dnLaneShare(w,lanes.w));}
/** The lowest set bit of the mask as a lane, DN_NONE when the mask is empty. */
fn dnLowLane(rest:u32)->u32{return select(DN_NONE,firstTrailingBit(rest),rest!=0u);}
struct DnChunk{lanes:vec4u,rest:u32};
/** The lowest (up to) four lanes of the mask, the missing ones DN_NONE, and the mask without them. */
fn dnChunk(rest:u32)->DnChunk{
 let r1=rest&(rest-1u);
 let r2=r1&(r1-1u);
 let r3=r2&(r2-1u);
 return DnChunk(vec4u(dnLowLane(rest),dnLowLane(r1),dnLowLane(r2),dnLowLane(r3)),r3&(r3-1u));
}
/** The words r with the lane m set to the 4 bits q (r untouched for an empty slot). */
fn dnPutLane(r:vec4u,m:u32,q:u32)->vec4u{
 let k=m/ONE_PASS_MASK_LANES;
 let shift=(m%ONE_PASS_MASK_LANES)*ONE_PASS_MASK_BITS;
 let hit=vec4<bool>(k==0u,k==1u,k==2u,k==3u);
 return select(r,(r&~vec4u(ONE_PASS_MASK_MAX<<shift))|vec4u(q<<shift),hit);
}
fn dnSmoothPacked(p:vec2i)->vec4u{
 let c=dnWords(p);
 if(dn.phase.y>0.5){return c;}
 var allOf=c;var anyOf=c;
 for(var j=-2;j<=2;j++){
  for(var i=-2;i<=2;i++){
   if(dnProbed(i,j)){
    let w=dnWords(dnProbeAt(p,i,j));
    allOf=allOf&w;anyOf=anyOf|w;
   }
  }
 }
 var vary=0u;
 for(var k=0u;k<DN_WORDS;k++){
  for(var l=0u;l<ONE_PASS_MASK_LANES;l++){
   if(dnLaneVaries(allOf[k],anyOf[k],l)){vary=vary|(1u<<(k*ONE_PASS_MASK_LANES+l));}
  }
 }
 if(vary==0u){return c;}
 let depth=textureLoad(dnDepth,p,0);
 if(depth<=0.0){return c;}
 let z=dnViewZ(depth);
 let n=dnNormalView(p);
 let d=dnPlaneOffset(z,n,p);
 var spread=0.0;
 var rest=vary;
 while(rest!=0u){
  let chunk=dnChunk(rest);
  let lanes=chunk.lanes;
  rest=chunk.rest;
  var sum=vec4f(0.0);var sum2=vec4f(0.0);
  for(var j=-2;j<=2;j++){
   for(var i=-2;i<=2;i++){
    if(dnProbed(i,j)){
     let v=dnChunkShares(dnWords(dnProbeAt(p,i,j)),lanes);
     sum+=v;sum2+=v*v;
    }
   }
  }
  let mean=sum/13.0;
  let sd=sqrt(max(sum2/13.0-mean*mean,vec4f(0.0)));
  spread=max(spread,max(max(sd.x,sd.y),max(sd.z,sd.w)));
 }
 let reach=dnReach(spread);
 var r=c;
 rest=vary;
 while(rest!=0u){
  let chunk=dnChunk(rest);
  let lanes=chunk.lanes;
  rest=chunk.rest;
  let centre=dnChunkShares(c,lanes);
  var acc=vec4f(0.0);var total=vec4f(0.0);
  for(var j=-2;j<=2;j++){
   for(var i=-2;i<=2;i++){
    let tap=dnTapWeight(i)*dnTapWeight(j);
    var geometry=1.0;
    var v=centre;
    var valueWeight=vec4f(1.0);
    if(i!=0||j!=0){
     let q=dnClampTo(p+vec2i(dnTapOffset(i,reach),dnTapOffset(j,reach)));
     geometry=dnGeometryWeight(d,z,n,q);
     v=dnChunkShares(dnWords(q),lanes);
     let dv=v-centre;
     valueWeight=dnValueWeight4(dv);
    }
    let weight=tap*geometry*valueWeight;
    acc+=v*weight;total+=weight;
   }
  }
  let share=acc/total;
  r=dnPutLane(r,lanes.x,dnQuantize(share.x));
  r=dnPutLane(r,lanes.y,dnQuantize(share.y));
  r=dnPutLane(r,lanes.z,dnQuantize(share.z));
  r=dnPutLane(r,lanes.w,dnQuantize(share.w));
 }
 return r;
}
@compute @workgroup_size(${DENOISE_GROUP},${DENOISE_GROUP},1)
fn pagedShadowDenoise(@builtin(workgroup_id) wid:vec3u,@builtin(local_invocation_id) lid:vec3u){
 let p=dnListPixel(wid,lid);
 if(!dnInRect(p)){return;}
 textureStore(dnDst,p,dnSmoothPacked(p));
}
`

/** The filter's program for the mask `kind` (the suns' penumbra's is `pagedShadowPenumbraWgsl`). */
export function pagedShadowDenoiseWgsl(kind: Exclude<DenoiseKind, 'penumbra'>) {
  const own =
    kind === 'sun'
      ? scalarKernel(true, DENOISE_FORMAT.sun, 'r')
      : kind === 'light'
        ? scalarKernel(false, DENOISE_FORMAT.light, 'b', true)
        : packedKernel(DENOISE_FORMAT[kind], PACKED_WORDS[kind])
  return wgslProgram(own, [
    DENOISE_GEOMETRY_WGSL,
    DENOISE_LIST_WGSL,
    ...(kind === 'sun' || kind === 'light' ? [] : [ONE_PASS_MASK_WGSL]),
  ])
}
