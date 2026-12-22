/**
 * THE PENUMBRA TILE LIST of the shadow mask denoise (`denoiseTilesPass` in `denoisePass.ts`): which tiles of 8 x 8
 * pixels the filter (`denoiseWgsl.ts`) has to run over. The filter leaves a pixel as it is where its probe finds the
 * mask wholly 0 or wholly 1 (a lane of a packed texel: 0 or 15), and the passes' probes chain: a pixel is left alone
 * by every pass only when the mask is uniform within the sum of their probes' reaches (2 + 4 + .. + 2^n pixels for
 * n passes, 6 for the default 2). Three dispatches find the others:
 *   1. `pagedShadowDenoiseTiles`: a group a tile reads its pixels (every layer of a suns' array) and writes two words, the
 *      bit of each layer (or lane) that holds a value above 0 (`nz`) and the bit of each that holds a value below 1
 *      (`nl`) — but for the suns' penumbra, whose projection writes the two words as it writes the mask (for
 *      each sun, how far the longest penumbra of each band reaches, and whether it lights a pixel), so that nothing reads the mask back;
 *   2. `pagedShadowDenoiseMark`: a thread a tile ORs the words of the tiles within `dn.phase.w` tiles of it (the reach, rounded
 *      up to whole tiles) and marks the tile when some layer has both bits (a value above 0 and one below 1 in the
 *      reach: a penumbra, or a hard edge between 0 and 1): it sets the tile's flag and appends it to the list. The suns'
 *      penumbra's marks are `pagedShadowPenumbraMark`: a tile is listed where the penumbra of a tile of the window reaches it,
 *      with a light to spread, its flag is the bands that do and how far they reach, and the tiles whose cells it reads are listed too;
 *   3. `pagedShadowDenoiseArgs`: a thread writes the count in the list's first word, the indirect dispatch arguments of the
 *      filter (a row of `DENOISE_LIST_ROW` groups at most, the layers in z) and zeroes the counter for the next use.
 * The sky and the pixels past the rect are not read; the marks are a superset of the pixels the filter changes.
 */
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { ONE_PASS_MASK_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import { PENUMBRA_BANDS_WGSL, PENUMBRA_LIT_BIT, PN_REACH } from './penumbraBandsWgsl.ts'
import { DENOISE_PARAMS_WGSL, PACKED_WORDS, TILE_BINDING } from './denoiseWgsl.ts'
import {
  DENOISE_GROUP,
  type DenoiseKind,
  PENUMBRA_SUNS,
} from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'

/** The tiles on each side of its own a penumbra's reach takes in: the marks' window. */
export const PENUMBRA_WINDOW = ceilDiv(PN_REACH, DENOISE_GROUP)

/** The tiles a filter of `iterations` passes (n) has to reach: the sum of the probes of its passes, 2 + 4 + .. + 2^n pixels, in tiles of `DENOISE_GROUP`. */
export const denoiseTileReach = (iterations: number) =>
  iterations <= 0 ? 0 : ceilDiv(2 * (2 ** iterations - 1), DENOISE_GROUP)

/** The kernel that marks and counts, shared by the kinds: it reads the stats, not the mask. */
const DENOISE_MARK_WGSL = wgslBlock(
  'DENOISE_MARK_WGSL',
  [DENOISE_PARAMS_WGSL, PENUMBRA_BANDS_WGSL],
  /* wgsl */ `
@group(0) @binding(${TILE_BINDING.stats}) var<storage,read> dnStats:array<vec2u>;
@group(0) @binding(${TILE_BINDING.flags}) var<storage,read_write> dnFlags:array<u32>;
@group(0) @binding(${TILE_BINDING.list}) var<storage,read_write> dnList:array<u32>;
@group(0) @binding(${TILE_BINDING.args}) var<storage,read_write> dnArgs:array<u32>;
@group(0) @binding(${TILE_BINDING.counter}) var<storage,read_write> dnCounter:atomic<u32>;
@group(0) @binding(${TILE_BINDING.sources}) var<storage,read_write> dnSources:array<atomic<u32>>;
const DN_WINDOW:u32=${(2 * PENUMBRA_WINDOW + 1) ** 2}u;
/** Whether the tile t is to be filtered: some layer (lane) holds a value above 0 and a value below 1 within d tiles of it. */
fn dnWindowMarked(t:vec2i,d:i32)->bool{
 let last=vec2i(dnTilesX()-1,dnTilesY()-1);
 var nz=0u;var nl=0u;
 for(var j=-d;j<=d;j++){
  for(var i=-d;i<=d;i++){
   let q=clamp(t+vec2i(i,j),vec2i(0),last);
   let s=dnStats[u32(q.y*dnTilesX()+q.x)];
   nz=nz|s.x;nl=nl|s.y;
  }
 }
 return (nz&nl)!=0u;
}
@compute @workgroup_size(${DENOISE_GROUP},${DENOISE_GROUP},1)
fn pagedShadowDenoiseMark(@builtin(global_invocation_id) gid:vec3u){
 let t=vec2i(gid.xy);
 if(t.x>=dnTilesX()||t.y>=dnTilesY()){return;}
 let index=u32(t.y*dnTilesX()+t.x);
 let marked=dnWindowMarked(t,i32(dn.phase.w));
 dnFlags[index]=select(0u,1u,marked);
 if(marked){
  let slot=atomicAdd(&dnCounter,1u);
  dnList[1u+slot]=index;
 }
}
/** The pixels between the nearest two of a tile and of one \`apart\` tiles from it. */
fn dnGap(apart:vec2i)->f32{return length(vec2f(max((abs(apart)-vec2i(1))*DN_TILE+vec2i(1),vec2i(0))));}
/** The sixteen bits of the sun k in a tile's two words: of each band, how far its longest penumbra there reaches (\`pnReachStep\`), then
 *  one, whether a pixel keeps some of its light. */
fn dnSunBits(words:vec2u,k:u32)->u32{return (words[k>>1u]>>(16u*(k&1u)))&0xffffu;}
const DN_LIT:u32=${1 << PENUMBRA_LIT_BIT}u;
/** The flag of the tile t (\`pnFlagOf\`): of each sun, the bands whose penumbras reach it from within d tiles of it, with a light no farther
 *  to spread, and how far the longest of them reaches. */
fn dnPenumbraFlag(t:vec2i,d:i32)->u32{
 let last=vec2i(dnTilesX()-1,dnTilesY()-1);
 let low=max(t-vec2i(d),vec2i(0));
 let high=min(t+vec2i(d),last);
 // The words of the window, read once: the bands that reach the tile, then the light within the reach of each.
 var held:array<vec2u,DN_WINDOW>;
 var reach:array<vec4f,${PENUMBRA_SUNS}>;
 var any=0u;
 var at=0;
 for(var y=low.y;y<=high.y;y++){
  for(var x=low.x;x<=high.x;x++){
   let words=dnStats[u32(y*dnTilesX()+x)];
   held[at]=words;
   at++;
   if(((words.x|words.y)&(0x10001u*(DN_LIT-1u)))==0u){continue;}
   let gap=dnGap(vec2i(x,y)-t);
   for(var k=0u;k<${PENUMBRA_SUNS}u;k++){
    let bits=dnSunBits(words,k);
    for(var b=0u;b<PN_BANDS;b++){
     let step=(bits>>pnStepAt(b))&pnSteps(b);
     if(step==0u){continue;}
     let r=pnStepReach(step,b)+0.5;
     if(r>=gap){reach[k][b]=max(reach[k][b],r);any|=1u;}
    }
   }
  }
 }
 if(any==0u){return 0u;}
 var bands=vec4u(0u);
 at=0;
 for(var y=low.y;y<=high.y;y++){
  for(var x=low.x;x<=high.x;x++){
   let words=held[at];
   at++;
   let gap=dnGap(vec2i(x,y)-t);
   for(var k=0u;k<${PENUMBRA_SUNS}u;k++){
    if((dnSunBits(words,k)&DN_LIT)==0u){continue;}
    for(var b=0u;b<PN_BANDS;b++){if(reach[k][b]>=gap&&reach[k][b]>0.0){bands[k]|=1u<<b;}}
   }
  }
 }
 var flag=0u;
 for(var k=0u;k<${PENUMBRA_SUNS}u;k++){
  var longest=0.0;
  for(var b=0u;b<PN_BANDS;b++){if((bands[k]&(1u<<b))!=0u){longest=max(longest,reach[k][b]-0.5);}}
  flag|=pnFlagOf(bands[k],longest,k);
 }
 return flag;
}
/** The tiles whose cells the tile t of flag \`flag\` reads, listed once each for the reduction (\`penumbraCellsWgsl.ts\`; in \`dnSources\` the
 *  counter, the count the reduction reads, the list, the tiles' stamps): those within the reach of the longest penumbra that comes to t.
 *  A tile listed already holds this pass's stamp. */
fn dnListSources(t:vec2i,flag:u32){
 var r=0.0;
 for(var k=0u;k<${PENUMBRA_SUNS}u;k++){r=max(r,pnFlagReach(flag,k)+0.5);}
 let d=(i32(r)+DN_TILE-1)/DN_TILE;
 let low=max(t-vec2i(d),vec2i(0));
 let high=min(t+vec2i(d),vec2i(dnTilesX()-1,dnTilesY()-1));
 let stamps=arrayLength(&dnSources)/2u+1u;
 let stamp=u32(dn.extra.z);
 for(var y=low.y;y<=high.y;y++){
  for(var x=low.x;x<=high.x;x++){
   if(dnGap(vec2i(x,y)-t)>r){continue;}
   let index=u32(y*dnTilesX()+x);
   if(atomicExchange(&dnSources[stamps+index],stamp)==stamp){continue;}
   atomicStore(&dnSources[2u+atomicAdd(&dnSources[0],1u)],index);
  }
 }
}
/** The marks of the suns' penumbra: a tile is listed where a penumbra reaches it, and its flag says what to gather there. */
@compute @workgroup_size(${DENOISE_GROUP},${DENOISE_GROUP},1)
fn pagedShadowPenumbraMark(@builtin(global_invocation_id) gid:vec3u){
 let t=vec2i(gid.xy);
 if(t.x>=dnTilesX()||t.y>=dnTilesY()){return;}
 let index=u32(t.y*dnTilesX()+t.x);
 let flag=dnPenumbraFlag(t,i32(dn.phase.w));
 dnFlags[index]=flag;
 if(flag!=0u){
  let slot=atomicAdd(&dnCounter,1u);
  dnList[1u+slot]=index;
  dnListSources(t,flag);
 }
}
/** The arguments of the reduction, past the filter's: its tiles are dispatched in rows as the filter's are. */
@compute @workgroup_size(1)
fn pagedShadowPenumbraSources(){
 let count=atomicExchange(&dnSources[0],0u);
 atomicStore(&dnSources[1],count);
 dnArgs[4]=min(count,DN_LIST_ROW);
 dnArgs[5]=max(1u,(count+DN_LIST_ROW-1u)/DN_LIST_ROW);
 dnArgs[6]=1u;
}
@compute @workgroup_size(1)
fn pagedShadowDenoiseArgs(){
 let count=atomicLoad(&dnCounter);
 atomicStore(&dnCounter,0u);
 dnList[0]=count;
 dnArgs[0]=min(count,DN_LIST_ROW);
 dnArgs[1]=max(1u,(count+DN_LIST_ROW-1u)/DN_LIST_ROW);
 dnArgs[2]=u32(dn.extra.x);
}
`,
)

/** The bits one texel of the mask `kind` adds to its tile's stats (`dnBits`): a bit a layer of
 *  the suns' mask, one for the lighting's channel, a bit a lane of a packed mask. */
const texelBitsWgsl = (kind: Exclude<DenoiseKind, 'penumbra'>) =>
  kind === 'sun'
    ? /* wgsl */ `
@group(0) @binding(${TILE_BINDING.source}) var dnSrc:texture_2d_array<f32>;
/** The bits of the texel p: a bit a layer, set in the first word for a value above 0, in the second for one below 1. */
fn dnBits(p:vec2i)->vec2u{
 var nz=0u;var nl=0u;
 for(var l=0;l<dn.extra.x;l++){
  let v=textureLoad(dnSrc,p,l,0).r;
  let bit=1u<<(u32(l)&31u);
  if(v>0.0){nz=nz|bit;}
  if(v<1.0){nl=nl|bit;}
 }
 return vec2u(nz,nl);
}`
    : kind === 'light'
      ? /* wgsl */ `
@group(0) @binding(${TILE_BINDING.source}) var dnSrc:texture_2d<f32>;
/** The bits of the texel p: one, for the channel the lighting reads. */
fn dnBits(p:vec2i)->vec2u{
 let v=textureLoad(dnSrc,p,0).b;
 return vec2u(select(0u,1u,v>0.0),select(0u,1u,v<1.0));
}`
      : /* wgsl */ `
@group(0) @binding(${TILE_BINDING.source}) var dnSrc:texture_2d<u32>;
/** The bits of the texel p: a bit a lane, set in the first word for a share above 0, in the second for one below 15. */
fn dnBits(p:vec2i)->vec2u{
 let w=textureLoad(dnSrc,p,0);
 var nz=0u;var nl=0u;
 for(var k=0u;k<${PACKED_WORDS[kind as keyof typeof PACKED_WORDS]}u;k++){
  for(var l=0u;l<ONE_PASS_MASK_LANES;l++){
   let share=(w[k]>>(l*ONE_PASS_MASK_BITS))&ONE_PASS_MASK_MAX;
   let bit=1u<<(k*ONE_PASS_MASK_LANES+l);
   if(share!=0u){nz=nz|bit;}
   if(share!=ONE_PASS_MASK_MAX){nl=nl|bit;}
  }
 }
 return vec2u(nz,nl);
}`

/** The bits one texel adds to its tile's stats, and the kernel that reduces them, for the mask `kind`. */
const statsKernel = (kind: Exclude<DenoiseKind, 'penumbra'>) => {
  const head = /* wgsl */ `
@group(0) @binding(${TILE_BINDING.stats}) var<storage,read_write> dnStats:array<vec2u>;
var<workgroup> wgNz:atomic<u32>;
var<workgroup> wgNl:atomic<u32>;
`
  const bits = texelBitsWgsl(kind)
  return /* wgsl */ `${head}${bits}
@compute @workgroup_size(${DENOISE_GROUP},${DENOISE_GROUP},1)
fn pagedShadowDenoiseTiles(@builtin(workgroup_id) wid:vec3u,@builtin(local_invocation_id) lid:vec3u){
 let p=dn.rect.xy+vec2i(wid.xy)*DN_TILE+vec2i(lid.xy);
 if(dnInRect(p)){
  let b=dnBits(p);
  atomicOr(&wgNz,b.x);
  atomicOr(&wgNl,b.y);
 }
 workgroupBarrier();
 if(lid.x==0u&&lid.y==0u){
  dnStats[wid.y*u32(dnTilesX())+wid.x]=vec2u(atomicLoad(&wgNz),atomicLoad(&wgNl));
 }
}
`
}

/** The program that reduces the mask `kind` to the stats of its tiles (the suns' penumbra's are their projection's). */
export function pagedShadowDenoiseTilesWgsl(kind: Exclude<DenoiseKind, 'penumbra'>) {
  return wgslProgram(statsKernel(kind), [
    DENOISE_PARAMS_WGSL,
    ...(kind === 'sun' || kind === 'light' ? [] : [ONE_PASS_MASK_WGSL]),
  ])
}

/** The program that marks the tiles, lists them and writes the indirect arguments. */
export const pagedShadowDenoiseMarkWgsl = () => wgslProgram('', [DENOISE_MARK_WGSL])
