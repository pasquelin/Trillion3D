// What the penumbra's reduction (`penumbraCellsWgsl.ts`) and its filter (`penumbraWgsl.ts`) read of a pixel: its point, its normal, the
// share it keeps of a sun and how far its own penumbra reaches in the screen, by the ellipse the sun's disk is on its surface.
import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { octDecode, octEncode } from '../../../../../../math/src/wgsl/octahedral.ts'
import { DENOISE_GEOMETRY_WGSL, DENOISE_BINDING, PENUMBRA_SUNS } from './denoiseWgsl.ts'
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
/** A pixel under a sun: its view depth (0 for the sky, and past the view), its normal, the share it keeps, and the pixels its own
 *  penumbra reaches — 0 where it stopped at no occluder: lit, or in a shadow laid into the mask after the projection. */
struct PnPixel{z:f32,n:vec3f,share:f32,reach:f32,}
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
  if(distance>0.0){r.reach=distance*dn.suns[layer].w*pnAxes(pnEllipse(q,pnPoint(q,r.z),r.n,l,1.0)).x;}
 }
 return r;
}
/** The weight of the surface at the pixel q (view depth zq, normal nq) for one of depth z, normal n, plane offset \`plane\`. */
fn pnSame(plane:f32,z:f32,n:vec3f,q:vec2i,zq:f32,nq:vec3f)->f32{
 return exp(-dnPlaneError(plane,z,n,q,zq)*DN_DEPTH_SHARPNESS)*pow(max(dot(n,nq),0.0),DN_NORMAL_POWER);
}
/** Where the cells of the band lie in the cells' image: those of 2 pixels first, under them those of 4, then those of 8 beside. */
fn pnCellOrigin(band:u32)->vec2i{
 let across=dnTilesX();
 let down=(dn.rect.w-dn.rect.y+DN_TILE-1)/DN_TILE;
 return vec2i(select(0,2*across,band==3u),select(0,4*down,band>1u));
}
/** A cell of a band: the surface most of its pixels lie on, as the depth, the normal and the place (x+8y in the cell) of one of
 *  them, and what those pixels hold on average: \`masses\`, the light kept, what the band's occluders take, what the narrower bands'
 *  occluders take, and what shadows laid after the projection take; and the band's mean reach. */
struct PnCell{z:f32,n:vec3f,place:u32,masses:vec4f,reach:f32,}
fn pnPackCell(c:PnCell)->vec4u{
 return vec4u(bitcast<u32>(c.z),pack2x16snorm(octEncode(c.n)),pack4x8unorm(c.masses),pack2x16float(vec2f(c.reach,f32(c.place))));
}
fn pnUnpackCell(w:vec4u)->PnCell{
 let more=unpack2x16float(w.w);
 return PnCell(bitcast<f32>(w.x),octDecode(unpack2x16snorm(w.y)),u32(more.y),unpack4x8unorm(w.z),more.x);
}
/** What the bands' occluders take of the narrower bands' shadow: a sun an occluder that near hides was not hidden by one far behind it.
 *  0 for a penumbra near the band's own width, 1 for one less than half as wide. */
fn pnNarrower(reach:f32,band:u32)->f32{
 return select(saturate(1.25*log2(f32(2u<<band)/max(reach,1e-3))-0.5),0.0,band==0u);
}
`,
)
