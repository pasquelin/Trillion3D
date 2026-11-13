import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { makeFinite3 } from '../../../../../math/src/wgsl/integer.ts'
import { fastAcos } from '../../../../../math/src/wgsl/geometry.ts'
import { edgeWeight } from '../../../../../math/src/wgsl/youngHistory.ts'
import { downsampleBase } from '../../../../../math/src/wgsl/sampling.ts'
import { computeTextureEntry } from '../../../gpu/core/computeBindings.ts'
import { ditherLight, packLight, unpackLight } from '../../../gpu/core/smallFloatWgsl.ts'
import { listWgsl } from '../../../gpu/dispatch/list.ts'
import { blueNoiseWgsl } from '../../../gpu/noise/blueNoiseWgsl.ts'
import { ACCUMULATION_WGSL } from '../../../post/taa/accumulationWgsl.ts'
import { spCommon, spParams } from './commonWgsl.ts'
import { SP_BENT_WGSL, spHistory } from './historyWgsl.ts'
import { spOcclusionRead } from './occlusionReadWgsl.ts'
import { spSurface } from './probesWgsl.ts'
import { PIXEL_TILE_SIDE, SCREEN_PROBE_FORMATS as F, bindingTable } from './screenProbeLayout.ts'
import { spYoungTiles } from './youngWgsl.ts'

/** What the temporal pass binds of the pixels: the image's normals and flags, this image's occlusion, the last image's history and shading
 *  and depth (their normals and frames, their depths), the ones written, the surfaces' vectors and the blue noise, and the list and marks
 *  of the tiles holding a pixel whose words are set aside (`spMarkYoung`). */
const PIXEL_BINDINGS = {
  params: [0, 'uniform'],
  normals: [1, 'float'],
  flags: [2, 'uint'],
  occlusion: [3, 'float'],
  history: [4, 'uint'],
  historyOut: [5, { store: F.history }],
  vectors: [6, 'uint'],
  shading: [7, 'uint'],
  shadingOut: [8, { store: F.shading }],
  keptDepth: [12, 'float'],
  keptDepthOut: [13, { store: F.keptDepth }],
  blue: [15, 'float'],
  giNew: [16, { store: F.shortRangeGi, access: 'read-only' }],
  giHistory: [17, { store: F.shortRangeGi, access: 'read-only' }],
  giOut: [18, { store: F.shortRangeGi }],
  youngTiles: [19, 'buffer'],
  youngMarks: [20, 'buffer'],
} as const

/** The temporal pass's bindings: the pixels', and what the integration of the probes left of each pixel — its light
 *  with the share of it that moves, its rough specular and its back (each the 11-11-10 word, `packLight`) —, and, where the integration is downsampled, the texel
 *  of it each pixel reads (`offsets`). */
export const TEMPORAL_BINDINGS = bindingTable({
  ...PIXEL_BINDINGS,
  light: [9, 'float'],
  rough: [10, 'uint'],
  back: [11, 'uint'],
  offsets: [14, { store: F.offsets, access: 'read-only' }],
})

const B = TEMPORAL_BINDINGS.at

/** The layout of the temporal pass's group: the occlusion is read as a float, or, with the bent normal, as the word that holds it; the short-range global illumination's three textures (this image's, the
 *  history's and the one written) are bound where the level gathers it (`gi`); the offsets are read
 *  where the integration is downsampled (`integrate` above one). */
export const temporalEntries = (bentNormal: boolean, integrate: number, gi = false) =>
  TEMPORAL_BINDINGS.entries
    .filter((entry) => entry.binding !== B.offsets || integrate > 1)
    .filter((entry) => gi || ![B.giNew, B.giHistory, B.giOut].includes(entry.binding))
    .map((entry) =>
      entry.binding === B.occlusion && bentNormal
        ? computeTextureEntry(B.occlusion, 'uint')
        : entry,
    )

/** The mean and deviation over the three by three round the texel picked, taken in the workgroup's tile of occlusion. */
const SP_OCCLUSION_HOOD = `/** The texels a side of the workgroup's tile of occlusion, which the neighbourhood is taken in: the workgroup's pixels over the
 *  downsample, and a texel of border either side. */
const SP_TILE_SIDE:i32=i32(SP_GROUP/SP_OCCLUSION_DOWNSAMPLE)+2;
/** Where the texel picked lies in the workgroup's tile, for the pixel \`local\` of the workgroup. */
fn spOcclusionInTile(pick:SpOcclusionPick,local:vec2u)->vec2i{
 if(SP_OCCLUSION_DOWNSAMPLE==1u){return vec2i(local)+vec2i(1);}
 let downsample=i32(SP_OCCLUSION_DOWNSAMPLE);
 return vec2i((vec2i(local)+vec2i(downsample-1))/vec2i(downsample))+pick.moved;
}
/** The mean and the deviation of the texel picked and of the eight round it that lie in the workgroup's tile, each weighed by how far
 *  the surface its cell stands for lies on the pixel's surface \`s\` — the young history's one edge weight (\`edgeWeight\`: its distance to
 *  the pixel's plane over the depth, its normal's), as the pick weighs its texels —: a floor's neighbourhood holds the floor's texels, not
 *  the dark ones of an object standing on it, nor a texel that shows no lit surface. A texel whose weight is under the least the pick
 *  rebuilds a pixel from (\`SP_OCCLUSION_MIN_WEIGHT\`) stands for another surface and weighs nothing: a deviation grows as the root of a
 *  share, and three texels of a foot half a metre up at ten metres, at 2^-12.5 each, spread a floor's box by 0.0065 of nothing. */
fn spOcclusionHood(pick:SpOcclusionPick,local:vec2u,s:SpSurface)->array<vec4f,2>{
 let inTile=spOcclusionInTile(pick,local);
 let centre=spOcclusionTexel(pick.cell);
 let depth=spDepthOf(s.P);
 var sum=centre;
 var square=centre*centre;
 var taps=1.0;
 for(var i=0;i<9;i++){
  let offset=vec2i(i%3-1,i/3-1);
  let at=inTile+offset;
  if(i==4||any(at<vec2i(0))||any(at>=vec2i(SP_TILE_SIDE))){continue;}
  let cell=clamp(pick.cell+offset,vec2i(0),spOcclusionLast());
  let other=spSurfaceAt(spOcclusionPixel(vec2u(cell)));
  if(!other.lit){continue;}
  let w=edgeWeight(SP_PLANE_SCALE,abs(dot(other.P-s.P,s.N))/depth,1.0-saturate(fastAcos(saturate(dot(other.N,s.N)))));
  if(w<SP_OCCLUSION_MIN_WEIGHT){continue;}
  let value=spOcclusionTexel(pick.cell+offset);
  sum+=w*value;
  square+=w*value*value;
  taps+=w;
 }
 let mean=sum/taps;
 return array<vec4f,2>(mean,sqrt(max(square/taps-mean*mean,vec4f(0.0))));
}`

/** The lowest and the highest light and rough specular of the eight texels a probe's spacing round the texel `at` of the integration
 *  (`spFreshTile`, the probes' tile in its texels; held in its texels: the ones past its edge are the edge's) and of the pixel's own `light`
 *  and `rough`, as the integration left them; a texel that read no probe holds no light of the probes and is passed. A probe's light is
 *  this image's noise over all its footprint: the eight next texels read the probes the pixel reads, with that noise, and a history settled
 *  through it lay outside their range in patches as wide as a probe — about an image in eight, all four probes off the same way —, its
 *  count cut, its light restarted: a cloud of the probes' noise on the road for the images after every car. A spacing away the texels
 *  read other probes, whose noise spans the history's. */
const SP_LIGHT_RANGE = `fn spLightRange(at:vec2i,light:vec3f,rough:vec3f)->array<vec3f,4>{
 var low=light;
 var high=light;
 var lowRough=rough;
 var highRough=rough;
 let last=spFreshLast();
 let spacing=spFreshTile();
 for(var k=0;k<9;k++){
  if(k==4){continue;}
  let near=clamp(at+vec2i(k%3-1,k/3-1)*spacing,vec2i(0),last);
  let read=textureLoad(lightIn,near,0);
  if(read.a<=0.0){continue;}
  let nearLight=read.rgb;
  let nearRough=unpackLight(textureLoad(roughIn,near,0).r);
  low=min(low,nearLight);
  high=max(high,nearLight);
  lowRough=min(lowRough,nearRough);
  highRough=max(highRough,nearRough);
 }
 return array<vec3f,4>(low,high,lowRough,highRough);
}
/** The history of the light \`light\` and of the rough specular \`rough\` held to the range of the fresh light round the pixel (\`range\`,
 *  \`spLightRange\`), and the share of its images it no longer holds (\`cut\`): how far it lay outside the range, the farthest channel of
 *  either, over the range's width — a thirty-second of the light at least, two steps of the fresh light's word —, none within half a width,
 *  all from a whole one. */
struct SpLightHeld{light:vec3f,rough:vec3f,cut:f32,}
fn spLightHeld(light:vec3f,rough:vec3f,range:array<vec3f,4>)->SpLightHeld{
 let width=max(range[1]-range[0],max(light,range[1])*(1.0/32.0)+vec3f(1e-6));
 let widthRough=max(range[3]-range[2],max(rough,range[3])*(1.0/32.0)+vec3f(1e-6));
 let outside=max(max(range[0]-light,light-range[1])/width,max(range[2]-rough,rough-range[3])/widthRough);
 return SpLightHeld(clamp(light,range[0],range[1]),clamp(rough,range[2],range[3]),saturate(2.0*max(outside.x,max(outside.y,outside.z))-1.0));
}`

/**
 * THE OCCLUSION HOOD of a pixel, with the occlusion of this image (`spOcclusionRead`): the mean and the deviation of the four numbers over the three by three
 * texels round the one picked that lie in the workgroup's tile of them (`spOcclusionHood`).
 */
const SP_TEMPORAL_HOODS = (bentNormal: boolean) =>
  wgslBlock(
    `SP_TEMPORAL_HOODS(${bentNormal})`,
    [spOcclusionRead(B.occlusion, bentNormal), edgeWeight, fastAcos],
    SP_OCCLUSION_HOOD,
  )

/**
 * WHAT THE LAST IMAGE KEPT at a pixel, weighed over the four texels of its history (`spKeptOf`): the light, the rough specular
 * light and the backface's, the occlusion with the direction of the open sky (`xyz`, `w`: `spBentUnpack`, not unit once weighed),
 * their means, and the weight held; a texel that kept none (no occlusion in its word: no lit surface was there) gives none.
 */
const SP_KEPT = wgslBlock(
  'SP_KEPT',
  [unpackLight, SP_BENT_WGSL],
  `@group(0) @binding(${B.history}) var historyIn:texture_2d<u32>;
struct SpKept{light:vec3f,rough:vec3f,back:vec3f,occlusion:vec4f,held:f32,}
fn spKeptOf(h:SpHistory)->SpKept{
 var light=vec3f(0.0);
 var rough=vec3f(0.0);
 var back=vec3f(0.0);
 var occlusion=vec4f(0.0);
 var held=0.0;
 for(var i=0u;i<4u;i++){
  if(h.weights[i]>0.0){
   let word=textureLoad(historyIn,h.texel+vec2i(i32(i&1u),i32(i>>1u)),0);
   if(word.w!=0u){
    light+=unpackLight(word.x)*h.weights[i];
    rough+=unpackLight(word.y)*h.weights[i];
    back+=unpackLight(word.z)*h.weights[i];
    occlusion+=spBentUnpack(word.w)*h.weights[i];
    held+=h.weights[i];
   }
  }
 }
 if(held<=0.0){return SpKept(vec3f(0.0),vec3f(0.0),vec3f(0.0),vec4f(0.0),0.0);}
 return SpKept(light/held,rough/held,back/held,occlusion/held,held);
}`,
)

/** The short-range global illumination the last image kept where the pixel's history stands (`spKeptGi`): the colours of the four texels `h` names, by their weights, none where it has none. */
const SP_KEPT_GI = wgslBlock(
  'SP_KEPT_GI',
  [],
  `@group(0) @binding(${B.giNew}) var giNew:texture_storage_2d<${F.shortRangeGi},read>;
@group(0) @binding(${B.giHistory}) var giHistory:texture_storage_2d<${F.shortRangeGi},read>;
@group(0) @binding(${B.giOut}) var giOut:texture_storage_2d<${F.shortRangeGi},write>;
fn spKeptGi(h:SpHistory)->vec3f{
 var sum=vec3f(0.0);
 for(var i=0u;i<4u;i++){
  if(h.weights[i]>0.0){sum+=textureLoad(giHistory,h.texel+vec2i(i32(i&1u),i32(i>>1u))).rgb*h.weights[i];}
 }
 return sum/max(dot(h.weights,vec4f(1.0)),1e-5);
}`,
)

/** Where a pixel finds what the integration left of it: its own texel where the integration is not downsampled (`integrate` one), else the one of the four round it
 *  that its offset names (`downsampleBase`, the same cell the offset was picked from in `stochasticWgsl.ts`, the offset past it, held to the integration's texels) and whether the four could stand for it.
 *  The offsets are read as the storage they are written through, so that none of the stage's sixteen sampled textures is spent on them. */
const spFreshAt = (integrate: number) =>
  wgslBlock(
    `spFreshAt(${integrate})`,
    integrate > 1 ? [downsampleBase] : [],
    `/** The texel of the integration a pixel reads, and whether it could stand for the pixel. */
struct SpFreshAt{texel:vec2i,valid:bool,}
${
  integrate > 1
    ? `@group(0) @binding(${B.offsets}) var offsetsIn:texture_storage_2d<${F.offsets},read>;
fn spFreshLast()->vec2i{return (vec2i(sp.size.xy)+vec2i(${integrate - 1}))/vec2i(${integrate})-vec2i(1);}
fn spFreshTile()->i32{return max(i32(sp.size.z)/${integrate},1);}
fn spFreshAt(at:vec2i)->SpFreshAt{
 let word=textureLoad(offsetsIn,at).r;
 let texel=downsampleBase(at,${integrate})+vec2i(i32(word&1u),i32((word>>1u)&1u));
 return SpFreshAt(clamp(texel,vec2i(0),spFreshLast()),(word&4u)!=0u);
}`
    : `fn spFreshLast()->vec2i{return vec2i(sp.size.xy)-vec2i(1);}
fn spFreshTile()->i32{return max(i32(sp.size.z),1);}
fn spFreshAt(at:vec2i)->SpFreshAt{return SpFreshAt(at,true);}`
}`,
  )

/** What the integration left of a pixel: its light with the share of it that moves, its rough specular and its back. */
const spFresh = (integrate: number) =>
  wgslBlock(
    `spFresh(${integrate})`,
    [spFreshAt(integrate)],
    `@group(0) @binding(${B.light}) var lightIn:texture_2d<f32>;
@group(0) @binding(${B.rough}) var roughIn:texture_2d<u32>;
@group(0) @binding(${B.back}) var backIn:texture_2d<u32>;
${SP_LIGHT_RANGE}`,
  )

/** The share a pixel's new sample takes of a history of `frames` (`spShareOf`, the engine's accumulation share, `accumulationShare`, of a history
 *  `longest` frames long at most): where the new sample is not `trusted` the history leans on four times its count and length. */
const SP_SHARE = wgslBlock(
  'SP_SHARE',
  [ACCUMULATION_WGSL],
  `fn spShareOf(frames:f32,longest:f32,trusted:bool)->f32{
 let leans=!trusted&&frames>=1.0;
 return accumulationShare(select(frames,4.0*frames,leans),1.0,select(longest,4.0*longest,leans)+1.0);
}`,
)

/** The words a pixel sets aside (`spAsideOf`): its frames word `code` with the bit `SP_ASIDE` up where its history is young, light's or
 *  occlusion's (`spYoungSettled`), or, while the view of the history's frames is drawn (`SP_FLAG_HISTORY_VIEW`), whatever it holds — and
 *  only where the young history's words are held (`SP_FLAG_YOUNG_HISTORY`: else no pixel is set aside: the probes are drawn without the young history's filter, the occlusion's own count kept). The
 *  young tiles the temporal pass lists (`spMarkYoung`): the tile of a pixel whose word holds the bit is marked, and appended to the list by
 *  the first of its pixels to mark it (`spYoungTiles`). */
const SP_MARK_YOUNG = wgslBlock(
  'SP_MARK_YOUNG',
  [
    spYoungTiles(B.youngMarks),
    listWgsl({ name: 'youngTiles', group: 0, binding: B.youngTiles, entry: 'u32', append: true }),
  ],
  `fn spAsideOf(code:u32)->u32{
 let young=min(spFramesHeld(code),spOcclusionFramesHeld(code))<spYoungSettled();
 return code|select(0u,SP_ASIDE,spFlag(SP_FLAG_YOUNG_HISTORY)&&(young||spFlag(SP_FLAG_HISTORY_VIEW)));
}
fn spMarkYoung(pixel:vec2u,code:u32){
 if(!spAside(code)){return;}
 let tile=spPixelTile(pixel);
 if(atomicOr(&youngMarks[spYoungMark(tile)],1u)!=0u){return;}
 let slot=youngTilesAppend(1u,1u);
 youngTiles.entries[slot]=tile.x|(tile.y<<16u);
}`,
)

/** The temporal kernel's pixel: its fresh light and occlusion, its reprojected history and how fast its light moves. */
const spTemporalPixel = (
  gi: boolean,
) => `@group(0) @binding(${B.historyOut}) var historyOut:texture_storage_2d<${F.history},write>;
@group(0) @binding(${B.shadingOut}) var shadingOut:texture_storage_2d<${F.shading},write>;
@group(0) @binding(${B.keptDepthOut}) var keptDepthOut:texture_storage_2d<${F.keptDepth},write>;
@compute @workgroup_size(SP_GROUP,SP_GROUP)
fn temporal(@builtin(global_invocation_id) id:vec3u,@builtin(local_invocation_index) lane:u32){
 if(any(id.xy>=sp.size.xy)){return;}
 let at=vec2i(id.xy);
 let local=vec2u(lane%SP_GROUP,lane/SP_GROUP);
 let s=spSurfaceAt(id.xy);
 // A pixel that is no lit surface keeps no light, but the depth it showed.
 if(!s.lit){
  textureStore(historyOut,at,vec4u(0u));
  ${gi ? 'textureStore(giOut,at,vec4f(0.0));\n  ' : ''}textureStore(shadingOut,at,vec4u(0u));
  textureStore(keptDepthOut,at,vec4f(s.z,0.0,0.0,0.0));
  return;
 }
 // @cut surface keep: if(s.z+s.P.x+s.N.y+select(0.0,1.0,s.foliage)<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}
 // Where the integration applied the occlusion to the light already, the history keeps none of it.
 let occluded=spFlag(SP_FLAG_OCCLUSION)&&!spFlag(SP_FLAG_OCCLUSION_IN_INTEGRATION);
 let longest=f32(sp.counts.x);
 // The texel of the occlusion a pixel reads and the depth test of its history are drawn at the stochastic lighting's frame, the last blend of its light at the probes' gather state's.
 let noise=blueNoiseScalar(id.xy,sp.frames.z);
 let dither=blueNoiseScalar(id.xy,sp.frames.x);
 var pick=SpOcclusionPick(vec2i(0),vec2i(0),true);
 if(occluded){pick=spOcclusionCell(at,s,noise);}
 let fresh=spFreshAt(at);
 let freshLight=textureLoad(lightIn,fresh.texel,0);
 let freshRough=unpackLight(textureLoad(roughIn,fresh.texel,0).r);
 let freshBack=unpackLight(textureLoad(backIn,fresh.texel,0).r);
 // @cut fresh keep: if(freshLight.x+freshLight.w+freshRough.y+freshBack.z+f32(pick.cell.x+pick.moved.y)+select(0.0,1.0,fresh.valid)+dither+longest<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}
 let h=spReproject(id.xy,s.P,s.N,s.foliage,noise);
 let kept=spKeptOf(h);
 // @cut reproject keep: if(kept.light.x+kept.rough.y+kept.back.z+kept.occlusion.w+kept.held+h.weights.y<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}
 var frames=0.0;
 var amount=0.0;
 var fast=0.0;
 // The occlusion's own count, which the fast update leaves whole where the occlusion's neighbourhood clamps its history (\`clamps\`: an occlusion searched and kept
 // in time, the clamp's scale above zero): the fast update is for the light that moves, and an occluder that moved is followed by the clamp. Without the clamp the
 // fast update cuts it as it cuts the light's — an occlusion kept in no history (its temporal filter off) too: settled at rest, young where the light is cut.
 let clamps=occluded&&spFlag(SP_FLAG_OCCLUSION_TEMPORAL)&&sp.occlusion.w>0.0;
 var occlusionFrames=0.0;
 // The images the light is still held for after the fast update last ran (the history's, \`spHoldHeld\`).
 var holds=0.0;
 if(kept.held>0.0){
  let before=spHistoryKept(h);
  fast=saturate(abs(freshLight.a)*sp.motion.y);
  fast=saturate(min((fast-0.2)/0.8,sp.motion.z));
  amount=fast;
  fast=max(fast,min(before.y,sp.motion.z));
  frames=min(min(before.x+1.0,longest),(1.0-fast)*longest);
  occlusionFrames=select(frames,min(before.z+1.0,longest),clamps);
  holds=round(before.w);
 }
 // THE LIGHT HELD AFTER WHAT MOVED: for the images after the fast update last ran that a history it cut to one image takes to settle
 // (\`spYoungSettled\` less one, counted down in the frames word whatever the hold does), the history is held to the fresh light round the
 // pixel, its count cut by how far that moved it — the darkness a passing car left is let go once the fresh light no longer holds it, where
 // it was kept at a young history's share, 2 / (n + 1) after n images. While the fast update runs its own law holds the history; a pixel it
 // never reached, or left longer ago than that, is not touched.
 let clamped=kept.held>0.0&&fast<=0.0&&holds>=1.0;
 // @cut history keep: if(frames+amount+fast+select(0.0,1.0,clamped)<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}`

/** The temporal kernel's light, rough specular, back and occlusion as the pixel's own, before the blend with the history. */
const spTemporalOwn = ` let reading=freshLight.a>0.0&&fresh.valid;
 // The light is trusted where it was read and an occlusion texel could stand for the pixel.
 let trusted=reading&&pick.valid;
 var light=freshLight.rgb;
 var rough=freshRough;
 var back=freshBack;
 // The history keeps the occlusion as the search found it: the strength a pixel with backface diffuse light takes it at is the lighting's.
 var occlusion=select(vec4f(0.0,0.0,1.0,1.0),spOcclusionTexel(pick.cell),occluded);`

/** The temporal kernel up to the neighbourhood the fast update holds the history to: the pixel's fresh light and occlusion, its reprojected
 *  history and how fast its light moves. */
const spTemporalFresh = (gi: boolean) => [spTemporalPixel(gi), spTemporalOwn].join('\n')

/** The temporal kernel from the blend: the history held, mixed with the fresh light and written. */
const spTemporalBlend = (bentNormal: boolean, gi: boolean) => `${
  gi ? ' var gathered=select(vec3f(0.0),textureLoad(giNew,pick.cell).rgb,occluded);\n' : ''
} // The occlusion's neighbourhood this image: the box the clamp holds a history to, and what the young history's filter holds a young pixel's
 // neighbours to — taken where the clamp holds a history, and wherever the occlusion searched is young, a pixel with no history first of all,
 // whose one sample is all it holds. Its mean and its deviation are kept beside the counts.
 let hooded=(clamps&&kept.held>0.0)||(occluded&&spFlag(SP_FLAG_YOUNG_HISTORY)&&occlusionFrames<spYoungSettled());
 var hood=array<vec4f,2>(vec4f(0.0),vec4f(0.0));
 if(hooded){hood=spOcclusionHood(pick,local,s);}
 if(kept.held>0.0){
  var history=kept.light;
  var historyRough=kept.rough;
  var historyOcclusion=${bentNormal ? 'kept.occlusion' : 'vec4f(0.0,0.0,1.0,kept.occlusion.w)'};
  if(clamped){
   let held=spLightHeld(history,historyRough,spLightRange(fresh.texel,freshLight.rgb,freshRough));
   history=held.light;
   historyRough=held.rough;
   frames*=1.0-held.cut;
   // An occlusion that counts as the light (no clamp of its own) gives way with it.
   occlusionFrames=select(min(occlusionFrames,frames),occlusionFrames,clamps);
  }
  if(clamps){
   let spread=hood[1]*sp.occlusion.w;
   let unclamped=historyOcclusion.w;
   historyOcclusion=clamp(historyOcclusion,hood[0]-spread,hood[0]+spread);
   // A history the clamp moved holds this image's neighbourhood, not its images: past a dead zone of the box's own spread (and a step of
   // the word), which the micro-clamps of a still view's noise stay under, how far it moved cuts the occlusion's count, wholly at twice that.
   // Where a mover stands over or beside the pixel — the fast update at its most: a tenth of its probes' rays at least on moving
   // surfaces — the zone is the word's step alone: a history the box moves there holds an occluder that moved on. With the whole zone, the
   // darkness a wheel left on the still road under a moving body, up to twice the box's deviation off, was held at the box's edge with
   // all its images and crept back an eleventh an image. A far mover a few rays in a hundred see (a wheel turning over the roofs), or the
   // images the light is held after the motion, move no occluder of the pixel: the zone whole there, as at a still view, whose
   // micro-clamps a step alone cut (0.513 % → 0.597 % flicker at the still view).
   let stirred=sp.motion.z>0.0&&fast>=sp.motion.z;
   let dead=select(spread.w,0.0,stirred)+1.0/255.0;
   occlusionFrames=min(occlusionFrames,longest*(1.0-saturate((abs(historyOcclusion.w-unclamped)-dead)/dead)));
  }
  let share=spShareOf(frames,longest,trusted);
  light=mix(history,light,share);
  rough=mix(historyRough,rough,share);
  back=mix(kept.back,back,share);
  occlusion=select(occlusion,mix(historyOcclusion,occlusion,spShareOf(occlusionFrames,longest,trusted)),spFlag(SP_FLAG_OCCLUSION_TEMPORAL));
${gi ? '  gathered=mix(spKeptGi(h),gathered,share);\n' : ''} }else if(!reading){
  light=vec3f(0.0);
${gi ? '  gathered=vec3f(0.0);\n' : ''}
  rough=vec3f(0.0);
  back=vec3f(0.0);
  occlusion=vec4f(0.0);
 }
 // @cut blend keep: if(light.x+rough.y+back.z+occlusion.w+occlusion.x<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}
 let direction=${bentNormal ? 'select(s.N,normalize(occlusion.xyz),dot(occlusion.xyz,occlusion.xyz)>1e-8)' : 's.N'};
 let noHistory=!reading&&kept.held<=0.0;
 let word=vec4u(
  packLight(ditherLight(max(makeFinite3(light),vec3f(0.0)),dither)),
  packLight(ditherLight(max(makeFinite3(rough),vec3f(0.0)),dither)),
  packLight(ditherLight(max(makeFinite3(back),vec3f(0.0)),dither)),
  spBentPack(direction*clamp(occlusion.w,1.0/255.0,1.0)));
 // @cut pack keep: if(f32(word.x^word.y^word.z^word.w)+select(0.0,1.0,noHistory)<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}
 textureStore(historyOut,at,select(word,vec4u(0u),noHistory));
 let neighbourhood=select(0u,spDeviationOf(hood[1].w)|spHoodMeanOf(hood[0].w),hooded);
 // The hold starts again where the fast update runs, and counts down from it; it never outlasts its count.
 let hold=spHoldOf(select(holds-1.0,spYoungSettled()-1.0,fast>0.0));
 let code=spAsideOf(select(spFramesOf(frames,amount,occlusionFrames)|neighbourhood|hold,0u,noHistory));
${gi ? ' textureStore(giOut,at,vec4f(select(gathered,vec3f(0.0),noHistory),0.0));\n' : ''} textureStore(shadingOut,at,vec4u(spShadingPack(s.N,s.foliage),code,0u,0u));
 textureStore(keptDepthOut,at,vec4f(s.z,0.0,0.0,0.0));
 spMarkYoung(id.xy,code);
}`

/**
 * THE TEMPORAL PASS: each pixel's irradiance, rough specular and back (what the integration of the probes left of it, `integratePassWgsl.ts`; where the integration is downsampled, what it
 * left at the texel the pixel's offset names, `spFreshAt`, no reading where no texel could stand for the pixel) and occlusion blended with
 * their history. The
 * history is where the pixel's surface was in the last image (`spReproject`: its four texels, bilinear, each kept only where
 * its own depth is the one the point is expected at and it has backface diffuse light as the pixel does). The frames it holds count up to `sp.counts.x`: a pixel's new light enters
 * at the engine's accumulation share (`accumulationShare`) of the frames held, so that a settled pixel averages as many images
 * as that and a pixel with no history takes the new light whole; where the new light is no reading (no probe weighed on the pixel,
 * `a` zero, or no occlusion texel could stand for the pixel) the history leans on four times the count, and a pixel with neither a
 * probe's reading nor a history keeps nothing (its occlusion is zero: the lighting takes the sky light's irradiance). THE FAST UPDATE: the share of the pixel's light that moves (the
 * alpha the integration left, `sp.motion.y` its inverse fraction) raises the amount the history gives way by — a fifth of it for
 * nothing, up to `sp.motion.z` —, held at the most of the history's own, and cuts the frames it holds to what is left of it. After it,
 * for the images a history it cut to one image takes to settle (`spYoungSettled` less one, counted down in the frames word from the last
 * image it ran, `spHoldOf`, whatever the hold does), the history of the light and of the rough specular is held to the range of the eight
 * texels of the integration a probe's spacing round the pixel's (those that read a probe: `spLightRange`, over other probes, whose noise
 * spans a settled history's where the next texels share the pixel's probes' noise), its count cut by how far that moved it
 * (`spLightHeld`: none within half the range's width, all from a whole one) — the reference's clamp of the fast update, off by its default
 * and held to the images the probes see the motion, left the darkness a passing car printed on the road at a young history's share,
 * 2 / (n + 1) after n images; held while the fast update ran, a near pixel took one image's noise; held till its count was whole, a
 * pixel the noise of a still view kept cutting stayed held for good. A pixel no moving light reached for that long is written bit
 * for bit as before. The history's occlusion, its amount and the direction of the open sky, is held within the mean of the
 * occlusion's three-by-three neighbourhood this image, plus or minus its deviation times `screenProbeOcclusionClampScale`, each of
 * the four numbers apart (no clamp where it is not above zero, or where the occlusion is not temporal): an occlusion that moved is
 * followed, not ghosted. How far the clamp moved it cuts its count, past a dead zone of the box's spread and a step of the word that a
 * still view's noise stays under; where a mover stands over or beside the pixel (the fast update at its most) past the step alone, so
 * that the darkness a wheel leaves on the still road under a moving body goes at the first image it is gone. So the occlusion keeps frames of its own, counted up to `sp.counts.x` as the light's are and, where that clamp holds it,
 * never cut by the fast update (`spShareOf` of each count, the same rule where the new sample is no reading): near a moving object the light's
 * history is cut to an image or two, its occlusion's is not; an occlusion kept in no history (`screenProbeOcclusionTemporal` off) counts as the
 * light does, so that a still view's raw search is shown as before and the young history's filter takes it where the light is cut. The pixel's normal with its kind, the frames its light now holds with the amount of fast
 * update and the frames its occlusion holds, and the device depth it showed (whatever its surface) are kept for the next image, its light, rough specular, back and occlusion in the
 * words the lighting reads (the occlusion's direction, with the bent normal, the unit direction of the blend; else the surface's own
 * normal). Where the integration applied the occlusion to the light already (`screenProbeShortRangeAOApplyDuringIntegration`) the history keeps no
 * occlusion: its amount is one. A pixel on no lit surface keeps no light. Where the history is young the frames word sets the pixel's
 * words aside (`spAsideOf`, `SP_ASIDE`) and its tile is listed (`spMarkYoung`) for the young history's filter (`youngWgsl.ts`), which
 * alone writes over them; the mean and the deviation of the amount of the occlusion's neighbourhood are kept beside the frames
 * (`spHoodMeanOf`, `spDeviationOf`) wherever it is taken: where the clamp holds a history, and wherever the occlusion is young — a pixel
 * with no history too, which the filter's neighbours must agree with from its first image.
 */
const spTemporal = (bentNormal: boolean, integrate: number, gi: boolean) =>
  wgslBlock(
    `SP_TEMPORAL(${bentNormal}, ${integrate}, ${gi})`,
    [
      spFresh(integrate),
      ...(gi ? [SP_KEPT_GI] : []),
      SP_TEMPORAL_HOODS(bentNormal),
      SP_KEPT,
      SP_BENT_WGSL,
      packLight,
      ditherLight,
      makeFinite3,
      SP_SHARE,
      SP_MARK_YOUNG,
    ],
    [spTemporalFresh(gi), spTemporalBlend(bentNormal, gi)].join('\n'),
  )

/** The temporal pass's program over the occlusion's `downsample` (kept with the bent normal where `bentNormal`) and `samples` of a tile,
 *  blending the light the probes' integration left, run at the reduction `integrate`. */
export const temporalShader = (
  downsample: number,
  samples: readonly [number, number],
  bentNormal: boolean,
  integrate: number,
  gi = false,
) =>
  wgslProgram(
    `${spParams(B.params)}
${wgslConsts({ SP_OCCLUSION_DOWNSAMPLE: downsample, SP_GROUP: PIXEL_TILE_SIDE })}`,
    [
      spCommon(samples),
      spSurface(B.normals, B.flags),
      spHistory(B.shading, B.keptDepth, B.vectors),
      blueNoiseWgsl(0, B.blue),
      spTemporal(bentNormal, integrate, gi),
    ],
  )
