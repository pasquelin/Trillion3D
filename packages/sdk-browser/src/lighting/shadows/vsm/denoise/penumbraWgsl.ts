/**
 * THE PENUMBRA A SUN'S DISK SPREADS ITS SHADOW BY, where the suns trace no ray (`shadowRayCountDirectional` 0): their
 * filtered read (`../trace/traceFilteredWgsl.ts`) compares 4×4 texels of their map with the receiver's plane, a fixed
 * window of texels a third to two thirds of a pixel each (the clipmap's level follows the screen, `clipmapScreenBias`), so
 * its edge is one to two pixels wide at every distance from the occluder, where the sun's disk (its `angularRadius`)
 * widens it in proportion to that distance — a building's or a tree's shadow by several pixels — and leaves it hard at the
 * contact. The jittered pixels of the temporal antialiasing then read the edge, and a wire's or a branch's thin shadow, as
 * sharp as the geometry's: a step that crawls along them, still and in motion, where the light's own disk blurs them.
 *
 * The penumbra is drawn in the screen from the occluder's distance the projection keeps past each sun's layer of the mask
 * (`../projection/projectionEntryWgsl.ts`), as a light's percentage-closer soft shadow is: for each pixel of a tile the tile
 * pass listed (`denoiseTilesWgsl.ts`, the suns' stats: a share above 0 and one below 1 within a tile), a blocker search over a
 * spiral dense near the pixel and out to the pass's reach (`dn.phase.x` pixels) averages the distances of the shadowed
 * pixels of its plane whose own penumbra reaches it — across the light, at most their distance times the tangent of the
 * sun's angular radius —; the penumbra's half width across the light is that mean times the tangent; and the share is the
 * mean of the shares over that disk across the light, read at a spiral of pixels of the receiver's plane, each an equal
 * share of the disk. A disk under half a pixel leaves the share as the filtered read gave it: the contact stays hard. Nothing
 * in it is random: the same image gives the same shadow, and a jittered one a shadow moved by its own jitter alone.
 *
 * The taps are weighed by the plane of the pixel's surface and its normal (`DENOISE_GEOMETRY_WGSL`), so a penumbra never
 * spreads onto another surface. One filter pass and the copy of the listed tiles back into the mask, as the denoise's
 * (`denoisePass.ts`); a sun past `PENUMBRA_SUNS`, or of no disk, keeps its edge. Per listed tile, the share, the occluder's
 * distance and the depth of each texel of its window (`PN_SIDE` squared: the tile and the reach around it), read once into
 * the group's memory (`pnFill`), where every tap read its own. Per listed pixel, from that window: the search's `PN_SEARCH`
 * + 1 shares, and the distance and depth of each shadowed one, its normal from the image; the filter's `PN_TAPS` depths,
 * and the share of each tap within the disk, its normal from the image.
 */
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import {
  DENOISE_GEOMETRY_WGSL,
  DENOISE_GROUP,
  DENOISE_LIST_WGSL,
  PENUMBRA_SUNS,
  SUN_TEXELS_WGSL,
} from './denoiseWgsl.ts'

/** The blocker search's taps beyond the pixel's own, and the filter's. */
export const PN_SEARCH = 16
export const PN_TAPS = 16
/** The most pixels the penumbra reaches from a pixel: a tile, the marks' reach (`dn.phase.w`, one tile). */
export const PN_REACH = DENOISE_GROUP
/** The side of the window of texels a tile's taps read (`pnFill`): the tile and the reach on each side. */
export const PN_SIDE = DENOISE_GROUP + 2 * PN_REACH

const PENUMBRA_WGSL = /* wgsl */ `${SUN_TEXELS_WGSL}
const PN_SEARCH:u32=${PN_SEARCH}u;
const PN_TAPS:u32=${PN_TAPS}u;
const PN_SUNS:i32=${PENUMBRA_SUNS};
/** The turn between two taps of a spiral: the golden angle. */
const PN_TURN:f32=2.39996323;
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
 let a=f32(i)*PN_TURN;
 return vec2i(round(vec2f(cos(a),sin(a))*r*select(sqrt(t),t*t,dense)));
}
/** The weight of the plane and the normal of the pixel (plane offset \`plane\`, depth z, view normal n) for the tap q at view
 *  depth zq: 1 on its own plane, nothing on another surface. */
fn pnGeometry(plane:f32,z:f32,n:vec3f,q:vec2i,zq:f32)->f32{
 let facing=pow(max(dot(n,dnNormalView(q)),0.0),DN_NORMAL_POWER);
 return exp(-dnPlaneError(plane,z,n,q,zq)*DN_DEPTH_SHARPNESS)*facing;
}
/** The pixels a tap stands from its pixel at most (\`dn.phase.x\`, the search's spiral and the filter's disk), and the side of
 *  the window a tile's taps read: the tile, and that reach on each side. */
const PN_REACH:i32=${PN_REACH};
const PN_SIDE:i32=${PN_SIDE};
const PN_TEXELS:u32=${PN_SIDE * PN_SIDE}u;
const PN_THREADS:u32=${DENOISE_GROUP * DENOISE_GROUP}u;
/** The window of the group's tile, read once by its threads where each tap read its texel: its first texel, and the share,
 *  the occluder's distance and the depth of each of its texels, the sun's of the group's layer (\`pnFill\`). */
var<private> pnFirst:vec2i=vec2i(0);
var<workgroup> pnShares:array<f32,PN_TEXELS>;
var<workgroup> pnDistances:array<f32,PN_TEXELS>;
var<workgroup> pnDepths:array<f32,PN_TEXELS>;
/** The thread \`index\`'s share of the window of the tile whose first pixel is \`tile\`, for the sun of \`layer\`: every
 *  texel is read clamped to the rect, as a tap is, so the slot of a tap's texel holds that texel. */
fn pnFill(tile:vec2i,index:u32,layer:i32){
 pnFirst=tile-vec2i(PN_REACH);
 for(var k=index;k<PN_TEXELS;k+=PN_THREADS){
  let s=i32(k);
  let q=dnClampTo(pnFirst+vec2i(s%PN_SIDE,s/PN_SIDE));
  pnShares[k]=dnLoad(q,layer).r;
  pnDistances[k]=dnLoad(q,dn.extra.y+layer).r;
  pnDepths[k]=textureLoad(dnDepth,q,0);
 }
}
/** The window's slot of the texel q: a tap's, in the rect and within the reach of the tile. */
fn pnSlot(q:vec2i)->u32{
 let s=q-pnFirst;
 return u32(s.y*PN_SIDE+s.x);
}
fn pnShare(q:vec2i)->f32{return pnShares[pnSlot(q)];}
fn pnDistance(q:vec2i)->f32{return pnDistances[pnSlot(q)];}
fn pnDepth(q:vec2i)->f32{return pnDepths[pnSlot(q)];}
/** Whether the pass spreads the sun of \`layer\`: the penumbra's own pass (not the copy), a sun of the uniform with a disk. */
fn pnSpreads(layer:i32)->bool{return !(dn.phase.y>0.5)&&layer<PN_SUNS&&dn.suns[layer].w>0.0;}
/** The share of the sun of \`layer\` at pixel p under the penumbra its disk spreads (\`PENUMBRA_WGSL\`), its tile's window
 *  read (\`pnFill\`); the copy pass's pixel as it reads it. */
fn pnSoften(p:vec2i,layer:i32)->vec4f{
 let c=dnLoad(p,layer);
 if(!pnSpreads(layer)){return c;}
 let sun=dn.suns[layer];
 let depth=pnDepth(p);
 if(depth<=0.0){return c;}
 let z=dnViewZ(depth);
 let n=dnNormalView(p);
 let plane=dnPlaneOffset(z,n,p);
 let at=pnPoint(p,z);
 let l=normalize(vec3f(dot(dn.row0.xyz,sun.xyz),dot(dn.row1.xyz,sun.xyz),dot(dn.row2.xyz,sun.xyz)));
 // The blocker search: the shadowed pixels of the plane whose penumbra reaches this one, their distances averaged. The
 // pixel's own tap, which the spiral's first taps round to, is weighed once: a tap of the pixel adds what its first did.
 var distances=0.0;
 var found=0.0;
 var ownAdds=false;
 var ownWeight=-1.0;
 var ownDistance=0.0;
 for(var i=0u;i<=PN_SEARCH;i++){
  var q=p;
  if(i>0u){q=dnClampTo(p+pnSpiral(i-1u,PN_SEARCH,dn.phase.x,true));}
  if(i>0u&&all(q==p)){
   if(ownAdds){distances+=ownWeight*ownDistance;found+=ownWeight;}
   continue;
  }
  if(pnShare(q)>=1.0){continue;}
  let d=pnDistance(q);
  let qDepth=pnDepth(q);
  if(!(d>0.0)||qDepth<=0.0){continue;}
  let zq=dnViewZ(qDepth);
  if(pnAcross(at,pnPoint(q,zq),l)>d*sun.w){continue;}
  let g=pnGeometry(plane,z,n,q,zq);
  distances+=g*d;
  found+=g;
  // Its weight and distance kept, the sums taken as each tap takes them: the same product added, whatever the fusion.
  if(i==0u){ownAdds=true;ownWeight=g;ownDistance=d;}
 }
 if(!(found>0.0)){return c;}
 // The penumbra's half width across the light, and the pixels it spans on the receiver's plane at most.
 let radius=distances/found*sun.w;
 let pixel=dn.scale.w*(dn.depthMap.z*z+dn.depthMap.w)/dn.scale.y;
 let reach=min(dn.phase.x,radius/(pixel*max(abs(dot(n,l)),PN_LEAST_COSINE)));
 if(reach<0.5){return c;}
 // The mask's texel is its red alone: the share.
 var sum=c.r;
 var total=1.0;
 for(var i=0u;i<PN_TAPS;i++){
  let q=dnClampTo(p+pnSpiral(i,PN_TAPS,reach,false));
  // A tap of the pixel itself — the disk's first taps where its half width is a pixel or two —: on its own point, its
  // rim's weight 1, its surface's the search's own (weighed once, here where the search found it lit).
  if(all(q==p)){
   if(ownWeight<0.0){ownWeight=pnGeometry(plane,z,n,p,z);}
   sum+=c.r*ownWeight;
   total+=ownWeight;
   continue;
  }
  let qDepth=pnDepth(q);
  if(qDepth<=0.0){continue;}
  let zq=dnViewZ(qDepth);
  // A tap past the disk weighs nothing (its rim's weight 0, its surface's finite): its surface and share are not read.
  let rim=saturate(PN_RIM*(1.0-pnAcross(at,pnPoint(q,zq),l)/radius));
  if(rim<=0.0){continue;}
  let w=pnGeometry(plane,z,n,q,zq)*rim;
  sum+=pnShare(q)*w;
  total+=w;
 }
 return vec4f(sum/total);
}
@compute @workgroup_size(${DENOISE_GROUP},${DENOISE_GROUP},1)
fn vsmDenoise(@builtin(workgroup_id) wid:vec3u,@builtin(local_invocation_id) lid:vec3u,@builtin(local_invocation_index) index:u32){
 let p=dnListPixel(wid,lid);
 let layer=i32(wid.z);
 // The window is read where the pass spreads the layer's sun, a condition of the group and the uniform alone: every
 // thread of the group meets the barrier, one of a group past the list or of a pixel past the rect too.
 if(pnSpreads(layer)){
  pnFill(dnListPixel(wid,vec3u(0u)),index,layer);
  workgroupBarrier();
 }
 if(!dnInRect(p)){return;}
 dnStore(p,layer,pnSoften(p,layer));
}
`

/** The program of the suns' penumbra (`PENUMBRA_WGSL`), on the denoise's bindings of a suns' array (`denoisePass.ts`). */
export const vsmPenumbraWgsl = () =>
  wgslProgram(PENUMBRA_WGSL, [DENOISE_GEOMETRY_WGSL, DENOISE_LIST_WGSL])
