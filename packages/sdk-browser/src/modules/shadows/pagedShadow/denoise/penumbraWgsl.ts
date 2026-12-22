/**
 * THE PENUMBRA A SUN'S DISK SPREADS ITS SHADOW BY, where the suns trace no ray (`shadowRayCountDirectional` 0): their
 * filtered read (`../../../../lighting/shadows/pagedShadow/trace/traceFilteredWgsl.ts`) compares 4×4 texels of their map with the receiver's plane, a fixed
 * window of texels a third to two thirds of a pixel each (the clipmap's level follows the screen, `clipmapScreenBias`), so
 * its edge is one to two pixels wide at every distance from the occluder, where the sun's disk (its `angularRadius`)
 * widens it in proportion to that distance — a building's or a tree's shadow by several pixels — and leaves it hard at the
 * contact. The jittered pixels of the temporal antialiasing then read the edge, and a wire's or a branch's thin shadow, as
 * sharp as the geometry's: a step that crawls along them, still and in motion, where the light's own disk blurs them.
 *
 * The penumbra is drawn in the screen from the occluder's distance the projection keeps past each sun's layer of the mask
 * (`../projection/projectionEntryWgsl.ts`), as a light's percentage-closer soft shadow is: for each pixel of a tile the tile
 * pass listed — those the penumbra of a shadowed pixel reaches, by the reach the projection kept of each tile
 * (`dnPenumbraReach`, `denoiseTilesWgsl.ts`) —, a blocker search over the ellipse the disk of that reach is on the receiver
 * averages the distances of the shadowed pixels of its plane whose own penumbra reaches it — across the light, at most their distance times the tangent of the
 * sun's angular radius —, each by the light it takes there: its penumbra's rim, over its area, so that an occluder far behind a
 * near edge does not widen that edge as it enters the search; the penumbra's half width across the light is that mean times the tangent; and the share is the
 * mean of the shares over that disk across the light, read at a spiral of pixels over the ellipse that disk is on the receiver in the screen, each weighed by its
 * part of the disk, less the spread the filtered read gave the edge already. A shadowed tap shades the pixel no farther than its
 * own occluder's penumbra reaches: a wide disk does not smear the hard shadow of a near one over the light, nor lights a dark pixel by it. A disk that leaves under half a pixel keeps the
 * share as the filtered read gave it: the contact stays hard. Nothing
 * in it is random: the same image gives the same shadow, and a jittered one a shadow moved by its own jitter alone.
 *
 * The taps are weighed by the plane of the pixel's surface and its normal (`DENOISE_GEOMETRY_WGSL`), so a penumbra never
 * spreads onto another surface. One filter pass and the copy of the listed tiles back into the mask, as the denoise's
 * (`denoisePass.ts`); a sun past `PENUMBRA_SUNS`, or of no disk, keeps its edge. Per listed pixel and sun: the search reads
 * `PN_SEARCH` + 1 shares, and the distance, depth and normal of each shadowed one; the filter lays `PN_TAPS` to
 * `PN_MOST_TAPS` taps as the penumbra widens, a fifth more reads for the taps near the border between two pixels
 * (`PN_SNAP`): each its depth, then its normal where it is on the plane and in the disk, then its share where the normal agrees,
 * then its occluder's distance where it is shadowed. A tile whose shadows are all hard is not listed.
 */
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { GOLDEN_ANGLE } from '../../../../../../math/src/wgsl/constants.ts'
import {
  DENOISE_GEOMETRY_WGSL,
  DENOISE_LIST_WGSL,
  PENUMBRA_REACH_STEPS,
  PENUMBRA_SUNS,
  SUN_TEXELS_WGSL,
} from './denoiseWgsl.ts'
import { DENOISE_GROUP } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'

/** The blocker search's taps beyond the pixel's own, and the filter's. */
const PN_SEARCH = 16
const PN_TAPS = 16
/** The filter's taps in the widest penumbras, and how many it lays a pixel of half width between the two: a strip of a few
 *  pixels keeps some of them in a penumbra wider than it. */
const PN_MOST_TAPS = 32
const PN_PIXEL_TAPS = 2
/** The search's first taps, and the pixels they stay within however far the tile's penumbras reach: a far occluder that widens the
 *  search moves none of them, and the near edge they find stays found. */
const PN_NEAR = 6
/** The most pixels a penumbra reaches from a pixel, four tiles; the marks' window follows it (`dn.phase.w`). */
export const PN_REACH = 4 * DENOISE_GROUP

/** The least cosine of the light on the receiver a penumbra is laid by. */
export const PN_LEAST_COSINE = 0.25

const PENUMBRA_WGSL = /* wgsl */ `
const PN_SEARCH:u32=${PN_SEARCH}u;
const PN_TAPS:f32=${PN_TAPS}.0;
const PN_MOST_TAPS:f32=${PN_MOST_TAPS}.0;
const PN_PIXEL_TAPS:f32=${PN_PIXEL_TAPS}.0;
const PN_NEAR:f32=${PN_NEAR}.0;
/** The weight under which a tap is none. */
const PN_LEAST_WEIGHT:f32=0.002;
/** The inverse of the mean weight of the taps on a surface that fills the disk: a quarter of them lie on its rim. */
const PN_FULL:f32=1.35;
const PN_SUNS:i32=${PENUMBRA_SUNS};
/** The least cosine of the light on the receiver its disk is laid by: across the light, it lies on the receiver's plane
 *  stretched by the inverse of the cosine. */
const PN_LEAST_COSINE:f32=${PN_LEAST_COSINE};
/** The disk's rim, softened over a quarter of its radius centred on it: a tap's weight falls from 1 to 0 there, a half at the
 *  rim itself, so that the disk keeps its area; its taps reach \`PN_RIM_REACH\` times the radius, where the weight ends. */
const PN_RIM:f32=4.0;
const PN_RIM_REACH:f32=1.0+0.5/PN_RIM;
/** The square of the radius, in pixels, of the disk that spreads an edge as the filtered read's own window did already, taken off
 *  the disk's: the two spreads add as squares, and the edge would else be wider than the sun's disk makes it. The window's
 *  variance is 10/12 of a texel's square, a disk's a quarter of its radius's: 0.4 to 1.5 for texels of a third to two thirds of
 *  a pixel, and half a pixel's square leaves the narrow penumbras their exact width on average (\`penumbra.test.ts\`). */
const PN_FILTER_SPREAD:f32=0.5;
const PN_REACH_STEPS:f32=${PENUMBRA_REACH_STEPS}.0;

/** How near the border between two pixels a tap reads both, in pixels: elsewhere it reads its own alone. Its weight goes from
 *  one to the other there, and no share steps as the ellipse moves; about a tap in five reads one pixel more. */
const PN_SNAP:f32=0.05;
/** The view-space point of pixel p at view depth z. */
fn pnPoint(p:vec2i,z:f32)->vec3f{
 let ndc=dnNdc(p);
 let w=dn.depthMap.z*z+dn.depthMap.w;
 return vec3f(ndc.x*w/dn.scale.x,ndc.y*w/dn.scale.y,z);
}
/** The disk across the light of view-space direction l, of radius \`radius\`, laid along the light on the plane of normal n at
 *  the point \`at\` of pixel p: the ellipse it is in the screen, as the symmetric matrix that takes the unit disk to it — its
 *  axes' lengths stretch along its own axes —, in the columns xy and zw. The matrix moves smoothly with the light, the plane and
 *  the eye, where the axes themselves turn at once on an ellipse near a circle: the taps it lays never jump. */
fn pnEllipse(p:vec2i,at:vec3f,n:vec3f,l:vec3f,radius:f32)->vec4f{
 let facing=dot(n,l);
 let lean=select(-1.0,1.0,facing>=0.0)*max(abs(facing),PN_LEAST_COSINE);
 let u=normalize(cross(l,select(vec3f(1.0,0.0,0.0),vec3f(0.0,1.0,0.0),abs(l.x)>0.7)));
 let v=cross(l,u);
 let a=pnPixels(p,at.z,u-l*(dot(n,u)/lean))*radius;
 let b=pnPixels(p,at.z,v-l*(dot(n,v)/lean))*radius;
 // The symmetric root of M Mᵀ, M of columns a and b: (M Mᵀ + |det M| I) over the sum of the axes' lengths.
 let xx=a.x*a.x+b.x*b.x;
 let yy=a.y*a.y+b.y*b.y;
 let xy=a.x*a.y+b.x*b.y;
 let area=abs(a.x*b.y-a.y*b.x);
 return vec4f(xx+area,xy,xy,yy+area)/max(sqrt(xx+yy+2.0*area),1e-20);
}
/** The lengths of the axes of the ellipse \`e\` (\`pnEllipse\`), the longer first. */
fn pnAxes(e:vec4f)->vec2f{
 let mean=0.5*(e.x+e.w);
 let apart=length(vec2f(0.5*(e.x-e.w),e.y));
 return vec2f(mean+apart,mean-apart);
}
/** The ellipse \`e\` of axes \`axes\`, each held to \`most\` pixels: a sum of the matrix and of the identity, as smooth as it is. */
fn pnHeld(e:vec4f,axes:vec2f,most:f32)->vec4f{
 let held=min(axes,vec2f(most));
 let apart=axes.x-axes.y;
 let kept=select(1.0,(held.x-held.y)/max(apart,1e-6),apart>1e-6);
 let round=held.x-kept*axes.x;
 return e*kept+vec4f(round,0.0,0.0,round);
}
/** The pixels the small view-space move d of the point at pixel p and view depth z crosses. */
fn pnPixels(p:vec2i,z:f32,d:vec3f)->vec2f{
 let w=dn.depthMap.z*z+dn.depthMap.w;
 let moved=(d.xy*dn.scale.xy-dnNdc(p)*dn.depthMap.z*d.z)/(w*dn.scale.zw);
 return vec2f(moved.x,-moved.y);
}
/** The distance between the points a and b across the light of view-space direction l. */
fn pnAcross(a:vec3f,b:vec3f,l:vec3f)->f32{
 let v=b-a;
 return length(v-l*dot(v,l));
}
/** The direction of tap i of a spiral, turned by the golden angle from one tap to the next. */
fn pnTurn(i:u32)->vec2f{
 let a=f32(i)*GOLDEN_ANGLE;
 return vec2f(cos(a),sin(a));
}
/** The reach of the tile t under the sun of \`layer\`, in pixels; none past the view's tiles. */
fn pnTileReach(t:vec2i,layer:i32)->f32{
 if(any(t<vec2i(0))||t.x>=dnTilesX()||t.y*DN_TILE>=dn.rect.w-dn.rect.y){return 0.0;}
 return f32((dnFlags[u32(t.y*dnTilesX()+t.x)]>>(8u*u32(layer)))&255u)/PN_REACH_STEPS;
}
/** The reach the pixel p searches to: between the largest reach about each corner of its tile, so that it is its tile's own at
 *  least and never steps from a tile to the next; none where its tile's is none. */
fn pnReach(p:vec2i,layer:i32)->f32{
 let at=(vec2f(p-dn.rect.xy)+0.5)/f32(DN_TILE);
 let t=vec2i(floor(at));
 let own=pnTileReach(t,layer);
 if(own<=0.0){return 0.0;}
 var corners=vec4f(own);
 for(var j=-1;j<=1;j++){
  for(var i=-1;i<=1;i++){
   if(i==0&&j==0){continue;}
   let near=pnTileReach(t+vec2i(i,j),layer);
   if(i<=0&&j<=0){corners.x=max(corners.x,near);}
   if(i>=0&&j<=0){corners.y=max(corners.y,near);}
   if(i<=0&&j>=0){corners.z=max(corners.z,near);}
   if(i>=0&&j>=0){corners.w=max(corners.w,near);}
  }
 }
 let f=at-floor(at);
 return mix(mix(corners.x,corners.y,f.x),mix(corners.z,corners.w,f.x),f.y);
}
/** The point of the unit disk taken by the ellipse \`e\` (pixels) at \`far\` of its radius, at the turn of tap i. */
fn pnTap(i:u32,far:f32,e:vec4f)->vec2f{
 let o=pnTurn(i)*far;
 return e.xy*o.x+e.zw*o.y;
}
/** How far out of the field of \`reach\` pixels tap i of the search lies, of 1 to \`PN_SEARCH\`: even steps, the first
 *  \`PN_NEAR\` of them within as many pixels. */
fn pnSearchFar(i:u32,reach:f32)->f32{
 let near=PN_NEAR/f32(PN_SEARCH);
 let inner=min(PN_NEAR/reach,near);
 let t=f32(i)/f32(PN_SEARCH);
 return select(mix(inner,1.0,(t-near)/(1.0-near)),inner*t/near,t<=near);
}
/** The weight of a disk of radius \`radius\` at the distance \`across\` of its centre: 1, falling to 0 over its rim. */
fn pnRim(across:f32,radius:f32)->f32{return saturate(0.5+PN_RIM*(1.0-across/radius));}
/** The weight of the plane of the pixel (plane offset \`plane\`, depth z, view normal n) for the tap q at view depth zq: 1 on it. */
fn pnPlane(plane:f32,z:f32,n:vec3f,q:vec2i,zq:f32)->f32{return exp(-dnPlaneError(plane,z,n,q,zq)*DN_DEPTH_SHARPNESS);}
/** The weight of the view normal n of the pixel for the tap q: nothing on another surface. */
fn pnFacing(n:vec3f,q:vec2i)->f32{return pow(max(dot(n,dnNormalView(q)),0.0),DN_NORMAL_POWER);}
/** The share of the sun of \`layer\` at pixel p under the penumbra its disk spreads (\`PENUMBRA_WGSL\`); the copy pass's
 *  pixel as it reads it. */
fn pnSoften(p:vec2i,layer:i32)->vec4f{
 let c=dnLoad(p,layer);
 if(dn.phase.y>0.5||layer>=PN_SUNS){return c;}
 let sun=dn.suns[layer];
 if(!(sun.w>0.0)){return c;}
 let reach=pnReach(p,layer);
 if(reach<=0.0){return c;}
 let depth=textureLoad(dnDepth,p,0);
 if(depth<=0.0){return c;}
 let z=dnViewZ(depth);
 let n=dnNormalView(p);
 let plane=dnPlaneOffset(z,n,p);
 let at=pnPoint(p,z);
 let l=normalize(vec3f(dot(dn.row0.xyz,sun.xyz),dot(dn.row1.xyz,sun.xyz),dot(dn.row2.xyz,sun.xyz)));
 // The blocker search, over the ellipse the disk of the tile's reach is on the receiver: the shadowed pixels of the plane whose
 // penumbra reaches this one, their distances averaged by the light each takes from it.
 let unit=pnEllipse(p,at,n,l,1.0);
 let lengths=pnAxes(unit);
 let field=unit*(reach/lengths.x);
 var distances=0.0;
 var found=0.0;
 for(var i=0u;i<=PN_SEARCH;i++){
  var q=p;
  if(i>0u){q=dnClampTo(p+vec2i(round(pnTap(i-1u,pnSearchFar(i,reach),field))));}
  if(dnLoad(q,layer).r>=1.0){continue;}
  let d=dnLoad(q,dn.extra.y+layer).r;
  let qDepth=textureLoad(dnDepth,q,0);
  if(!(d>0.0)||qDepth<=0.0){continue;}
  let zq=dnViewZ(qDepth);
  let inside=1.0-pnAcross(at,pnPoint(q,zq),l)/(d*sun.w);
  if(inside<=0.0){continue;}
  let g=pnPlane(plane,z,n,q,zq)*pnFacing(n,q)*saturate(PN_RIM*inside)/(d*d);
  distances+=g*d;
  found+=g;
 }
 if(!(found>0.0)){return c;}
 // The penumbra's half width across the light, less the filtered read's own spread, and the ellipse of pixels it is on the receiver.
 let disk=distances/found*sun.w;
 let pixel=dn.scale.w*(dn.depthMap.z*z+dn.depthMap.w)/dn.scale.y;
 let radius=sqrt(max(0.0,disk*disk-PN_FILTER_SPREAD*pixel*pixel));
 let ellipse=unit*radius;
 let axes=lengths*radius;
 if(!(axes.x>=0.5)){return c;}
 let taps=pnHeld(ellipse*PN_RIM_REACH,axes*PN_RIM_REACH,dn.phase.x);
 var sum=c;
 var total=1.0;
 // The taps grow with the penumbra, the last one's share with them: none appears at once.
 let count=clamp(PN_PIXEL_TAPS*axes.x,PN_TAPS,PN_MOST_TAPS);
 for(var i=0u;f32(i)<count;i++){
  // Closer together near the pixel, where a small surface keeps them, and each weighed by the part of the disk it stands for.
  let out=sqrt((f32(i)+1.5)/(count+1.0));
  let whole=min(count-f32(i),1.0)*1.5*out;
  // The tap's pixel; and, within PN_SNAP of the border between two, both, their shares of it going from one to the other.
  let o=pnTap(i,out*sqrt(out),taps);
  let first=floor(o);
  let next=saturate((o-first-0.5)/(2.0*PN_SNAP)+0.5);
  for(var k=0u;k<4u;k++){
   let side=vec2f(f32(k&1u),f32(k>>1u));
   let part=mix(1.0-next,next,side);
   if(part.x*part.y<=0.0){continue;}
   let q=dnClampTo(p+vec2i(first+side));
   let qDepth=textureLoad(dnDepth,q,0);
   if(qDepth<=0.0){continue;}
   let zq=dnViewZ(qDepth);
   let across=pnAcross(at,pnPoint(q,zq),l);
   let rim=pnRim(across,radius);
   let near=whole*part.x*part.y*rim*pnPlane(plane,z,n,q,zq);
   if(near<PN_LEAST_WEIGHT){continue;}
   var w=near*pnFacing(n,q);
   if(w<PN_LEAST_WEIGHT){continue;}
   var share=dnLoad(q,layer);
   if(share.r<1.0){
    // Shaded by its own occluder no farther than its penumbra reaches; a shadow laid with no occluder is shaded as it is. The
    // rest of such a tap is light for a lit pixel; for a dark one it tells nothing and weighs nothing: two shadows that touch
    // leave no light between them.
    let d=dnLoad(q,dn.extra.y+layer).r;
    if(d>0.0){
     let part=min(1.0,pnRim(across,d*sun.w)/rim);
     let kept=max(mix(part,1.0,c.r),1e-6);
     share=mix(vec4f(1.0),share,part/kept);
     w*=kept;
    }
   }
   sum+=share*w;
   total+=w;
  }
 }
 // What the surface is too small to tell, the pixel's own share answers for: nothing of it on one that fills the disk.
 let lack=saturate(1.0-PN_FULL*total/(count+1.0));
 return (sum+c*lack)/(total+lack);
}
@compute @workgroup_size(${DENOISE_GROUP},${DENOISE_GROUP},1)
fn pagedShadowDenoise(@builtin(workgroup_id) wid:vec3u,@builtin(local_invocation_id) lid:vec3u){
 let p=dnListPixel(wid,lid);
 if(!dnInRect(p)){return;}
 let layer=i32(wid.z);
 dnStore(p,layer,pnSoften(p,layer));
}
`

/** The program of the suns' penumbra (`PENUMBRA_WGSL`), on the denoise's bindings of a suns' array (`denoisePass.ts`). */
export const pagedShadowPenumbraWgsl = () =>
  wgslProgram(PENUMBRA_WGSL, [
    DENOISE_GEOMETRY_WGSL,
    DENOISE_LIST_WGSL,
    SUN_TEXELS_WGSL,
    GOLDEN_ANGLE,
  ])
