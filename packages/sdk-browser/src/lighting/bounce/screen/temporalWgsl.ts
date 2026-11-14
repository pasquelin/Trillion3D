import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { makeFinite3 } from '../../../../../math/src/wgsl/integer.ts'
import { fastAcos } from '../../../../../math/src/wgsl/geometry.ts'
import { luminance } from '../../../../../math/src/wgsl/color.ts'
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

/** What the temporal pass binds of the pixels: the image's normals and flags, this image's occlusion, the last image's history, shading,
 *  depth and short memory of the light (their normals and frames, their depths, `spLightChanged`), the ones written, the surfaces' vectors
 *  and the blue noise, and the list and marks of the tiles holding a pixel whose words are set aside (`spMarkYoung`). */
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
  short: [21, 'uint'],
  shortOut: [22, { store: F.short }],
} as const

/** The temporal pass's bindings: the pixels', and what the integration of the probes left of each pixel — its light with the share of it that
 *  moves, its rough specular and its back, one texel (`SCREEN_PROBE_FORMATS.integrated`) —, and, where the integration is downsampled, the texel
 *  of it each pixel reads (`offsets`). Ten sampled textures, eleven with the offsets, which with the reflection group's five are the stage's
 *  sixteen at the most; four storage textures, the words it writes (WebGPU's default four; seven with the short-range illumination's three). */
export const TEMPORAL_BINDINGS = bindingTable({
  ...PIXEL_BINDINGS,
  integrated: [9, 'uint'],
  offsets: [14, 'uint'],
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

/**
 * THE LIGHT THAT CHANGED (`spLightChanged`), a cut beside the fast update's for a change no mover explains (a projector turned, a lamp):
 * a pixel's long history (its light's luminance `history`) against its short memory — the luminance the integration left it the image
 * before (`memory.x`) — and this image's (`fresh`), each change over the brighter of the two lights it joins (a rise and a fall alike,
 * never past one), against the noise of what the pixel reads: the relative deviation of the four probes it reads (`noise`, by their
 * weights, `spProbesSpread`: what one probe drawn of them, or their weights moved by the jitter, makes of an image) and the last image's
 * (`memory.y`), an eighth at least for the probes' own noise their spread does not show (`SP_NOISE_LEAST`). Where the two images agree on a
 * change past three noises (`SP_CHANGE_SPAN`, on the same side, the nearer of the two), the history is taken to this image's light at the
 * last image's luminance (`twice`, all of it at four and a half; `scale` the factor of this image's light to it): the blend with this
 * image then shows the two images' mean, in the colour of the light now. Where this image alone lies past six noises, it takes this
 * image's light, all of it at eight (`once`). The history's images are cut by the larger of the two (`cut`). The noise is measured each
 * image, never a running mean of the residuals, which a change raised and a lucky draw lowered: a still pixel's draws of probes that
 * disagree lie within it, and it is written bit for bit as the fast update's law alone writes it. A pixel that read nothing (`reading` down)
 * keeps its memory and its history; one whose history may not give way (`follows` down: `screenProbeMaxFastUpdate` 0) keeps its history
 * and writes its memory. The law reads nothing but its arguments.
 */
const SP_LIGHT_CHANGED = wgslBlock(
  'SP_LIGHT_CHANGED',
  [],
  `/** The least noise of a pixel's light, the probes' own; the noises a change must pass. */
const SP_NOISE_LEAST:f32=0.125;
const SP_CHANGE_SPAN:f32=3.0;
/** The most a half float of the short memory holds. */
const SP_SHORT_MOST:f32=65000.0;
struct SpChanged{twice:f32,scale:f32,once:f32,cut:f32,memory:vec2f,}
fn spLightChanged(history:f32,memory:vec2f,fresh:f32,noise:f32,reading:bool,follows:bool)->SpChanged{
 if(!reading){return SpChanged(0.0,1.0,0.0,0.0,memory);}
 let span=SP_CHANGE_SPAN*max(max(noise,memory.y),SP_NOISE_LEAST);
 let last=memory.x-history;
 let now=fresh-history;
 let alone=abs(now)/max(max(history,fresh),1e-6);
 let both=min(abs(last)/max(max(history,memory.x),1e-6),alone);
 let twice=select(0.0,saturate(2.0*(both/span-1.0)),follows&&memory.y>0.0&&last*now>0.0);
 let once=select(0.0,saturate(1.5*(alone/span-2.0)),follows);
 return SpChanged(twice,memory.x/max(fresh,1e-6),once,max(twice,once),vec2f(min(fresh,SP_SHORT_MOST),max(noise,SP_NOISE_LEAST)));
}`,
)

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
 * the light's short memory (`memory`: the luminance it read and its noise, `spLightChanged`, over the texels that hold one: a history the
 * young history's filter gave a pixel that held nothing has none), their means, and the weight held; a texel that kept none (no occlusion
 * in its word: no lit surface was there) gives none.
 */
const SP_KEPT = wgslBlock(
  'SP_KEPT',
  [unpackLight, SP_BENT_WGSL],
  `@group(0) @binding(${B.history}) var historyIn:texture_2d<u32>;
@group(0) @binding(${B.short}) var shortIn:texture_2d<u32>;
struct SpKept{light:vec3f,rough:vec3f,back:vec3f,occlusion:vec4f,memory:vec2f,held:f32,}
fn spKeptOf(h:SpHistory)->SpKept{
 var light=vec3f(0.0);
 var rough=vec3f(0.0);
 var back=vec3f(0.0);
 var occlusion=vec4f(0.0);
 var memories=vec3f(0.0);
 var held=0.0;
 for(var i=0u;i<4u;i++){
  if(h.weights[i]>0.0){
   let texel=h.texel+vec2i(i32(i&1u),i32(i>>1u));
   let word=textureLoad(historyIn,texel,0);
   if(word.w!=0u){
    light+=unpackLight(word.x)*h.weights[i];
    rough+=unpackLight(word.y)*h.weights[i];
    back+=unpackLight(word.z)*h.weights[i];
    occlusion+=spBentUnpack(word.w)*h.weights[i];
    let memory=unpack2x16float(textureLoad(shortIn,texel,0).r);
    if(memory.y>0.0){memories+=vec3f(memory,1.0)*h.weights[i];}
    held+=h.weights[i];
   }
  }
 }
 if(held<=0.0){return SpKept(vec3f(0.0),vec3f(0.0),vec3f(0.0),vec4f(0.0),vec2f(0.0),0.0);}
 return SpKept(light/held,rough/held,back/held,occlusion/held,select(vec2f(0.0),memories.xy/memories.z,memories.z>0.0),held);
}`,
)

/**
 * THE OCCLUSION'S HISTORY WHERE ITS OCCLUDERS PUT IT (`spOccluderPast`): the darkness an occluder casts moves with the occluder, not with the
 * surface it falls on — a van's flank shuts the sky of the road beside it wherever the van stands —, so the occlusion's history is not the
 * surface's: it lies where the occluders of this image's search stood in the last one. Their own motion against the surface's own
 * (`spOcclusionMotion` of the pixel's texel `cell`, less the surface's: where the camera alone carries its point less where it stood,
 * `spMotionOf`), in this image's pixels, names the point of the surface's plane seen that far back along it — the view ray there met with
 * the plane — whose history the pass reads as the surface's own (`spReproject`: its four texels, each on the surface's plane and normal);
 * a plane seen edge-on has none. Where the occluders moved with the surface, by less than a sixteenth of a pixel, or where no occluder
 * shut any sky, it is the surface's own history `h` (`moved` down). What the pass takes of it (`spShadeOf`, where the pixel's occlusion is
 * blended in time, `reads`, and its surface holds a history `kept`): the occlusion kept there and the images it holds with this one
 * (`images`: none where the last image kept nothing there; below zero where the surface's own is read, whose count the pass keeps).
 * Read where the surface stood, a van's flank's darkness on the still road was its last place's: every box near what moves cut it and
 * showed this image's few rays, and held it where the van had been.
 */
const SP_OCCLUDER_PAST = wgslBlock(
  'SP_OCCLUDER_PAST',
  [SP_KEPT],
  `/** The least shift of the darkness, in pixels, that reads the occlusion's history apart from the surface's. */
const SP_OCCLUDERS_LEAST:f32=0.0625;
struct SpOccluderPast{history:SpHistory,moved:bool,}
fn spOccluderPast(pixel:vec2u,s:SpSurface,noise:f32,cell:vec2i,h:SpHistory)->SpOccluderPast{
 let occluders=spOcclusionMotion(cell);
 if(occluders.z<=0.0){return SpOccluderPast(h,false);}
 let last=reflectionView.radianceViewProj*vec4f(s.P,1.0);
 if(last.w<=0.0){return SpOccluderPast(h,false);}
 let camera=stillPast(last);
 let own=camera-spMotionOf(vec2i(pixel),s.P,camera).ndc;
 let shift=(occluders.xy-own)*vec2f(0.5,-0.5)*vec2f(sp.size.xy);
 if(!(dot(shift,shift)>=SP_OCCLUDERS_LEAST*SP_OCCLUDERS_LEAST)){return SpOccluderPast(h,false);}
 let at=vec2f(pixel)+vec2f(0.5)-shift;
 let near=worldAt(at,s.z);
 let ray=worldAt(at,0.5*s.z)-near;
 let along=dot(ray,s.N);
 if(abs(along)<=1e-6*length(ray)){return SpOccluderPast(SpHistory(vec2i(0),vec4f(0.0),array<u32,4>()),true);}
 return SpOccluderPast(spReproject(pixel,near+ray*(dot(s.P-near,s.N)/along),s.N,s.foliage,noise),true);
}
struct SpShade{occlusion:vec4f,images:f32,}
fn spShadeOf(pixel:vec2u,s:SpSurface,noise:f32,cell:vec2i,h:SpHistory,kept:SpKept,reads:bool)->SpShade{
 if(!reads||kept.held<=0.0){return SpShade(kept.occlusion,-1.0);}
 let past=spOccluderPast(pixel,s,noise,cell,h);
 if(!past.moved){return SpShade(kept.occlusion,-1.0);}
 let theirs=spKeptOf(past.history);
 return SpShade(theirs.occlusion,select(0.0,spHistoryKept(past.history).z+1.0,theirs.held>0.0));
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
 *  The offsets are a sampled texture: the integration's light, rough specular and back in one texel left the room, and the stage's four storage textures are
 *  the words it writes. */
const spFreshAt = (integrate: number) =>
  wgslBlock(
    `spFreshAt(${integrate})`,
    integrate > 1 ? [downsampleBase] : [],
    `/** The texel of the integration a pixel reads, and whether it could stand for the pixel. */
struct SpFreshAt{texel:vec2i,valid:bool,}
${
  integrate > 1
    ? `@group(0) @binding(${B.offsets}) var offsetsIn:texture_2d<u32>;
fn spFreshLast()->vec2i{return (vec2i(sp.size.xy)+vec2i(${integrate - 1}))/vec2i(${integrate})-vec2i(1);}
fn spFreshTile()->i32{return max(i32(sp.size.z)/${integrate},1);}
fn spFreshAt(at:vec2i)->SpFreshAt{
 let word=textureLoad(offsetsIn,at,0).r;
 let texel=downsampleBase(at,${integrate})+vec2i(i32(word&1u),i32((word>>1u)&1u));
 return SpFreshAt(clamp(texel,vec2i(0),spFreshLast()),(word&4u)!=0u);
}`
    : `fn spFreshLast()->vec2i{return vec2i(sp.size.xy)-vec2i(1);}
fn spFreshTile()->i32{return max(i32(sp.size.z),1);}
fn spFreshAt(at:vec2i)->SpFreshAt{return SpFreshAt(at,true);}`
}`,
  )

/** The lowest and the highest light and rough specular of the eight texels a probe's spacing round the texel `at` of the integration
 *  (`spFreshTile`, the probes' tile in its texels; held in its texels: the ones past its edge are the edge's) and of the pixel's own `light`
 *  and `rough`, as the integration left them; a texel that read no probe holds no light of the probes and is passed, as one whose light
 *  they only estimated (its noise below zero: no probe on its plane). A probe's light is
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
  let read=spFreshOf(near);
  if(read.light.a<=0.0||read.noise<0.0){continue;}
  low=min(low,read.light.rgb);
  high=max(high,read.light.rgb);
  lowRough=min(lowRough,read.rough);
  highRough=max(highRough,read.rough);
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

/** The pre-blur's taps, the images under which the wide one shows, the weight it leans on, its box
 *  and its floors (`SP_PRE_BLUR`), and what it gives. */
const SP_PRE_BLUR_TERMS = `/** The taps of the box's pre-blur and of the value's, where the history is cut. */
const SP_PRE_TAPS:u32=8u;
const SP_WIDE_TAPS:u32=16u;
/** The images under which a history near what moves shows the wide pre-blur. */
const SP_WIDE_BELOW:f32=2.0;
/** The weight a pre-blur holds at the least (the pixel's own one and a neighbour's) for the pass to lean on it; the half-width of its box, in
 *  deviations of its mean; the least deviation, a share of its light. */
const SP_PRE_SUPPORT:f32=2.0;
const SP_PRE_BOX:f32=2.0;
const SP_PRE_FLOOR:f32=0.0625;
/** The least deviation of the pre-blurred occlusion, of its amount and its direction's components. */
const SP_PRE_OCCLUSION_FLOOR:f32=0.03125;
struct SpPreBlurred{light:vec3f,rough:vec3f,back:vec3f,deviation:vec3f,roughDeviation:vec3f,occlusion:vec4f,occlusionDeviation:vec4f,support:f32,}
`

/** The pre-blur round a pixel (`SP_PRE_BLUR`), reading the integration's texels at its reduction
 *  `integrate`. */
const spPreBlurFn = (integrate: number) =>
  `fn spPreBlur(at:vec2i,s:SpSurface,own:SpFresh,ownOcclusion:vec4f,occluded:bool,stop:vec2f,radius:f32,taps:u32,turn:f32)->SpPreBlurred{
 var light=own.light.rgb;
 var light2=light*light;
 var rough=own.rough;
 var rough2=rough*rough;
 var back=own.back;
 var occlusion=select(vec4f(0.0),ownOcclusion,occluded);
 var occlusion2=occlusion*occlusion;
 var sum=1.0;
 var squares=1.0;
 let depth=spDepthOf(s.P);
 for(var k=0u;k<taps;k++){
  let a=6.2831853*(f32(k)*0.618034+turn);
  let q=clamp(at+vec2i(round(vec2f(cos(a),sin(a))*radius*sqrt((f32(k)+0.5)/f32(taps)))),vec2i(0),vec2i(sp.size.xy)-vec2i(1));
  if(all(q==at)){continue;}
  let other=spSurfaceAt(vec2u(q));
  if(!other.lit||other.foliage!=s.foliage){continue;}
  var w=edgeWeight(SP_PLANE_SCALE,abs(dot(other.P-s.P,s.N))/depth,1.0-saturate(fastAcos(saturate(dot(other.N,s.N)))));
  var o=vec4f(0.0);
  if(occluded){
   o=spOcclusionTexel(q/vec2i(i32(SP_OCCLUSION_DOWNSAMPLE)));
   // The pixel's own side of an occluder's edge: a neighbour whose occlusion lies off the pixel's neighbourhood weighs as it lies off.
   if(stop.y>0.0){
    let apart=(o.w-stop.x)/stop.y;
    w*=exp2(-apart*apart);
   }
  }
  if(w<SP_OCCLUSION_MIN_WEIGHT){continue;}
  let read=spFreshOf(clamp(q/vec2i(${integrate}),vec2i(0),spFreshLast()));
  if(read.light.a<=0.0||read.noise<0.0){continue;}
  light+=w*read.light.rgb;
  light2+=w*read.light.rgb*read.light.rgb;
  rough+=w*read.rough;
  rough2+=w*read.rough*read.rough;
  back+=w*read.back;
  occlusion+=w*o;
  occlusion2+=w*o*o;
  sum+=w;
  squares+=w*w;
 }
 let mean=light/sum;
 let meanRough=rough/sum;
 let meanOcclusion=occlusion/sum;
 let samples=squares/(sum*sum);
 return SpPreBlurred(mean,meanRough,back/sum,sqrt(max(light2/sum-mean*mean,vec3f(0.0))*samples),sqrt(max(rough2/sum-meanRough*meanRough,vec3f(0.0))*samples),meanOcclusion,sqrt(max(occlusion2/sum-meanOcclusion*meanOcclusion,vec4f(0.0))*samples),sum);
}`

/** THE PRE-BLUR of the fresh light and occlusion near what moves (`spPreBlur`): the light, rough specular and back the integration left
 *  the pixel (`own`, weighing one) and its occlusion (`ownOcclusion`, where `occluded`), and those of `taps` pixels round it on a spiral of
 *  radius `radius` turned by the pixel's noise of the image (`turn`; their occlusion texel the pixel's cell's), each pixel weighed by how
 *  far it lies on the pixel's surface `s` (the occlusion's neighbourhood's edge weight: its distance to the pixel's plane over the depth,
 *  its normal's angle) and, where `stop` holds a deviation, by how far its occlusion's amount lies from the stop's mean in that deviation
 *  (a bell, either way: the pixel's own side of an occluder's edge); another kind, no lit surface, a weight under `SP_OCCLUSION_MIN_WEIGHT`,
 *  no reading or a light the probes only estimated give nothing: their weighed means, the deviation of each mean (each channel's deviation over the root of the samples'
 *  effective count), and the weight they hold (`support`). The temporal pass asks two: the box's, eight pixels over a quarter of a probe
 *  tile, which it holds the history to (over half a tile the disc reached the live wheel's darkness from its earlier place, widened the
 *  box and kept a soft lobe of it); and the value's where the history is cut, sixteen over a wider disc. One image's draw of a probe or its
 *  probes' noise is a ninth of itself in the first, a seventeenth in the second: where the raw short history showed as blotches a probe
 *  tile wide and the history kept at a half showed the wheels' earlier places. */
const SP_PRE_BLUR = (integrate: number) => SP_PRE_BLUR_TERMS + spPreBlurFn(integrate)

/** What the integration left of a pixel at its texel \`texel\` (\`spFreshOf\`), the four words of its one texel (\`SCREEN_PROBE_FORMATS.integrated\`):
 *  its light, then the share of it that moves and the relative deviation of the four probes it read (\`noise\`) as half floats, then its rough
 *  specular and its back; with the range of the fresh light round it (\`spLightRange\`), the hold to it (\`spLightHeld\`) and its pre-blur near
 *  what moves (\`spPreBlur\`). */
const spFresh = (integrate: number) =>
  wgslBlock(
    `spFresh(${integrate})`,
    [spFreshAt(integrate), unpackLight, edgeWeight, fastAcos],
    `@group(0) @binding(${B.integrated}) var integratedIn:texture_2d<u32>;
struct SpFresh{light:vec4f,rough:vec3f,back:vec3f,noise:f32,}
fn spFreshOf(texel:vec2i)->SpFresh{
 let words=textureLoad(integratedIn,texel,0);
 let share=unpack2x16float(words.y);
 return SpFresh(vec4f(unpackLight(words.x),share.x),unpackLight(words.z),unpackLight(words.w),share.y);
}
${SP_LIGHT_RANGE}
${SP_PRE_BLUR(integrate)}`,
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

/** The temporal kernel's head: its targets, its pixel and its surface (one that is no lit surface
 *  written and left), the occlusion's texel and the light the integration left. */
const spTemporalHead = (gi: boolean) =>
  `@group(0) @binding(${B.historyOut}) var historyOut:texture_storage_2d<${F.history},write>;
@group(0) @binding(${B.shadingOut}) var shadingOut:texture_storage_2d<${F.shading},write>;
@group(0) @binding(${B.keptDepthOut}) var keptDepthOut:texture_storage_2d<${F.keptDepth},write>;
@group(0) @binding(${B.shortOut}) var shortOut:texture_storage_2d<${F.short},write>;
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
  textureStore(shortOut,at,vec4u(0u));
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
 let integrated=spFreshOf(fresh.texel);
 // A light the probes only estimated, no probe standing on the pixel's plane (its noise below zero, \`SpPicked.estimated\`): shown where
 // the pixel holds no history, never black; where it holds one, no measure of the light — no change past its noise, no box nor hold
 // near a mover, the history leaning on it as on no reading.
 let estimated=integrated.noise<0.0;
 let freshLight=integrated.light;
 let freshRough=integrated.rough;
 let freshBack=integrated.back;
 // @cut fresh keep: if(freshLight.x+freshLight.w+freshRough.y+freshBack.z+f32(pick.cell.x+pick.moved.y)+select(0.0,1.0,fresh.valid)+dither+longest<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}
`

/** The temporal kernel's history: reprojected, the occlusion's where its occluders cast it, the
 *  counts it keeps and how far and how fast the pixel's light changed. */
const SP_TEMPORAL_KEPT = ` let h=spReproject(id.xy,s.P,s.N,s.foliage,noise);
 let kept=spKeptOf(h);
 // @cut reproject keep: if(kept.light.x+kept.rough.y+kept.back.z+kept.occlusion.w+kept.held+h.weights.y<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}
 // The occlusion's history where its occluders cast it in the last image (\`spShadeOf\`).
 let shade=spShadeOf(id.xy,s,noise,pick.cell,h,kept,occluded&&spFlag(SP_FLAG_OCCLUSION_TEMPORAL));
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
 // The light's change against its short memory (\`spLightChanged\`), a cut beside the fast update's, and the memory this image leaves.
 let freshLuminance=luminance(freshLight.rgb);
 var changed=SpChanged(0.0,1.0,0.0,0.0,vec2f(min(freshLuminance,SP_SHORT_MOST),select(max(integrated.noise,SP_NOISE_LEAST),0.0,estimated)));
 // Near what moves (\`near\`), and the count the history keeps without the fast update's cut, which the pre-blur's box takes over there.
 var near=false;
 var framesFree=0.0;
 if(kept.held>0.0){
  let before=spHistoryKept(h);
  fast=spFastAmount(abs(freshLight.a));
  amount=fast;
  fast=max(fast,min(before.y,sp.motion.z));
  changed=spLightChanged(luminance(kept.light),kept.memory,freshLuminance,integrated.noise,freshLight.a>0.0&&fresh.valid&&!estimated,sp.motion.z>0.0);
  holds=round(before.w);
  // NEAR WHAT MOVES — the fast update running, the images the light is held after it, or a change of the light past its noise — the
  // fresh light and occlusion are pre-blurred (\`spPreBlur\`) and the history held to their box in the blend: the fast update's cut gives
  // way to that, and is the floor only where the pre-blur finds no neighbour on the pixel's surface.
  near=(fast>0.0||holds>=1.0||changed.cut>0.0)&&freshLight.a>0.0&&fresh.valid&&!estimated;
  // The change's cut where it cuts further, with the fast update's or without it.
  framesFree=min(before.x+1.0,longest);
  frames=min(framesFree,(1.0-fast)*longest);
  frames=min(frames,max(frames*(1.0-changed.cut),(1.0-sp.motion.z)*longest));
  framesFree=min(framesFree,max(framesFree*(1.0-changed.cut),(1.0-sp.motion.z)*longest));
  occlusionFrames=select(frames,min(before.z+1.0,longest),clamps);
  if(shade.images>=0.0){occlusionFrames=select(select(frames,min(shade.images,longest),clamps),0.0,shade.images==0.0);}
 }
 // THE LIGHT HELD AFTER WHAT MOVED: for the images after the fast update last ran that a history it cut to one image takes to settle
 // (\`spYoungSettled\` less one, counted down in the frames word whatever the hold does), the history is held to the fresh light round the
 // pixel, its count cut by how far that moved it — the darkness a passing car left is let go once the fresh light no longer holds it, where
 // it was kept at a young history's share, 2 / (n + 1) after n images. While the fast update runs its own law holds the history; a pixel it
 // never reached, or left longer ago than that, is not touched; one the pre-blur holds is held to its box instead (\`clamped\`, in the blend).
 // @cut history keep: if(frames+framesFree+amount+fast+holds+changed.twice+changed.scale+changed.once+changed.memory.y+select(0.0,1.0,near)<-1e30){textureStore(keptDepthOut,at,vec4f(1.0));}`

/** The temporal kernel's pixel: its fresh light and occlusion, its reprojected history and how fast its light moves. */
const spTemporalPixel = (gi: boolean) => spTemporalHead(gi) + SP_TEMPORAL_KEPT

/** The temporal kernel's light, rough specular, back and occlusion as the pixel's own, before the blend with the history. */
const spTemporalOwn = ` let reading=freshLight.a>0.0&&fresh.valid;
 // The light is trusted where it was read and an occlusion texel could stand for the pixel; measured where the probes did not only
 // estimate it (\`estimated\`), which the history leans on as on no reading.
 let trusted=reading&&pick.valid;
 let measured=trusted&&!estimated;
 var light=freshLight.rgb;
 var rough=freshRough;
 var back=freshBack;
 // The history keeps the occlusion as the search found it: the strength a pixel with backface diffuse light takes it at is the lighting's.
 var occlusion=select(vec4f(0.0,0.0,1.0,1.0),spOcclusionTexel(pick.cell),occluded);`

/** The temporal kernel up to the blend: the pixel's fresh light and occlusion, its reprojected history, how far its light changed and how
 *  fast it moves. */
const spTemporalFresh = (gi: boolean) => [spTemporalPixel(gi), spTemporalOwn].join('\n')

/** The temporal kernel's blend up to the hold: the occlusion's neighbourhood, the pre-blur near
 *  what moves and the light's history taken by its change (`spLightChanged`). */
const spTemporalTaken = (bentNormal: boolean, gi: boolean) =>
  `${
    gi ? ' var gathered=select(vec3f(0.0),textureLoad(giNew,pick.cell).rgb,occluded);\n' : ''
  } // The occlusion's neighbourhood this image: the box the clamp holds a history to, and what the young history's filter holds a young pixel's
 // neighbours to — taken where the clamp holds a history, and wherever the occlusion searched is young, a pixel with no history first of all,
 // whose one sample is all it holds. Its mean and its deviation are kept beside the counts.
 let hooded=(clamps&&kept.held>0.0)||(occluded&&spFlag(SP_FLAG_YOUNG_HISTORY)&&occlusionFrames<spYoungSettled());
 var hood=array<vec4f,2>(vec4f(0.0),vec4f(0.0));
 if(hooded){hood=spOcclusionHood(pick,local,s);}
 if(kept.held>0.0){
  // THE BOX'S PRE-BLUR near what moves (\`spPreBlur\`): a quarter of a probe tile, its neighbours weighed on the pixel's side of an
  // occluder's edge too — their occlusion against the mean and the deviation of the pixel's 3 × 3 (a thirty-second at least), so that the
  // box of a road pixel a wheel's darkness just left is the road's, not half the live darkness eight pixels away. Where it holds, the
  // fast update's cut gives way to its box, and the fresh light is its mean: the history accumulates it.
  let stop=select(vec2f(0.0),vec2f(hood[0].w,max(hood[1].w,SP_PRE_OCCLUSION_FLOOR)),hooded);
  let ownOcclusion=occlusion;
  var pre=SpPreBlurred(vec3f(0.0),vec3f(0.0),vec3f(0.0),vec3f(0.0),vec3f(0.0),vec4f(0.0),vec4f(0.0),0.0);
  if(near){pre=spPreBlur(at,s,integrated,ownOcclusion,occluded,stop,0.25*f32(sp.size.z),SP_PRE_TAPS,dither);}
  let blurred=pre.support>=SP_PRE_SUPPORT;
  if(blurred){
   frames=framesFree;
   occlusionFrames=select(frames,occlusionFrames,clamps);
   light=pre.light;
   rough=pre.rough;
   back=pre.back;
  }
  let clamped=fast<=0.0&&holds>=1.0&&!blurred&&!estimated;
  // The light's history taken by its change (\`spLightChanged\`): toward this image's light at the last image's luminance, then this
  // image's light; as it was where its light did not change past its noise; then held to the pre-blur's box near what moves, or to the
  // fresh light round it after a mover where no pre-blur holds.
  let toward=select(changed.scale,kept.memory.x/max(luminance(light),1e-6),blurred);
  var history=mix(mix(kept.light,light*toward,changed.twice),light,changed.once);
  var historyRough=mix(mix(kept.rough,rough*toward,changed.twice),rough,changed.once);
  let historyBack=mix(mix(kept.back,back*toward,changed.twice),back,changed.once);
  var historyOcclusion=${bentNormal ? 'shade.occlusion' : 'vec4f(0.0,0.0,1.0,shade.occlusion.w)'};
`

/** The temporal kernel's history held: the light's to the pre-blur's box or, after a mover, to the
 *  fresh light round it, and the occlusion's to its own box. */
const SP_TEMPORAL_HELD = `  if(blurred){
   // THE BOX OF THE PRE-BLUR: the history of the light and of the rough specular held within the pre-blur's mean plus or minus twice its
   // deviation (\`SP_PRE_BOX\`; a sixteenth of the light at least, \`SP_PRE_FLOOR\`), each channel apart — a wheel's darkness of the last
   // image lies far outside the box of this image's road and goes at once, a history that agrees is kept with its images and smooths the
   // grain —, its images cut by how far it lay outside: none within half a box's half-width past its edge, all from a whole one.
   let reach=SP_PRE_BOX*max(pre.deviation,pre.light*SP_PRE_FLOOR)+vec3f(1e-6);
   let reachRough=SP_PRE_BOX*max(pre.roughDeviation,pre.rough*SP_PRE_FLOOR)+vec3f(1e-6);
   let boxed=clamp(history,pre.light-reach,pre.light+reach);
   let boxedRough=clamp(historyRough,pre.rough-reachRough,pre.rough+reachRough);
   let outside=max(abs(history-boxed)/reach,abs(historyRough-boxedRough)/reachRough);
   history=boxed;
   historyRough=boxedRough;
   frames=min(frames,max(frames*(1.0-saturate(2.0*max(outside.x,max(outside.y,outside.z))-1.0)),(1.0-sp.motion.z)*longest));
   // An occlusion that counts as the light (no clamp of its own) gives way with it.
   occlusionFrames=select(min(occlusionFrames,frames),occlusionFrames,clamps);
  }
  if(clamped){
   let held=spLightHeld(history,historyRough,spLightRange(fresh.texel,freshLight.rgb,freshRough));
   history=held.light;
   historyRough=held.rough;
   frames*=1.0-held.cut;
   // An occlusion that counts as the light (no clamp of its own) gives way with it.
   occlusionFrames=select(min(occlusionFrames,frames),occlusionFrames,clamps);
  }
  if(clamps&&blurred){
   // Near what moves the occlusion's fresh sample is its pre-blur, and its history is held to the pre-blur's box (twice the deviation of
   // its mean, a thirty-second at least, each of the four numbers apart), its images cut by how far its amount lay outside, as the light's:
   // round a wheel's contact the 3 × 3 box's mean, or this image's few rays where it cut the history whole, showed as a dark speckle.
   occlusion=pre.occlusion;
   let reach=SP_PRE_BOX*max(pre.occlusionDeviation,vec4f(SP_PRE_OCCLUSION_FLOOR))+vec4f(1e-6);
   let boxed=clamp(historyOcclusion,pre.occlusion-reach,pre.occlusion+reach);
   let outside=abs(historyOcclusion.w-boxed.w)/reach.w;
   historyOcclusion=boxed;
   occlusionFrames=min(occlusionFrames,max(occlusionFrames*(1.0-saturate(2.0*outside-1.0)),(1.0-sp.motion.z)*longest));
  }else if(clamps){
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
`

/** The temporal kernel's blend from the hold: the value shown where the history is cut near what
 *  moves, the history mixed with the fresh light, and the words written. */
const spTemporalShown = (bentNormal: boolean, gi: boolean) =>
  `  // THE VALUE SHOWN WHERE THE HISTORY IS CUT near what moves: under two images, the light's or the occlusion's, the fresh sample is a wide
  // pre-blur instead — sixteen neighbours over a probe tile over the root of the images it keeps plus one (the tile at none, seven tenths
  // of it at one), the same weights and stop —, which brings one image's few rays to a settled pixel's noise; the box stays the narrow one,
  // which keeps no lobe of the live wheel. Over the quarter tile alone, the dark band under a moving body showed its grain at its edges.
  let cut=min(frames,select(frames,occlusionFrames,clamps));
  if(blurred&&cut<SP_WIDE_BELOW){
   let wide=spPreBlur(at,s,integrated,ownOcclusion,occluded,stop,f32(sp.size.z)/sqrt(cut+1.0),SP_WIDE_TAPS,fract(dither+0.5));
   if(wide.support>=SP_PRE_SUPPORT){
    if(frames<SP_WIDE_BELOW){
     light=wide.light;
     rough=wide.rough;
     back=wide.back;
    }
    if(clamps&&occlusionFrames<SP_WIDE_BELOW){occlusion=wide.occlusion;}
   }
  }
  let share=spShareOf(frames,longest,measured);
  light=mix(history,light,share);
  rough=mix(historyRough,rough,share);
  back=mix(historyBack,back,share);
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
 textureStore(shortOut,at,vec4u(select(pack2x16float(changed.memory),0u,noHistory),0u,0u,0u));
 let neighbourhood=select(0u,spDeviationOf(hood[1].w)|spHoodMeanOf(hood[0].w),hooded);
 // The hold starts again where the fast update runs, and counts down from it; it never outlasts its count.
 let hold=spHoldOf(select(holds-1.0,spYoungSettled()-1.0,fast>0.0));
 let code=spAsideOf(select(spFramesOf(frames,amount,occlusionFrames)|neighbourhood|hold,0u,noHistory));
${gi ? ' textureStore(giOut,at,vec4f(select(gathered,vec3f(0.0),noHistory),0.0));\n' : ''} textureStore(shadingOut,at,vec4u(spShadingPack(s.N,s.foliage),code,0u,0u));
 textureStore(keptDepthOut,at,vec4f(s.z,0.0,0.0,0.0));
 spMarkYoung(id.xy,code);
}`

/** The temporal kernel from the blend: the history taken by the change of its light, held after a mover and held by the occlusion's box,
 *  mixed with the fresh light and written, with the light's short memory. */
const spTemporalBlend = (bentNormal: boolean, gi: boolean) =>
  spTemporalTaken(bentNormal, gi) + SP_TEMPORAL_HELD + spTemporalShown(bentNormal, gi)

/**
 * THE TEMPORAL PASS: each pixel's irradiance, rough specular and back (what the integration of the probes left of it, `integratePassWgsl.ts`; where the integration is downsampled, what it
 * left at the texel the pixel's offset names, `spFreshAt`, no reading where no texel could stand for the pixel) and occlusion blended with
 * their history. The
 * history is where the pixel's surface was in the last image (`spReproject`: its four texels, bilinear, each kept only where
 * its own depth is the one the point is expected at and it has backface diffuse light as the pixel does). The frames it holds count up to `sp.counts.x`: a pixel's new light enters
 * at the engine's accumulation share (`accumulationShare`) of the frames held, so that a settled pixel averages as many images
 * as that and a pixel with no history takes the new light whole; where the new light is no reading (no probe weighed on the pixel,
 * `a` zero, or no occlusion texel could stand for the pixel) the history leans on four times the count, and a pixel with neither a
 * probe's reading nor a history keeps nothing (its occlusion is zero: the lighting takes the sky light's irradiance). A light the
 * probes only estimated (no probe on the pixel's plane, its noise below zero: `estimated`, `SpPicked.estimated`) is taken whole by a
 * pixel with no history — never black for being new on screen — and leaned on as no reading by one with a history, which it neither
 * cuts by a change nor holds to a box or a range: an estimate is no measure of the light. THE FAST UPDATE: the share of the pixel's light that moves (the
 * alpha the integration left, `sp.motion.y` its inverse fraction) raises the amount the history gives way by — a fifth of it for
 * nothing, up to `sp.motion.z` —, held at the most of the history's own, and cuts the frames it holds to what is left of it. After it,
 * for the images a history it cut to one image takes to settle (`spYoungSettled` less one, counted down in the frames word from the last
 * image it ran, `spHoldOf`, whatever the hold does), the history of the light and of the rough specular is held to the range of the eight
 * texels of the integration a probe's spacing round the pixel's (those that read a probe: `spLightRange`, over other probes, whose noise
 * spans a settled history's where the next texels share the pixel's probes' noise), its count cut by how far that moved it
 * (`spLightHeld`: none within half the range's width, all from a whole one). THE LIGHT THAT CHANGED, a cut beside it for a change no mover
 * explains: the history's light against the short memory beside it — the luminance the integration left the pixel the image before and
 * this image's — over the noise of what the pixel reads, the relative deviation of its four probes (`spLightChanged`, kept in
 * `SCREEN_PROBE_FORMATS.short`): where two images agree on a change past three noises the history is taken to this image's light at the
 * last image's luminance, where this image alone lies past six to this image's light, and the frames are cut as far where that cuts
 * more than the fast update. Removing the fast update's cut for it left the wheels' contacts behind the car at 'high', where the draw of
 * one probe makes the noise large and the darkness of a contact lay within it. NEAR WHAT MOVES — the fast update running, the images the
 * light is held after it, or that change — the fresh light and occlusion are pre-blurred (`spPreBlur`: the pixel and eight neighbours on
 * its surface over a quarter of a probe tile, on its side of an occluder's edge), the history accumulates the pre-blurred light and is held to its box (its mean plus or minus twice its deviation, a
 * sixteenth of the light at least), its images cut by how far it lay outside, in place of the fast update's cut and of the hold: kept at a
 * half, the history showed the wheels' earlier places under a moving body; given way wholly, the raw short history showed blotches a
 * probe tile wide behind it. Where that leaves the history under two images, the value shown is a wide pre-blur (sixteen neighbours over a
 * probe tile over the root of its images plus one), the box still the narrow one. The fast update's cut and the hold are the floor where the pre-blur finds no neighbour on the pixel's
 * surface. A pixel no moving light reached and no change past its noise is written bit for bit as before. The history's occlusion is read
 * where its occluders cast it in the last image (`spOccluderPast`): the surface's own texels where they stood still or moved with it, else
 * those the motion of this image's occluders against the surface names, with their own count. The history's occlusion, its amount and the direction of the open sky, is held within the mean of the
 * occlusion's three-by-three neighbourhood this image, plus or minus its deviation times `screenProbeOcclusionClampScale`, each of
 * the four numbers apart (no clamp where it is not above zero, or where the occlusion is not temporal): an occlusion that moved is
 * followed, not ghosted. How far the clamp moved it cuts its count, past a dead zone of the box's spread and a step of the word that a
 * still view's noise stays under; where a mover stands over or beside the pixel (the fast update at its most) past the step alone, so
 * that the darkness a wheel leaves on the still road under a moving body goes at the first image it is gone; where the pre-blur holds
 * (near what moves, as the light's) the occlusion's fresh sample is its pre-blur and its history is held to that box instead, its count cut
 * by how far it lay outside. So the occlusion keeps frames of its own, counted up to `sp.counts.x` as the light's are and, where that clamp holds it,
 * never cut by the fast update (`spShareOf` of each count, the same rule where the new sample is no reading): near a moving object the light's
 * history is cut to an image or two, its occlusion's is not; an occlusion kept in no history (`screenProbeOcclusionTemporal` off) counts as the
 * light does, so that a still view's raw search is shown as before and the young history's filter takes it where the light is cut. The pixel's normal with its kind, the frames its light now holds with the amount of fast
 * update and the frames its occlusion holds, the device depth it showed (whatever its surface) and its light's short memory are kept for the next image, its light, rough specular, back and occlusion in the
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
      SP_LIGHT_CHANGED,
      luminance,
      ...(gi ? [SP_KEPT_GI] : []),
      SP_TEMPORAL_HOODS(bentNormal),
      SP_KEPT,
      SP_OCCLUDER_PAST,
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
