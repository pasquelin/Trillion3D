// The suns' penumbra as it was drawn before its taps followed the disk's ellipse and each tile's reach: a circle of eight pixels at
// most, whatever the width of the penumbra. The proofs of thin surfaces (`penumbraScene.fixture.ts`) hold the pass to no larger an error than its own.
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { GOLDEN_ANGLE } from '../../../../../../math/src/wgsl/constants.ts'
import {
  DENOISE_GEOMETRY_WGSL,
  DENOISE_LIST_WGSL,
  PENUMBRA_SUNS,
  SUN_TEXELS_WGSL,
} from './denoiseWgsl.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'

const PN_SEARCH = 16
const PN_TAPS = 16

const BEFORE_WGSL = /* wgsl */ `
const PN_SEARCH:u32=${PN_SEARCH}u;
const PN_TAPS:u32=${PN_TAPS}u;
const PN_SUNS:i32=${PENUMBRA_SUNS};
/** The least cosine of the light on the receiver the screen's reach is widened by: the disk across the light lies on the
 *  receiver's plane stretched by the inverse of the cosine. */
const PN_LEAST_COSINE:f32=0.25;
/** The disk's rim, softened over its last quarter: a tap's weight falls from 1 to 0 there. */
const PN_RIM:f32=4.0;
/** The view-space point of pixel p at view depth z. */
fn pnPoint(p:vec2i,z:f32)->vec3f{
 let ndc=dnNdc(p);
 let w=dn.depthMap.z*z+dn.depthMap.w;
 return vec3f(ndc.x*w/dn.scale.x,ndc.y*w/dn.scale.y,z);
}
/** The distance between the points a and b across the light of view-space direction l. */
fn pnAcross(a:vec3f,b:vec3f,l:vec3f)->f32{
 let v=b-a;
 return length(v-l*dot(v,l));
}
/** Tap i of a spiral of n taps out to r pixels, turned by the golden angle: at (i+1)/n squared of r (\`dense\`, the search:
 *  the near pixels read first), or at the square root of (i+½)/n of r, each tap an equal share of the disk (the filter). */
fn pnSpiral(i:u32,n:u32,r:f32,dense:bool)->vec2i{
 let t=(f32(i)+select(0.5,1.0,dense))/f32(n);
 let a=f32(i)*GOLDEN_ANGLE;
 return vec2i(round(vec2f(cos(a),sin(a))*r*select(sqrt(t),t*t,dense)));
}
/** The weight of the plane and the normal of the pixel (plane offset \`plane\`, depth z, view normal n) for the tap q at view
 *  depth zq: 1 on its own plane, nothing on another surface. */
fn pnGeometry(plane:f32,z:f32,n:vec3f,q:vec2i,zq:f32)->f32{
 let facing=pow(max(dot(n,dnNormalView(q)),0.0),DN_NORMAL_POWER);
 return exp(-dnPlaneError(plane,z,n,q,zq)*DN_DEPTH_SHARPNESS)*facing;
}
/** The share of the sun of \`layer\` at pixel p under the penumbra its disk spreads; the copy pass's
 *  pixel as it reads it. */
fn pnSoften(p:vec2i,layer:i32)->vec4f{
 let c=dnLoad(p,layer);
 if(dn.phase.y>0.5||layer>=PN_SUNS){return c;}
 let sun=dn.suns[layer];
 if(!(sun.w>0.0)){return c;}
 let depth=textureLoad(dnDepth,p,0);
 if(depth<=0.0){return c;}
 let z=dnViewZ(depth);
 let n=dnNormalView(p);
 let plane=dnPlaneOffset(z,n,p);
 let at=pnPoint(p,z);
 let l=normalize(vec3f(dot(dn.row0.xyz,sun.xyz),dot(dn.row1.xyz,sun.xyz),dot(dn.row2.xyz,sun.xyz)));
 // The blocker search: the shadowed pixels of the plane whose penumbra reaches this one, their distances averaged.
 var distances=0.0;
 var found=0.0;
 for(var i=0u;i<=PN_SEARCH;i++){
  var q=p;
  if(i>0u){q=dnClampTo(p+pnSpiral(i-1u,PN_SEARCH,dn.phase.x,true));}
  if(dnLoad(q,layer).r>=1.0){continue;}
  let d=dnLoad(q,dn.extra.y+layer).r;
  let qDepth=textureLoad(dnDepth,q,0);
  if(!(d>0.0)||qDepth<=0.0){continue;}
  let zq=dnViewZ(qDepth);
  if(pnAcross(at,pnPoint(q,zq),l)>d*sun.w){continue;}
  let g=pnGeometry(plane,z,n,q,zq);
  distances+=g*d;
  found+=g;
 }
 if(!(found>0.0)){return c;}
 // The penumbra's half width across the light, and the pixels it spans on the receiver's plane at most.
 let radius=distances/found*sun.w;
 let pixel=dn.scale.w*(dn.depthMap.z*z+dn.depthMap.w)/dn.scale.y;
 let reach=min(dn.phase.x,radius/(pixel*max(abs(dot(n,l)),PN_LEAST_COSINE)));
 if(reach<0.5){return c;}
 var sum=c;
 var total=1.0;
 for(var i=0u;i<PN_TAPS;i++){
  let q=dnClampTo(p+pnSpiral(i,PN_TAPS,reach,false));
  let qDepth=textureLoad(dnDepth,q,0);
  if(qDepth<=0.0){continue;}
  let zq=dnViewZ(qDepth);
  let w=pnGeometry(plane,z,n,q,zq)*saturate(PN_RIM*(1.0-pnAcross(at,pnPoint(q,zq),l)/radius));
  sum+=dnLoad(q,layer)*w;
  total+=w;
 }
 return sum/total;
}
@compute @workgroup_size(${DENOISE_GROUP},${DENOISE_GROUP},1)
fn pagedShadowDenoise(@builtin(workgroup_id) wid:vec3u,@builtin(local_invocation_id) lid:vec3u){
 let p=dnListPixel(wid,lid);
 if(!dnInRect(p)){return;}
 let layer=i32(wid.z);
 dnStore(p,layer,pnSoften(p,layer));
}
`

export const PENUMBRA_BEFORE = wgslProgram(BEFORE_WGSL, [
  DENOISE_GEOMETRY_WGSL,
  DENOISE_LIST_WGSL,
  SUN_TEXELS_WGSL,
  GOLDEN_ANGLE,
])
