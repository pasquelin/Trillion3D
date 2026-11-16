import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'

/**
 * THE PROBE'S HORIZON ON ITS OCTAHEDRON (#1598), made once a probe by its workgroup (`spFillHorizon`, before a barrier): whether a pixel the
 * probe stands for asks light along each corner of the `G × G` texels (`spPdfWanted`, the ball round their normals: on a flat face its
 * plane, exactly), `(G + 1)²` words; none for a probe on no lit surface. A texel is whole (`spTexelWhole`) where its four corners are asked.
 * A ray of a whole texel lands in a whole texel or its own (`spLanding`, the composite's), and the conversion projects a texel the horizon cuts by the
 * basis of its part above it (`spTexelBasis`): so the light of the directions above the horizon is read at those directions, and nothing
 * below it. Cost: `(G + 1)²` corner tests a probe (a decode and a dot each), in each of the two kernels.
 */
export const SP_HORIZON = wgslBlock(
  'SP_HORIZON',
  [],
  `const SP_CORNERS:u32=(SP_GATHER+1u)*(SP_GATHER+1u);
var<workgroup> spCornerWanted:array<u32,SP_CORNERS>;
fn spFillHorizon(index:u32,valid:bool,lane:u32){
 for(var c=lane;c<SP_CORNERS;c+=SP_RAYS){
  let corner=vec2f(f32(c%(SP_GATHER+1u)),f32(c/(SP_GATHER+1u)));
  spCornerWanted[c]=select(0u,1u,valid&&spPdfWanted(index,equalAreaDecode(corner/f32(SP_GATHER))));
 }
}
/** How many of the four corners of texel \`t\` a pixel of the probe asks light along. */
fn spTexelCorners(t:vec2u)->u32{
 let i=t.y*(SP_GATHER+1u)+t.x;
 return spCornerWanted[i]+spCornerWanted[i+1u]+spCornerWanted[i+SP_GATHER+1u]+spCornerWanted[i+SP_GATHER+2u];
}
fn spTexelWhole(t:vec2u)->bool{return spTexelCorners(t)==4u;}
/** The texel a ray at \`texel\` (its point in texels, less a half) lands in, \`picked\` the one its noise picked: that one where it and the ray's
 *  own are whole, the ray's own else. */
fn spLanding(texel:vec2f,picked:vec2u)->vec2u{
 let own=min(vec2u(texel+vec2f(0.5)),vec2u(SP_GATHER-1u));
 return select(own,picked,spTexelWhole(own)&&spTexelWhole(picked));
}`,
)

/** THE BASIS A TEXEL'S LIGHT IS PROJECTED WITH (`spTexelBasis`, #1598): its centre's where it is whole (`SP_HORIZON`); where the horizon
 *  cuts it, the mean of the basis over its part above the horizon, sixteen directions of it at the centres of its four by four cells,
 *  those a pixel asks: its light came from there alone (the rays below are cast nowhere, and none of a whole texel lands in it), and read
 *  at its centre — on the horizon of a flat probe, or under it — the light of the grazing directions was taken from straight beside or
 *  below the surface; none where no pixel asks any of it, nothing below the plane read. Cost: sixteen decodes and horizon tests a texel the
 *  horizon cuts (on a flat probe 16 of its 64), with the basis of those above it; a texel wholly below no basis (it had one); a whole one
 *  its centre's, as before. */
export const SP_TEXEL_BASIS = wgslBlock(
  'SP_TEXEL_BASIS',
  [SP_HORIZON],
  `fn spTexelBasis(index:u32,t:vec2u)->array<f32,9>{
 let side=f32(SP_GATHER);
 let centre=equalAreaDecode((vec2f(t)+vec2f(0.5))/side);
 let corners=spTexelCorners(t);
 if(corners==4u){return spBasis(centre);}
 var sum=array<f32,9>(0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0,0.0);
 if(corners==0u&&!spPdfWanted(index,centre)){return sum;}
 var held=0.0;
 for(var s=0u;s<16u;s++){
  let d=equalAreaDecode((vec2f(t)+(vec2f(f32(s%4u),f32(s/4u))+vec2f(0.5))*0.25)/side);
  if(!spPdfWanted(index,d)){continue;}
  let b=spBasis(d);
  for(var k=0u;k<9u;k++){sum[k]+=b[k];}
  held+=1.0;
 }
 for(var k=0u;k<9u;k++){sum[k]/=max(held,1.0);}
 return sum;
}`,
)
