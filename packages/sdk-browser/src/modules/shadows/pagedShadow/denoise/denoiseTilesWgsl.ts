/**
 * THE PENUMBRA TILE LIST of the shadow mask denoise (`denoiseTilesPass` in `denoisePass.ts`): which tiles of 8 x 8
 * pixels the filter (`denoiseWgsl.ts`) has to run over. The filter leaves a pixel as it is where its probe finds the
 * mask wholly 0 or wholly 1 (a lane of a packed texel: 0 or 15), and the passes' probes chain: a pixel is left alone
 * by every pass only when the mask is uniform within the sum of their probes' reaches (2 + 4 + .. + 2^n pixels for
 * n passes, 6 for the default 2). Three dispatches find the others:
 *   1. `pagedShadowDenoiseTiles`: a group a tile reads its pixels (every layer of a suns' array) and writes two words, the
 *      bit of each layer (or lane) that holds a value above 0 (`nz`) and the bit of each that holds a value below 1
 *      (`nl`) — but for the suns' penumbra, whose projection writes the two words as it writes the mask (there
 *      the size of each sun's widest penumbra beside the bits of its light, and, a byte a sun, how far it reaches), so that nothing reads the mask back;
 *   2. `pagedShadowDenoiseMark`: a thread a tile ORs the words of the tiles within `dn.phase.w` tiles of it (the reach, rounded
 *      up to whole tiles) and marks the tile when some layer has both bits (a value above 0 and one below 1 in the
 *      reach: a penumbra, or a hard edge between 0 and 1): it sets the tile's flag and appends it to the list. The suns'
 *      penumbra's marks are `pagedShadowPenumbraMark`: a tile is listed where the penumbra of a tile of the window reaches it,
 *      with a light to hide, and its flag is the size of that penumbra, a byte a sun, which the suns' disks are read by
 *      (`../projection/projectionEntryWgsl.ts`, `SUN_DISK_WGSL`);
 *   3. `pagedShadowDenoiseArgs`: a thread writes the count in the list's first word, the indirect dispatch arguments of the
 *      filter (a row of `DENOISE_LIST_ROW` groups at most, the layers in z) and zeroes the counter for the next use.
 * The sky and the pixels past the rect are not read; the marks are a superset of the pixels the filter changes.
 */
import { ceilDiv } from '../../../../../../math/src/scalar/integers.ts'
import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { ONE_PASS_MASK_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/maskFormat.ts'
import {
  DENOISE_PARAMS_WGSL,
  PACKED_WORDS,
  PENUMBRA_REACH,
  PENUMBRA_REACH_STEPS,
  PENUMBRA_SIZE_BITS,
  PENUMBRA_SIZE_OCTAVES,
  PENUMBRA_SIZE_STEPS,
  PENUMBRA_SUNS,
  TILE_BINDING,
} from './denoiseWgsl.ts'
import {
  DENOISE_GROUP,
  type DenoiseKind,
} from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'

/** The tiles a filter of `iterations` passes (n) has to reach: the sum of the probes of its passes, 2 + 4 + .. + 2^n pixels, in tiles of `DENOISE_GROUP`. */
export const denoiseTileReach = (iterations: number) =>
  iterations <= 0 ? 0 : ceilDiv(2 * (2 ** iterations - 1), DENOISE_GROUP)

/** The tiles a side of the window a group of the penumbra's marks reads: its own and those a penumbra reaches them from. */
const WINDOW = DENOISE_GROUP + 2 * (PENUMBRA_REACH / DENOISE_GROUP)

/** The kernel that marks and counts, shared by the kinds: it reads the stats, not the mask. */
const DENOISE_MARK_WGSL = wgslBlock(
  'DENOISE_MARK_WGSL',
  [DENOISE_PARAMS_WGSL],
  /* wgsl */ `
@group(0) @binding(${TILE_BINDING.stats}) var<storage,read> dnStats:array<vec2u>;
@group(0) @binding(${TILE_BINDING.flags}) var<storage,read_write> dnFlags:array<u32>;
@group(0) @binding(${TILE_BINDING.list}) var<storage,read_write> dnList:array<u32>;
@group(0) @binding(${TILE_BINDING.args}) var<storage,read_write> dnArgs:array<u32>;
@group(0) @binding(${TILE_BINDING.counter}) var<storage,read_write> dnCounter:atomic<u32>;
const DN_REACH_STEPS:f32=${PENUMBRA_REACH_STEPS}.0;
fn dnTilesY()->i32{return (dn.rect.w-dn.rect.y+DN_TILE-1)/DN_TILE;}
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
/** The byte of the sun k in the word w: its penumbra's reach in the tile, in steps of a pixel. */
fn dnReachOf(w:u32,k:u32)->u32{return (w>>(8u*k))&255u;}
/** The size of the penumbra of the sun k in a tile's first word (\`PENUMBRA_SIZE_STEPS\`), past its bits of light. */
fn dnSizeOf(w:u32,k:u32)->u32{return (w>>(${PENUMBRA_SUNS}u+${PENUMBRA_SIZE_BITS}u*k))&${2 ** PENUMBRA_SIZE_BITS - 1}u;}
/** The words of a group's tiles and of those within \`DN_REACH_TILES\` of them, read once for all its lanes, and whether a penumbra of
 *  one reaches anywhere: a tile's own window holds 81 of them, a group's 256 for its 64 tiles. */
const DN_REACH_TILES:i32=${PENUMBRA_REACH / DENOISE_GROUP};
const DN_WINDOW:i32=${WINDOW};
/** The pixels from a tile's centre to that of the farthest of its window. */
const DN_WINDOW_FAR:f32=${(PENUMBRA_REACH * Math.SQRT2).toFixed(2)};
var<workgroup> dnWindow:array<vec2u,${WINDOW ** 2}>;
var<workgroup> dnWindowReach:atomic<u32>;
/** The lane's part of the window of the group \`group\`: a tile past the view keeps no light and spreads no penumbra. */
fn dnWindowLoad(group:vec2i,lane:u32){
 for(var i=i32(lane);i<DN_WINDOW*DN_WINDOW;i+=${DENOISE_GROUP ** 2}){
  let q=group*${DENOISE_GROUP}-vec2i(DN_REACH_TILES)+vec2i(i%DN_WINDOW,i/DN_WINDOW);
  var words=vec2u(0u);
  if(all(q>=vec2i(0))&&q.x<dnTilesX()&&q.y<dnTilesY()){words=dnStats[u32(q.y*dnTilesX()+q.x)];}
  dnWindow[i]=words;
  if(words.y!=0u){atomicOr(&dnWindowReach,words.y);}
 }
}
/** The light's direction in the screen at the tile \`at\` for its sun \`k\`, of a length that takes a distance across it to the pixels a disk
 *  facing the eye would cover there. The lens stretches the disk toward the view's sides, by the root of one and the
 *  square of the eye ray's slope across the light; and the shadows spread from the light's vanishing point, wider at the far end
 *  of the window than here. None at that point: every tile about is in the strip. */
fn dnStripWay(k:u32,at:vec2i)->vec2f{
 let sun=dn.suns[k];
 let pixel=(vec2f(at)+0.5)*f32(DN_TILE);
 let way=sun.xy-pixel*sun.z;
 let far=length(way);
 if(!(far>0.0)){return vec2f(0.0);}
 let across=vec2f(way.y*dn.scale.x*dn.scale.w/(dn.scale.y*dn.scale.z),-way.x)/far;
 let ray=(pixel*dn.scale.zw-1.0+vec2f(dn.row0.w,dn.row1.w))/dn.scale.xy*dn.depthMap.z;
 let slope=dot(across,ray);
 return way/((far+DN_WINDOW_FAR*abs(sun.z))*sqrt(dot(across,across)+slope*slope));
}
/** The size of the penumbras over the group's tile \`tile\`, a byte a sun: the largest of the tiles of its window whose reach comes to
 *  it, over the pixels between the two; none for a sun of which no tile within that reach keeps a light to spread. A penumbra lies
 *  in the strip its disk sweeps along the light (\`dn.suns\`), as wide each way as the size its tile keeps: a sun low over the ground
 *  lists no tile beside it. \`reaches\` is the farthest reach of each sun over the group's window (\`dnWindowReach\`), which bounds the tiles read. */
fn dnPenumbraSize(tile:vec2i,at:vec2i,reaches:u32)->u32{
 var word=0u;
 for(var k=0u;k<${PENUMBRA_SUNS}u;k++){
  let farthest=dnReachOf(reaches,k);
  if(farthest==0u){continue;}
  // The tiles that reach comes to: a farther one spreads no penumbra here, and its light is past any that does.
  let window=min(DN_REACH_TILES,(i32(farthest)/${PENUMBRA_REACH_STEPS}+DN_TILE-1)/DN_TILE);
  // The light's direction in the screen at the tile, and how far the tile and another span across it.
  let way=dnStripWay(k,at);
  var size=0u;
  var reach=0.0;
  var light=1e9;
  for(var y=-window;y<=window;y++){
   for(var x=-window;x<=window;x++){
    let held=tile+vec2i(x,y)+vec2i(DN_REACH_TILES);
    let w=dnWindow[held.y*DN_WINDOW+held.x];
    let gap=length(vec2f(max((abs(vec2i(x,y))-vec2i(1))*DN_TILE+vec2i(1),vec2i(0))))*DN_REACH_STEPS;
    if((w.x&(1u<<k))!=0u){light=min(light,gap);}
    let r=f32(dnReachOf(w.y,k));
    if(!(r>0.0&&r>=gap)){continue;}
    let across=abs(f32(x)*way.y-f32(y)*way.x)-abs(way.x)-abs(way.y);
    let own=dnSizeOf(w.x,k);
    if(across*f32(DN_TILE)>exp2(f32(own)/${PENUMBRA_SIZE_STEPS}.0-${PENUMBRA_SIZE_OCTAVES}.0)){continue;}
    size=max(size,own);
    reach=max(reach,r);
   }
  }
  if(light<=reach){word|=size<<(8u*k);}
 }
 return word;
}
/** The marks of the suns' penumbra: a tile is listed where one reaches it, and its flag is the size of each sun's. */
@compute @workgroup_size(${DENOISE_GROUP},${DENOISE_GROUP},1)
fn pagedShadowPenumbraMark(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_id) lane:vec3u,@builtin(local_invocation_index) index:u32){
 dnWindowLoad(vec2i(group.xy),index);
 workgroupBarrier();
 let t=vec2i(group.xy*${DENOISE_GROUP}u+lane.xy);
 if(t.x>=dnTilesX()||t.y>=dnTilesY()){return;}
 let at=u32(t.y*dnTilesX()+t.x);
 var size=0u;
 let reaches=atomicLoad(&dnWindowReach);
 if(reaches!=0u){size=dnPenumbraSize(vec2i(lane.xy),t,reaches);}
 dnFlags[at]=size;
 if(size!=0u){
  let slot=atomicAdd(&dnCounter,1u);
  dnList[1u+slot]=at;
 }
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
const texelBitsWgsl = (kind: DenoiseKind) =>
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
const statsKernel = (kind: DenoiseKind) => {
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
export function pagedShadowDenoiseTilesWgsl(kind: DenoiseKind) {
  return wgslProgram(statsKernel(kind), [
    DENOISE_PARAMS_WGSL,
    ...(kind === 'sun' || kind === 'light' ? [] : [ONE_PASS_MASK_WGSL]),
  ])
}

/** The program that marks the tiles, lists them and writes the indirect arguments. */
export const pagedShadowDenoiseMarkWgsl = () => wgslProgram('', [DENOISE_MARK_WGSL])
