import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { equalAreaDecode } from '../../../../../math/src/wgsl/octahedral.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { SP_QUANTIZE } from './gatherWgsl.ts'
import { spMoverBoxes } from './moverBoxWgsl.ts'

/** The sub-directions a side of a texel the cover is sampled by, fixed: four by four, sixteen a texel. */
const COVER_SIDE = 4
/** How far past its corners a texel's cone reaches, as a share of the widest angle to them: its edges bow out between its corners, and a ray
 *  lands in a texel by the tile's blue noise up to a texel from its own — a texel a box comes this near keeps its still track as it was
 *  (`spLevelTexel`), the mover's light never in it. */
const COVER_MARGIN = 2.5

/**
 * WHAT THE MOVERS' BOXES COVER OF A PROBE'S DIRECTIONS (#1598), a closed form of the boxes and the texel, the same whatever the rays drew:
 * the boxes of the list at `movers` (`spMoverBoxes`) a texel `t` of the probe's octahedron may meet (`spCoverCandidates`: the cone that holds
 * the box from the probe — its bounding sphere's where the probe stands outside it, else its corners', every direction where they span a
 * half-space, `spBoxReach` — against the texel's cone, the widest angle to its corners times `COVER_MARGIN`; none the probe stands in), then `COVER_SIDE`²
 * fixed sub-directions of the texel (`spCoverDirection`), each crossing the nearest box of those (`spCoverNearest`: where it enters and
 * leaves, its cluster and the face it enters by). `spCoverSpan` is the span every sub-direction that crosses one covers, what tells a
 * direction's history that saw the mover itself from one that saw behind or before it. `spCoverLight` is what the boxes add to the texel
 * against its background `behind` (its light, the code of its hit): over the sub-directions that cross a box before the background's hit,
 * the light that box's face shows the probes this image (`spMoverLightOf`, the sums the movers' rays left in `moverLightIn`, at `light`)
 * less the background's, by the cosine to the probe's normal, a sub-direction's share of the texel each; its `w` the share that crossed one.
 * A face no ray entered by this image takes its cluster's light over every face; a cluster no ray met is none of the light: its directions
 * keep their background.
 */
export const spMoverCover = (movers: number, light: number) =>
  wgslBlock(
    `spMoverCover(${movers}, ${light})`,
    [spMoverBoxes(movers), equalAreaDecode, SP_QUANTIZE],
    `${wgslConsts({ SP_COVER_SIDE: COVER_SIDE })}
const SP_COVER_MARGIN:f32=${wgslF32(COVER_MARGIN)};
@group(0) @binding(${light}) var<storage,read> moverLightIn:array<u32>;
fn spBoxReach(b:SpBox,P:vec3f)->f32{
 let middle=(b.low+b.high)*0.5-P;
 let radius=length(b.high-b.low)*0.5;
 let away=length(middle);
 if(away>radius){return asin(radius/away);}
 var widest=1.0;
 for(var k=0u;k<8u;k++){
  let corner=vec3f(select(b.low.x,b.high.x,(k&1u)!=0u),select(b.low.y,b.high.y,(k&2u)!=0u),select(b.low.z,b.high.z,(k&4u)!=0u))-P;
  widest=min(widest,dot(corner,middle)/max(length(corner)*away,1e-12));
 }
 return select(acos(widest),4.0,widest<=0.0);
}
fn spCoverCandidates(P:vec3f,t:vec2u,shift:vec3f)->u32{
 let centre=equalAreaDecode((vec2f(t)+vec2f(0.5))/f32(SP_GATHER));
 var widest=1.0;
 for(var k=0u;k<4u;k++){widest=min(widest,dot(equalAreaDecode((vec2f(t)+vec2f(f32(k&1u),f32(k>>1u)))/f32(SP_GATHER)),centre));}
 let spread=acos(clamp(widest,-1.0,1.0))*SP_COVER_MARGIN;
 var mask=0u;
 var held=moverList.held.x;
 for(var k=0u;k<MOVER_CLUSTERS&&held!=0u;k++){
  let c=firstTrailingBit(held);
  held^=1u<<c;
  let box=spMoverBox(c,shift);
  if(spMoverInside(box,P)){continue;}
  let middle=(box.low+box.high)*0.5-P;
  if(acos(clamp(dot(middle,centre)/max(length(middle),1e-12),-1.0,1.0))<=spBoxReach(box,P)+spread){mask|=1u<<c;}
 }
 return mask;
}
fn spCoverDirection(t:vec2u,s:u32)->vec3f{
 let sub=(vec2f(f32(s%SP_COVER_SIDE),f32(s/SP_COVER_SIDE))+vec2f(0.5))/f32(SP_COVER_SIDE);
 return equalAreaDecode((vec2f(t)+sub)/f32(SP_GATHER));
}
fn spCoverNearest(P:vec3f,d:vec3f,mask:u32,shift:vec3f)->vec4f{
 var best=vec4f(3.4e38,0.0,0.0,0.0);
 var held=mask;
 for(var k=0u;k<MOVER_CLUSTERS&&held!=0u;k++){
  let c=firstTrailingBit(held);
  held^=1u<<c;
  let span=spBoxEntry(spMoverBox(c,shift),P,d);
  if(span.x<=span.y&&span.x<best.x){best=vec4f(span.x,span.y,f32(c),span.z);}
 }
 return best;
}
fn spCoverSpan(P:vec3f,t:vec2u,mask:u32,shift:vec3f)->vec2f{
 var span=vec2f(3.4e38,0.0);
 for(var s=0u;s<SP_COVER_SIDE*SP_COVER_SIDE;s++){
  let hit=spCoverNearest(P,spCoverDirection(t,s),mask,shift);
  if(hit.x<=hit.y){span=vec2f(min(span.x,hit.x),max(span.y,hit.y));}
 }
 return span;
}
fn spMoverFaceSums(c:u32,face:u32)->vec4f{
 let at=(c*MOVER_FACES+face)*MOVER_FACE_WORDS;
 var sum=vec4f(0.0);
 for(var k=0u;k<4u;k++){sum[k]=f32(moverLightIn[at+2u*k+1u])*4294967296.0+f32(moverLightIn[at+2u*k]);}
 return sum;
}
fn spMoverLightOf(c:u32,face:u32)->vec4f{
 var sum=spMoverFaceSums(c,face);
 if(!(sum.w>0.0)){
  sum=vec4f(0.0);
  for(var f=0u;f<MOVER_FACES;f++){sum+=spMoverFaceSums(c,f);}
 }
 if(!(sum.w>0.0)){return vec4f(0.0,0.0,0.0,-1.0);}
 return vec4f(sum.xyz/sum.w*spMaxRay(),1.0);
}
fn spCoverLight(probe:SpProbe,t:vec2u,mask:u32,shift:vec3f,behind:vec4f)->vec4f{
 let h=select(spHitFromCode(behind.w),3.4e38,behind.w>=255.0);
 var sum=vec4f(0.0);
 for(var s=0u;s<SP_COVER_SIDE*SP_COVER_SIDE;s++){
  let d=spCoverDirection(t,s);
  let hit=spCoverNearest(probe.P,d,mask,shift);
  if(!(hit.x<=hit.y)||hit.x>=h){continue;}
  let shown=spMoverLightOf(u32(hit.z),u32(hit.w));
  if(shown.w<0.0){continue;}
  sum+=vec4f((shown.xyz-behind.xyz)*max(dot(d,probe.N),0.0),1.0);
 }
 return sum/f32(SP_COVER_SIDE*SP_COVER_SIDE);
}`,
  )
