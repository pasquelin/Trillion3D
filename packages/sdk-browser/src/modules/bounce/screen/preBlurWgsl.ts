import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { fastAcos } from '../../../../../math/src/wgsl/geometry.ts'
import { edgeWeight } from '../../../../../math/src/wgsl/youngHistory.ts'
import { downsampleBase } from '../../../../../math/src/wgsl/sampling.ts'
import { unpackLight } from '../../../gpu/core/smallFloatWgsl.ts'

/** Where a pixel finds what the integration left of it: its own texel where the integration is not downsampled (`integrate` one), else the one of the four round it
 *  that its offset names (`downsampleBase`, the same cell the offset was picked from in `stochasticWgsl.ts`, the offset past it, held to the integration's texels) and whether the four could stand for it.
 *  The offsets are a sampled texture at `offsets` of group 0: the integration's light, rough specular and back in one texel left the room, and the stage's four storage textures are
 *  the words it writes. */
const spFreshAt = (integrate: number, offsets: number) =>
  wgslBlock(
    `spFreshAt(${integrate}, ${offsets})`,
    integrate > 1 ? [downsampleBase] : [],
    `/** The texel of the integration a pixel reads, and whether it could stand for the pixel. */
struct SpFreshAt{texel:vec2i,valid:bool,}
${
  integrate > 1
    ? `@group(0) @binding(${offsets}) var offsetsIn:texture_2d<u32>;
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
/** The share of the young history's settled count a pre-blur stands for at the most where it starts a history. */
const SP_PRE_STANDS:f32=0.5;
struct SpPreBlurred{light:vec3f,rough:vec3f,back:vec3f,deviation:vec3f,roughDeviation:vec3f,occlusion:vec4f,occlusionDeviation:vec4f,support:f32,count:f32,}
/** THE WEIGHT A PRE-BLUR STARTS A HISTORY AT (\`spPreWeight\`), where a local cut left the pixel none or under two images (a surface a car
 *  uncovers, a history its box or a change cut): the samples it holds, the pixel's own and its neighbours' of this image on its surface —
 *  their effective count, (Σw)² / Σw² —, at most half the young history's settled count (\`spYoungSettled\`), one at the least. The history
 *  restarts from the pre-blur as from that many images and counts them (\`spCountOf\`): its first image shows a settled pixel's noise and it
 *  settles in a few, where it restarted from its one draw — the probes' noise of one image and of one pixel, half of it at the next, a third
 *  at the one after — and stayed young for eight. Half the settled count: one image's probes are in every one of its samples, which no
 *  neighbour averages, and the young history's filter still blends its neighbours' histories over it (a quarter of their weight). */
fn spPreWeight(pre:SpPreBlurred)->f32{return max(min(pre.count,SP_PRE_STANDS*spYoungSettled()),1.0);}
`

/** A pre-blur's tap, read from the workgroup's tile of occlusion cells where it lies in it (`spPreTap`). */
const SP_PRE_TAP = `/** The tap \`q\` of a pre-blur: whether it is a lit surface and of which kind, its point and normal, and, where the workgroup's tile of
 *  occlusion cells holds it (\`held\`: \`cells\` says the tile was filled, \`origin\` is its first cell, \`spCellOrigin\`), the word of its
 *  occlusion texel. A cell held is the tap's occlusion texel at any reduction, and at the image's size the tap's own pixel too
 *  (\`spOcclusionPixel\`): its surface is read from the tile there, the same numbers bit for bit, where each tap read three textures and
 *  unprojected its point; downsampled, a cell stands for one pixel of its block, and the tap's own surface is read. */
struct SpPreTap{lit:bool,foliage:bool,P:vec3f,N:vec3f,word:u32,held:bool,}
fn spPreTap(q:vec2i,origin:vec2i,cells:bool)->SpPreTap{
 let cell=q/vec2i(i32(SP_OCCLUSION_DOWNSAMPLE))-origin;
 var tap=SpPreTap(false,false,vec3f(0.0),vec3f(0.0),0u,cells&&all(cell>=vec2i(0))&&all(cell<vec2i(SP_TILE_SIDE)));
 if(tap.held){
  let c=spCellAt(cell);
  tap=SpPreTap(c.lit,c.foliage,c.P,c.N,c.word,true);
 }
 if(!tap.held||SP_OCCLUSION_DOWNSAMPLE>1u){
  let other=spSurfaceAt(vec2u(q));
  tap.lit=other.lit;
  tap.foliage=other.foliage;
  tap.P=other.P;
  tap.N=other.N;
 }
 return tap;
}`

/** The pre-blur round a pixel (`SP_PRE_BLUR`), reading the integration's texels at its reduction
 *  `integrate`. */
const spPreBlurFn = (integrate: number) =>
  `fn spPreBlur(at:vec2i,s:SpSurface,own:SpFresh,ownOcclusion:vec4f,occluded:bool,stop:vec2f,radius:f32,taps:u32,turn:f32,cells:bool)->SpPreBlurred{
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
 let origin=spCellOrigin(vec2u(at));
 for(var k=0u;k<taps;k++){
  let a=6.2831853*(f32(k)*0.618034+turn);
  let q=clamp(at+vec2i(round(vec2f(cos(a),sin(a))*radius*sqrt((f32(k)+0.5)/f32(taps)))),vec2i(0),vec2i(sp.size.xy)-vec2i(1));
  if(all(q==at)){continue;}
  let other=spPreTap(q,origin,cells);
  if(!other.lit||other.foliage!=s.foliage){continue;}
  var w=edgeWeight(SP_PLANE_SCALE,abs(dot(other.P-s.P,s.N))/depth,1.0-saturate(fastAcos(saturate(dot(other.N,s.N)))));
  var o=vec4f(0.0);
  if(occluded){
   if(other.held){o=spOcclusionOfWord(other.word);}
   else{o=spOcclusionTexel(q/vec2i(i32(SP_OCCLUSION_DOWNSAMPLE)));}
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
 return SpPreBlurred(mean,meanRough,back/sum,sqrt(max(light2/sum-mean*mean,vec3f(0.0))*samples),sqrt(max(rough2/sum-meanRough*meanRough,vec3f(0.0))*samples),meanOcclusion,sqrt(max(occlusion2/sum-meanOcclusion*meanOcclusion,vec4f(0.0))*samples),sum,1.0/samples);
}`

/** THE PRE-BLUR of the fresh light and occlusion near what moves (`spPreBlur`): the light, rough specular and back the integration left
 *  the pixel (`own`, weighing one) and its occlusion (`ownOcclusion`, where `occluded`), and those of `taps` pixels round it on a spiral of
 *  radius `radius` turned by the pixel's noise of the image (`turn`; their occlusion texel the pixel's cell's; each read from the workgroup's
 *  tile of occlusion cells where `cells` says it was filled and the tap lies in it, `spPreTap`), each pixel weighed by how
 *  far it lies on the pixel's surface `s` (the occlusion's neighbourhood's edge weight: its distance to the pixel's plane over the depth,
 *  its normal's angle) and, where `stop` holds a deviation, by how far its occlusion's amount lies from the stop's mean in that deviation
 *  (a bell, either way: the pixel's own side of an occluder's edge); another kind, no lit surface, a weight under `SP_OCCLUSION_MIN_WEIGHT`,
 *  no reading or a light the probes only estimated give nothing: their weighed means, the deviation of each mean (each channel's deviation over the root of the samples'
 *  effective count), the weight they hold (`support`) and that effective count (`count`, `spPreWeight`). The temporal pass asks two: the box's, eight pixels over a quarter of a probe
 *  tile, which it holds the history to (over half a tile the disc reached the live wheel's darkness from its earlier place, widened the
 *  box and kept a soft lobe of it); and the value's where the history is cut or none is held, sixteen over a wider disc. One image's draw of a probe or its
 *  probes' noise is a ninth of itself in the first, a seventeenth in the second: where the raw short history showed as blotches a probe
 *  tile wide and the history kept at a half showed the wheels' earlier places. */
const SP_PRE_BLUR = (integrate: number) =>
  [SP_PRE_BLUR_TERMS, SP_PRE_TAP, spPreBlurFn(integrate)].join('\n')

/** What the integration left of a pixel at its texel \`texel\` (\`spFreshOf\`), the four words of its one texel (\`SCREEN_PROBE_FORMATS.integrated\`,
 *  at `integrated` of group 0; the offsets of a downsampled integration at `offsets`): its light, then the share of it that moves and the relative deviation of the four probes it read (\`noise\`) as half floats, then its rough
 *  specular and its back; with the range of the fresh light round it (\`spLightRange\`), the hold to it (\`spLightHeld\`) and its pre-blur near
 *  what moves (\`spPreBlur\`). */
export const spFresh = (integrate: number, integrated: number, offsets: number) =>
  wgslBlock(
    `spFresh(${integrate}, ${integrated}, ${offsets})`,
    [spFreshAt(integrate, offsets), unpackLight, edgeWeight, fastAcos],
    `@group(0) @binding(${integrated}) var integratedIn:texture_2d<u32>;
struct SpFresh{light:vec4f,rough:vec3f,back:vec3f,noise:f32,}
fn spFreshOf(texel:vec2i)->SpFresh{
 let words=textureLoad(integratedIn,texel,0);
 let share=unpack2x16float(words.y);
 return SpFresh(vec4f(unpackLight(words.x),share.x),unpackLight(words.z),unpackLight(words.w),share.y);
}
${SP_LIGHT_RANGE}
${SP_PRE_BLUR(integrate)}`,
  )
