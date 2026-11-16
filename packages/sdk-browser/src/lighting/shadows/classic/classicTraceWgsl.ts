import { type WgslDecl, wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { perspectiveDivide } from '../../../../../math/src/wgsl/projection.ts'
import { NO_INDEX } from '../../../../../math/src/wgsl/constants.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_UNIT_PER_CM } from '../pagedShadow/constants.ts'
import { pagedShadowTraceRayWgsl } from '../pagedShadow/trace/traceRayWgsl.ts'
import { CLASSIC_PCF_WGSL } from './pcfWgsl.ts'
import {
  BIAS_FACTOR_MAX,
  CLASSIC_BIAS_BITS,
  CLASSIC_SHARPEN_BITS,
  CLASSIC_SUN_SLOTS,
} from './classicView.ts'

/** The constants of the classic trace and the taps of the disc. */
const classicConstantsText = () => `
const CLASSIC_UNIT_PER_CM:f32=${PAGED_SHADOW_UNIT_PER_CM};
const CLASSIC_SUN_SLOTS:u32=${CLASSIC_SUN_SLOTS}u;
const CLASSIC_MAX_CASCADES:u32=10u;
var<private> CLASSIC_DISC=array<vec2f,29>(${DISC});`

/** The depth of a map at a point, the filter over it and its biases. */
const classicFilterText =
  () => `/** The stored depth at a point (\`uv\`) of map \`h\` at \`mip\`: (1, depth) where a page holds it, (0, 0) where none does. */
fn classicDepthAt(h:PagedShadowHandle,clipmap:bool,mip:u32,uv:vec2f)->vec2f{
 var ray:PagedShadowRay;
 ray.clipmap=clipmap;
 ray.mip=mip;
 ray.pages.map=NO_INDEX;
 let t=pagedShadowRayTexel(&ray,h,uv);
 if(!t.valid){return vec2f(0.0,0.0);}
 return vec2f(1.0,pagedShadowClipmapTexelDepth(t,pagedShadowPoolDepth(t.poolTexel)));
}
/** The share of the 5 by 5 window around \`uv\` of map \`h\` at \`mip\` that the receiver at map depth \`receiver\` sees the light through, the ramp of \`ramp\` map-depth units, sharpened by the light's factor \`sharpen\` then corrected for the filter's blur (\`classicShaped\`). A texel no page holds lets the light through. */
fn classicFiltered(h:PagedShadowHandle,clipmap:bool,mip:u32,uv:vec2f,receiver:f32,transitionScale:f32,sharpen:f32)->f32{
 let size=f32(pagedShadowTexelsAtLevel(mip));
 let position=uv*size-0.5;
 let fraction=fract(position);
 let first=floor(position)-2.0;
 var values:array<f32,36>;
 for(var y=0u;y<6u;y++){
  for(var x=0u;x<6u;x++){
   let at=(first+vec2f(f32(x),f32(y))+0.5)/size;
   let stored=classicDepthAt(h,clipmap,mip,at);
   values[y*6u+x]=select(1.0,classicTransitionVisibility(stored.y,receiver,transitionScale),stored.x>0.5);
  }
 }
 return classicShaped(classicPcf5x5(fraction,values),sharpen);
}
/** The transition scale of a ramp \`ramp\` long, in distance, in a map whose depth moves \`depthPerDistance\` a unit of distance: the inverse of the ramp's depth, the depth difference a texel's visibility falls over (\`classicTransitionVisibility\`). The ramp is held to 0.01 mm, so the inverse is never infinite. */
fn classicRampScale(ramp:f32,depthPerDistance:f32)->f32{
 return 1.0/(max(ramp,0.00001)*depthPerDistance);
}
fn classicAccumulated(exponent:f32,index:u32,count:u32)->f32{
 if(index==0u){return 0.0;}
 var current=1.0;var taken=0.0;var total=0.0;
 for(var i=0u;i<count;i++){
  if(i<index){taken+=current;}
  total+=current;
  current*=exponent;
 }
 return taken/total;
}
/** The light's own factors on the constant bias (x) and the slope bias (y), and the sharpening of its filter (z), unpacked from the word the source's size gives way to in a classic view (\`classicBiasWord\`). */
fn classicUserBias(light:PagedShadowProjectionLight)->vec3f{
 let w=light.sourceWord;
 let biases=vec2f(f32(w&${2 ** CLASSIC_BIAS_BITS - 1}u),f32(w>>${CLASSIC_BIAS_BITS + CLASSIC_SHARPEN_BITS}u))*(${BIAS_FACTOR_MAX}.0/${2 ** CLASSIC_BIAS_BITS - 1}.0);
 return vec3f(biases,f32((w>>${CLASSIC_BIAS_BITS}u)&${2 ** CLASSIC_SHARPEN_BITS - 1}u)/${2 ** CLASSIC_SHARPEN_BITS - 1}.0);
}`

/** The shadow of a sun, by the cascades of the view. */
const classicSunText =
  () => `/** The shadow of the sun \`light\` (the cascades of the view's words) at the receiver \`P\`: lit where it has none. Biases and ramp in distance, as \`classicBias.ts\` has them. */
fn classicSun(light:PagedShadowProjectionLight,P:vec3f,n:vec3f,axis:vec3f)->f32{
 if(pagedShadowView.isOrtho!=0u){return 1.0;}
 var slot=CLASSIC_SUN_SLOTS;
 for(var i=0u;i<CLASSIC_SUN_SLOTS;i++){
  if(i32(pagedShadowView.classic[2u*i+1u].x)==light.mapId){slot=i;break;}
 }
 if(slot==CLASSIC_SUN_SLOTS){return 1.0;}
 let sun=pagedShadowView.classic[2u*slot];
 let bias=pagedShadowView.classic[16];
 let near=pagedShadowView.classic[19].x;
 let user=classicUserBias(light);
 let count=min(u32(sun.w),CLASSIC_MAX_CASCADES);
 let depth=dot(pagedShadowView.viewForward,P-pagedShadowView.shiftedEye);
 let tanX=1.0/pagedShadowView.viewToClip[0][0];
 let tanY=1.0/pagedShadowView.viewToClip[1][1];
 let nol=saturate(dot(n,axis));
 let base=pagedShadowHandleFromId(u32(light.mapId));
 var visible=1.0;
 for(var k=0u;k<count;k++){
  let low=near+classicAccumulated(sun.y,k,count)*(sun.x-near);
  let split=near+classicAccumulated(sun.y,k+1u,count)*(sun.x-near);
  let fade=(split-low)*sun.z;
  let last=k+1u==count;
  let high=select(split+fade,split,last);
  let plane=select(split,split-fade,last);
  if(depth<low){break;}
  if(depth>=high){continue;}
  // The sphere that bounds the cascade's slice of the view.
  let span=high-low;
  let farDiagonal=(tanX*high)*(tanX*high)+(tanY*high)*(tanY*high);
  let nearDiagonal=(tanX*low)*(tanX*low)+(tanY*low)*(tanY*low);
  let centre=clamp(high-((nearDiagonal-farDiagonal)/(2.0*span)+span*0.5),low,high);
  let radius=max(sqrt(max(farDiagonal+(high-centre)*(high-centre),nearDiagonal+(centre-low)*(centre-low))),CLASSIC_UNIT_PER_CM);
  // The cascade's own map: one past the clipmap's levels for each cascade, the order the cascades are made in.
  let h=pagedShadowHandleOffset(base,pagedShadowProjectionOf(base).levelsLeft+i32(k));
  var placed:PagedShadowLightMap;
  pagedShadowLightMapOn(&placed,h,P);
  // The ramp is the setting's times a texel of the sphere (the depth bias itself is the casters', taken off their depth where they are drawn, atlas/drawBias.ts).
  let ramp=bias.x*(radius/bias.w)*user.x;
  let transition=classicReceiverTransitionScale(classicRampScale(ramp,pagedShadowMapDepthScale(placed)),bias.z,nol);
  let shadow=classicFiltered(h,true,0u,placed.mapPoint.xy,placed.mapPoint.z,transition,user.z);
  visible=min(visible,mix(1.0,shadow,classicCascadeBlend(depth,plane,high-plane)));
 }
 return classicFadedOut(visible,depth,pagedShadowView.classic[2u*slot+1u].zw);
}`

/** The finest resident mip of a map at a point and a tap of it. */
const classicResidentText =
  () => `/** The finest mip of map \`h\` a page of which is resident at \`uv\`, from the map's own finest. */
fn classicResidentMip(h:PagedShadowHandle,finest:u32,uv:vec2f)->u32{
 var mip=finest;
 for(;mip<PAGED_SHADOW_MIPS-1u;mip++){
  if(classicDepthAt(h,false,mip,uv).x>0.5){break;}
 }
 return mip;
}
/** One tap of a point light's disc: the 2 by 2 texels around \`uv\` of map \`h\`, each lit where it holds nothing nearer the light than \`compare\`, weighed as the hardware's comparison filter weighs them. */
fn classicTap(h:PagedShadowHandle,mip:u32,uv:vec2f,compare:f32)->f32{
 let size=f32(pagedShadowTexelsAtLevel(mip));
 let position=uv*size-0.5;
 let fraction=fract(position);
 let first=floor(position);
 var lit=0.0;
 for(var y=0u;y<2u;y++){
  for(var x=0u;x<2u;x++){
   let stored=classicDepthAt(h,false,mip,(first+vec2f(f32(x),f32(y))+0.5)/size);
   let weight=select(1.0-fraction.x,fraction.x,x==1u)*select(1.0-fraction.y,fraction.y,y==1u);
   lit+=weight*select(1.0,select(1.0,0.0,stored.y>compare),stored.x>0.5);
  }
 }
 return lit;
}`

/** The shadow of a point light. */
const classicPointText =
  () => `/** The shadow of the point light \`light\` at the receiver \`P\`: the 29 taps of the reference's disc (\`ShadowProjectionCommon.ush:89-120,222-235\`) around the direction, each compared with the receiver's depth moved toward the light by the bias its tap's radius scales. */
fn classicPoint(light:PagedShadowProjectionLight,P:vec3f,n:vec3f,axis:vec3f,dist:f32)->f32{
 let params=pagedShadowView.classic[17];
 let user=classicUserBias(light);
 let rel=P-light.shiftedPosition;
 let h=pagedShadowHandleOffset(pagedShadowHandleFromId(u32(light.mapId)),i32(pagedShadowCubeFace(rel)));
 var placed:PagedShadowLightMap;
 pagedShadowLightMapOn(&placed,h,P);
 let pd=pagedShadowProjectionOf(h);
 let ndc=perspectiveDivide(placed.mapPoint);
 let mip=classicResidentMip(h,pd.finestMip,ndc.xy);
 let texels=f32(pagedShadowTexelsAtLevel(mip));
 let nol=saturate(dot(n,axis));
 let zAlong=max(abs(rel.x),max(abs(rel.y),abs(rel.z)));
 // The bias in the reference's depth, over the distance along the face's axis, brought back to a shift toward the light.
 let depthBias=params.x*512.0/texels*2.0*user.x;
 let numerator=depthBias+(1.0-nol)*depthBias*params.y*user.y;
 let near=0.1*CLASSIC_UNIT_PER_CM;
 let projection=near*light.radius/max(light.radius-near,near);
 let perDistance=pagedShadowDepthPerDistance(pd,dist*dist);
 let direction=normalize(rel);
 let side=normalize(cross(direction,vec3f(0.0,0.0,1.0)));
 let up=cross(side,direction);
 var sum=0.0;
 for(var i=0u;i<29u;i++){
  let tap=CLASSIC_DISC[i];
  let shift=zAlong*numerator*length(tap)/(projection+numerator*length(tap)*zAlong);
  let around=normalize(direction+(side*tap.x+up*tap.y)/texels);
  var there:PagedShadowLightMap;
  let faceHere=pagedShadowHandleOffset(pagedShadowHandleFromId(u32(light.mapId)),i32(pagedShadowCubeFace(around)));
  pagedShadowLightMapOn(&there,faceHere,light.shiftedPosition+around*dist);
  let at=perspectiveDivide(there.mapPoint);
  sum+=classicTap(faceHere,mip,at.xy,ndc.z+shift*perDistance);
 }
 return classicShaped(sum/29.0,user.z);
}`

/** The shadow of a spot light, and the dispatch by the light's kind. */
const classicSpotText =
  () => `/** The shadow of the spot light \`light\` at the receiver \`P\`, \`dist\` from it: the 5 by 5 window of its map's finest resident mip. */
fn classicSpot(light:PagedShadowProjectionLight,P:vec3f,n:vec3f,axis:vec3f,dist:f32)->f32{
 let params=pagedShadowView.classic[18];
 let user=classicUserBias(light);
 let h=pagedShadowHandleFromId(u32(light.mapId));
 var placed:PagedShadowLightMap;
 pagedShadowLightMapOn(&placed,h,P);
 let pd=pagedShadowProjectionOf(h);
 let ndc=perspectiveDivide(placed.mapPoint);
 let mip=classicResidentMip(h,pd.finestMip,ndc.xy);
 let nol=saturate(dot(n,axis));
 let perDistance=pagedShadowDepthPerDistance(pd,dist*dist);
 let near=0.1*CLASSIC_UNIT_PER_CM;
 // The ramp is the reference's, over the spot's depth range (its range less the near plane); the depth bias is the casters' (atlas/drawBias.ts).
 let ramp=(light.radius-near)*2.0*user.x/max(params.z,0.0001);
 let transition=classicReceiverTransitionScale(classicRampScale(ramp,perDistance),params.w,nol);
 return classicFiltered(h,false,mip,ndc.xy,ndc.z,transition,user.z);
}
/** The classic shadow of a light at a receiver, 1 where it is lit, each kind's filter sharpened by the light's own factor before it is squared (\`classicShaped\`). */
fn pagedShadowClassicShadow(light:PagedShadowProjectionLight,P:vec3f,n:vec3f,axis:vec3f,dist:f32,directional:bool)->f32{
 if(directional){return classicSun(light,P,n,axis);}
 if(light.kind==LIGHT_KIND_SPOT){return classicSpot(light,P,n,axis,dist);}
 return classicPoint(light,P,n,axis,dist);
}
`

/**
 * THE CLASSIC SHADOW OF ONE LIGHT AT ONE RECEIVER (`shadowVirtualEnable` off), in place of the soft rays' trace (`pagedShadowTraceWgsl`, `classic`): the filter of
 * `pcfWgsl.ts` over the dense maps the dense marking asked (`pagedShadowMarkDense`), the view's words `pagedShadowView.classic` (`classicView.ts`) saying how.
 *
 * - A SUN is drawn in cascades by the view's depth: the splits, the fade and the sphere that bounds each are `cascadeSplits.ts`' in the shader, the map of its
 *   own (`pagedShadowClipmapCascadeMap`) the one `denseEntries.ts` asked pages of. A receiver in two cascades — a cascade is drawn past its split by its fade — takes the least of their shadows, each
 *   brought back toward light by its weight (`classicCascadeBlend`); past the last cascade it is lit. An orthographic view has no cascade.
 * - A LOCAL LIGHT reads its map (a cube face, or the spot's) at the finest mip the dense marking made resident at the receiver.
 *
 * The biases are the reference's, in the units of the map: a depth bias and a transition (the ramp the visibility falls over) in distance — a sun's the settings' times a texel
 * of the cascade's sphere, a point light's a share of its range, a spot's centimetres —, a slope bias of the settings' times a texel times the receiver's slope, and
 * the transition widened where the surface turns from the light (`classicReceiverTransitionScale`). The filter's result is sharpened by the light's factor, then squared
 * (`classicShaped`), as the reference orders them, before a sun's cascades are blended and faded out.
 */
const CLASSIC_PROGRAM = (pool: WgslDecl) =>
  wgslBlock(
    'CLASSIC_TRACE_WGSL',
    [PAGED_SHADOW_CONSTANTS_WGSL, CLASSIC_PCF_WGSL, pagedShadowTraceRayWgsl(pool), perspectiveDivide, NO_INDEX],
    `${classicConstantsText()}\n${classicFilterText()}\n${classicSunText()}\n${classicResidentText()}\n${classicPointText()}\n${classicSpotText()}`,
  )

/** The 29 taps of a point light's disc, radius 2.5, in texels of its map. */
const DISC_TAPS = [
  [0.0, 2.5],
  [1.016842, 2.283864],
  [1.857862, 1.672826],
  [2.377641, 0.772542],
  [2.486305, -0.261321],
  [2.165063, -1.25],
  [1.469463, -2.022543],
  [0.519779, -2.445369],
  [-0.519779, -2.445369],
  [-1.469463, -2.022542],
  [-2.165064, -1.25],
  [-2.486305, -0.261321],
  [-2.377641, 0.772543],
  [-1.857862, 1.672827],
  [-1.016841, 2.283864],
  [0.091021, -0.642186],
  [0.698035, 0.10094],
  [0.959731, -1.169393],
  [-1.05388, 1.18038],
  [-1.479156, -0.606937],
  [-0.839488, -1.320002],
  [1.438566, 0.705359],
  [0.067064, -1.605197],
  [0.728706, 1.344722],
  [1.521424, -0.380184],
  [-0.199515, 1.590091],
  [-1.524323, 0.36401],
  [-0.692694, -0.086749],
  [-0.082476, 0.654088],
]
const DISC = DISC_TAPS.map(([x, y]) => `vec2f(${x.toFixed(6)},${y.toFixed(6)})`).join(',')

export const classicTraceWgsl = CLASSIC_PROGRAM
