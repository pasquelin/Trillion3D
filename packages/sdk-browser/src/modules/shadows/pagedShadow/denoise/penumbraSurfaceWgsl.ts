// What the penumbra's reduction (`penumbraCellsWgsl.ts`) and its filter (`penumbraWgsl.ts`) read of a pixel: its point, its normal, the
// share it keeps of a sun and how far its own penumbra reaches in the screen, by the ellipse the sun's disk is on its surface; and the
// two forms a cell is kept in between them, a texel of four words: a quad's, whose pixels are kept apart, and a wider cell's.
import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { octDecode, octEncode } from '../../../../../../math/src/wgsl/octahedral.ts'
import { DENOISE_GEOMETRY_WGSL, DENOISE_BINDING } from './denoiseWgsl.ts'
import { PENUMBRA_SUNS } from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { PENUMBRA_BANDS_WGSL, PN_LEAST_COSINE } from './penumbraBandsWgsl.ts'

export const PENUMBRA_SURFACE_WGSL = wgslBlock(
  'PENUMBRA_SURFACE_WGSL',
  [DENOISE_GEOMETRY_WGSL, PENUMBRA_BANDS_WGSL, octEncode, octDecode],
  /* wgsl */ `
@group(0) @binding(${DENOISE_BINDING.source}) var dnSrc:texture_2d_array<f32>;
const PN_SUNS:i32=${PENUMBRA_SUNS};
/** The least cosine of the light on the receiver its disk is laid by: across the light, it lies on the receiver's plane
 *  stretched by the inverse of the cosine. */
const PN_LEAST_COSINE:f32=${PN_LEAST_COSINE};
/** The view-space point of pixel p at view depth z. */
fn pnPoint(p:vec2i,z:f32)->vec3f{
 let ndc=dnNdc(p);
 let w=dn.depthMap.z*z+dn.depthMap.w;
 return vec3f(ndc.x*w/dn.scale.x,ndc.y*w/dn.scale.y,z);
}
/** The pixels the small view-space move d of the point at pixel p and view depth z crosses. */
fn pnPixels(p:vec2i,z:f32,d:vec3f)->vec2f{
 let w=dn.depthMap.z*z+dn.depthMap.w;
 let moved=(d.xy*dn.scale.xy-dnNdc(p)*dn.depthMap.z*d.z)/(w*dn.scale.zw);
 return vec2f(moved.x,-moved.y);
}
/** The disk across the light of view-space direction l, of radius \`radius\`, laid along the light on the plane of normal n at
 *  the point \`at\` of pixel p: the ellipse it is in the screen, as the symmetric matrix that takes the unit disk to it — its
 *  axes' lengths stretch along its own axes —, in the columns xy and zw. The matrix moves smoothly with the light, the plane and
 *  the eye, where the axes themselves turn at once on an ellipse near a circle: the weights it gives never jump. */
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
/** The direction toward the sun of \`layer\` in view space. */
fn pnLight(layer:i32)->vec3f{
 let sun=dn.suns[layer].xyz;
 return normalize(vec3f(dot(dn.row0.xyz,sun),dot(dn.row1.xyz,sun),dot(dn.row2.xyz,sun)));
}
/** A pixel under a sun: its view depth (0 for the sky, and past the view), its normal, the share it keeps, and the pixels the axes of
 *  its own penumbra reach, the major and the minor — 0 where it stopped at no occluder: lit, or in a shadow laid into the mask after
 *  the projection. */
struct PnPixel{z:f32,n:vec3f,share:f32,reach:vec2f,}
fn pnPixelOf(q:vec2i,layer:i32,l:vec3f)->PnPixel{
 var r:PnPixel;
 if(any(q<dn.rect.xy)||any(q>=dn.rect.zw)){return r;}
 let depth=textureLoad(dnDepth,q,0);
 if(depth<=0.0){return r;}
 r.z=dnViewZ(depth);
 r.n=dnNormalView(q);
 r.share=textureLoad(dnSrc,q,layer,0).r;
 if(r.share<1.0){
  let distance=textureLoad(dnSrc,q,dn.extra.y+layer,0).r;
  if(distance>0.0){r.reach=distance*dn.suns[layer].w*pnAxes(pnEllipse(q,pnPoint(q,r.z),r.n,l,1.0));}
 }
 return r;
}
/** The weight of the surface at the pixel q (view depth zq, normal nq) for one of depth z, normal n, plane offset \`plane\`. */
fn pnSame(plane:f32,z:f32,n:vec3f,q:vec2i,zq:f32,nq:vec3f)->f32{
 return exp(-dnPlaneError(plane,z,n,q,zq)*DN_DEPTH_SHARPNESS)*pow(max(dot(n,nq),0.0),DN_NORMAL_POWER);
}
/** Where the cells of the band lie in the cells' image: the quads and, under them, the cells of 4 pixels, then those of 8 beside. */
fn pnCellOrigin(band:u32)->vec2i{return vec2i(select(0,2*dnTilesX(),band==3u),select(0,4*dnTilesY(),band>1u));}
/** The layer of the cells' image the surface \`surface\` (0 or 1) of the cells of the sun of \`layer\` lies in. */
fn pnCellLayer(layer:i32,surface:u32)->i32{return 2*layer+i32(surface);}
/** The part of a shadow of size \`size\` that stands before the band's: a sun an occluder that near hides was not hidden by one far
 *  behind it. 0 for a penumbra near the band's own width, 1 for one less than half as wide. */
fn pnNarrower(size:f32,band:u32)->f32{return select(saturate(1.25*log2(f32(2u<<band)/max(size,1e-3))-0.5),0.0,band==0u);}
/** Where a surface of a cell stands: its depth (0 for none), its normal and its place in the cell, those of one of its pixels; and
 *  \`more\`, whether the cell holds a second one. */
struct PnFace{z:f32,n:vec3f,place:vec2u,more:bool,}
/** The bit of a cell's place that tells its second surface; a quad's, of its third word. */
const PN_MORE:u32=64u;
const PN_QUAD_MORE:u32=0x80000000u;
/** What the pixels of a surface of a cell of 4 or 8 pixels hold of the whole cell on average: \`masses\`, the light kept, what the band's
 *  occluders take, what the narrower bands' occluders take, and what shadows laid after the projection take; and the major axis of the
 *  band's penumbras, the inverse of the mean of its inverses: one far past the widest, held to it, makes a nearer's no longer. */
struct PnCell{masses:vec4f,reach:f32,}
fn pnPackCell(f:PnFace,c:PnCell)->vec4u{
 let place=f.place.x|(f.place.y<<3u)|select(0u,PN_MORE,f.more);
 return vec4u(bitcast<u32>(f.z),pack2x16snorm(octEncode(f.n)),pack4x8unorm(c.masses),pack2x16float(vec2f(c.reach,f32(place))));
}
fn pnUnpackCell(w:vec4u)->PnCell{return PnCell(unpack4x8unorm(w.z),unpack2x16float(w.w).x);}
/** What a surface of a quad holds, a cell of 2 × 2 pixels that keeps each: the pixels that lie on it (\`cover\`, 1 or 0 each) and their
 *  shares; and of their shadow, the part of the shadows laid after the projection (\`laid\`), of the rest the part of the bands past the
 *  second (\`wide\`), of the rest again the second band's (\`second\`); with the major axes of the first two bands' penumbras (\`PnCell\`). */
struct PnQuad{cover:vec4f,shares:vec4f,laid:f32,wide:f32,second:f32,reach:vec2f,}
/** The steps a quad keeps a reach in, from half a pixel, 78 as the reach doubles: under a hundredth more from each to the next. */
const PN_QUAD_REACH:f32=78.0;
fn pnQuadReach(reach:f32)->u32{return u32(clamp(round(log2(max(reach,0.5)*2.0)*PN_QUAD_REACH),0.0,1023.0));}
fn pnQuadReachOf(step:u32)->f32{return 0.5*exp2(f32(step&1023u)/PN_QUAD_REACH);}
fn pnPackQuad(f:PnFace,c:PnQuad)->vec4u{
 let n=vec2u(round((octEncode(f.n)*0.5+0.5)*2047.0));
 let covers=vec4u(c.cover)*vec4u(1u,2u,4u,8u);
 return vec4u(
  bitcast<u32>(f.z),
  pack4x8unorm(c.shares),
  n.x|(n.y<<11u)|(u32(round(c.wide*63.0))<<22u)|(u32(round(c.laid*7.0))<<28u)|select(0u,PN_QUAD_MORE,f.more),
  pnQuadReach(c.reach.x)|(pnQuadReach(c.reach.y)<<10u)|(u32(round(c.second*63.0))<<20u)|(f.place.x<<26u)|(f.place.y<<27u)|((covers.x|covers.y|covers.z|covers.w)<<28u),
 );
}
fn pnUnpackQuad(w:vec4u)->PnQuad{
 return PnQuad(
  vec4f((vec4u(w.w)>>vec4u(28u,29u,30u,31u))&vec4u(1u)),
  unpack4x8unorm(w.y),
  f32((w.z>>28u)&7u)/7.0,
  f32((w.z>>22u)&63u)/63.0,
  f32((w.w>>20u)&63u)/63.0,
  vec2f(pnQuadReachOf(w.w),pnQuadReachOf(w.w>>10u)),
 );
}
/** Where the surface of a cell of the band stands: a quad's, of the first two. */
fn pnFaceOf(w:vec4u,band:u32)->PnFace{
 if(band<2u){
  let n=vec2f(f32(w.z&2047u),f32((w.z>>11u)&2047u))/2047.0*2.0-1.0;
  return PnFace(bitcast<f32>(w.x),octDecode(n),vec2u((w.w>>26u)&1u,(w.w>>27u)&1u),(w.z&PN_QUAD_MORE)!=0u);
 }
 let place=u32(unpack2x16float(w.w).y);
 return PnFace(bitcast<f32>(w.x),octDecode(unpack2x16snorm(w.y)),vec2u(place&7u,(place>>3u)&7u),(place&PN_MORE)!=0u);
}
`,
)
