/**
 * THE CELLS THE PENUMBRAS ARE GATHERED OVER (`penumbraWgsl.ts`): the pixels of a tile gathered in quads of 2 × 2, which keep each pixel's
 * share for the first band and their average for the second, and averaged into cells of 4 and 8 pixels for the two wide ones
 * (`penumbraBandsWgsl.ts`), so that a pixel under a penumbra of 32 pixels reads some seventy cells that hold every pixel under it, where
 * as many taps among three thousand pixels miss a post, or an occluder, whole.
 *
 * A cell holds two surfaces: the one most of its pixels lie on, and the one most of the others do. A branch before a far ground is
 * the second of its cells wherever it falls in their grid, and its penumbra is as wide as the ground's. Four cells merge about the
 * surface whose plane and normal the others agree with the most, each weighed by that agreement, then about the next among what the
 * first left, so that no shadow crosses a silhouette; a third surface is dropped, and its pixels keep their own shares. A surface keeps the
 * light its pixels hold, and of the shadow what the band's own occluders take, by their distance, apart from the rest.
 *
 * Run over the tiles the marks found within the reach of a penumbra (`dnSources`), once a tile a sun: 64 pixels read, 21 cells of one
 * surface written, and the second of those that hold two.
 */
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { CELLS_BINDING, DENOISE_PARAMS_WGSL } from './denoiseWgsl.ts'
import { PENUMBRA_SURFACE_WGSL } from './penumbraSurfaceWgsl.ts'

const PENUMBRA_CELLS_WGSL = /* wgsl */ `
@group(0) @binding(${CELLS_BINDING.cells}) var pnCells:texture_storage_2d_array<rgba32uint,write>;
@group(0) @binding(${CELLS_BINDING.sources}) var<storage,read> pnSources:array<u32>;
/** The cells being merged, each at its first pixel, their second surfaces 64 further: the surface (normal, depth); the light kept, the
 *  laid shadows', the part of the cell it covers and its place in the tile; and of the two wide bands their occluders' part, that
 *  over their reach, and the narrower bands' part. A pixel's light holds its share and the axes of its penumbra. */
var<workgroup> pnSurface:array<vec4f,128>;
var<workgroup> pnLit:array<vec4f,128>;
var<workgroup> pnBlocked:array<vec4f,128>;
var<workgroup> pnHidden:array<vec2f,128>;
/** The place in those of the surface c of the four cells of \`half\` pixels from the one at \`base\`: the first surfaces, then the second. */
fn pnFrom(base:u32,half:u32,c:u32)->u32{return base+(((c>>1u)&1u)*8u+(c&1u))*half+64u*(c>>2u);}
/** What the pixels or the cells \`c\` of a cell weigh on each of its two surfaces, and the ones the surfaces are read at: 8 for none. */
struct PnMerge{first:array<f32,8>,second:array<f32,8>,at:vec2u,}
/** How the surfaces of the four cells from \`base\` merge: \`count\` of them, 4 for pixels and 8 for cells, that cover \`cover\` each. */
fn pnMergeOf(first:vec2i,base:u32,half:u32,count:u32,cover:array<f32,8>)->PnMerge{
 var agreed:array<f32,64>;
 var r:PnMerge;
 r.at=vec2u(8u);
 var most=0.0;
 for(var i=0u;i<count;i++){
  if(cover[i]<=0.0){continue;}
  let source=pnFrom(base,half,i);
  let a=pnSurface[source];
  let place=u32(pnLit[source].w);
  let plane=dnPlaneOffset(a.w,a.xyz,first+vec2i(i32(place&7u),i32(place>>3u)));
  var sum=0.0;
  for(var j=0u;j<count;j++){
   if(cover[j]<=0.0){continue;}
   let to=pnFrom(base,half,j);
   let b=pnSurface[to];
   let there=u32(pnLit[to].w);
   agreed[8u*i+j]=pnSame(plane,a.w,a.xyz,first+vec2i(i32(there&7u),i32(there>>3u)),b.w,b.xyz);
   sum+=agreed[8u*i+j]*cover[j];
  }
  if(sum>most){most=sum;r.at.x=i;}
 }
 if(r.at.x==8u){return r;}
 for(var j=0u;j<count;j++){r.first[j]=agreed[8u*r.at.x+j];}
 most=0.0;
 for(var i=0u;i<count;i++){
  // The surface of a pixel the first took half of is no other.
  if(cover[i]<=0.0||r.first[i]>0.5){continue;}
  var sum=0.0;
  for(var j=0u;j<count;j++){sum+=agreed[8u*i+j]*cover[j]*(1.0-r.first[j]);}
  if(sum>most){most=sum;r.at.y=i;}
 }
 if(r.at.y!=8u){for(var j=0u;j<count;j++){r.second[j]=agreed[8u*r.at.y+j]*(1.0-r.first[j]);}}
 return r;
}
/** Merges four pixels into the quad \`cell\` of the tile, and writes it. */
fn pnMergeQuad(first:vec2i,tile:vec2i,cell:vec2u,layer:i32){
 let base=cell.y*16u+cell.x*2u;
 var cover:array<f32,8>;
 var pixels:array<vec4f,4>;
 for(var j=0u;j<4u;j++){
  let at=pnFrom(base,1u,j);
  cover[j]=select(0.0,1.0,pnSurface[at].w!=0.0);
  pixels[j]=pnLit[at];
 }
 let merge=pnMergeOf(first,base,1u,4u,cover);
 var surfaces:array<vec4f,4>;
 for(var j=0u;j<4u;j++){surfaces[j]=pnSurface[pnFrom(base,1u,j)];}
 for(var s=0u;s<2u;s++){
  let kept=merge.at[s];
  let to=base+64u*s;
  if(kept==8u){
   pnSurface[to]=vec4f(0.0);
   pnLit[to]=vec4f(0.0);
   pnBlocked[to]=vec4f(0.0);
   pnHidden[to]=vec2f(0.0);
   if(s==0u){textureStore(pnCells,pnCellOrigin(1u)+tile*4+vec2i(cell),pnCellLayer(layer,0u),vec4u(0u));}
   continue;
  }
  var normal=vec3f(0.0);
  var q:PnQuad;
  // Of the shadow: the laid ones', the first two bands', the wider ones', and the first two bands' over their reaches.
  var laid=0.0;
  var narrow=vec2f(0.0);
  var past=0.0;
  var reached=vec2f(0.0);
  var light=0.0;
  var covered=0.0;
  var blocked=vec4f(0.0);
  var hidden=vec2f(0.0);
  for(var j=0u;j<4u;j++){
   let w=select(merge.first[j],merge.second[j],s==1u);
   if(w<=0.5){continue;}
   let pixel=pixels[j];
   normal+=surfaces[j].xyz;
   q.cover[j]=1.0;
   q.shares[j]=pixel.x;
   covered+=0.25;
   light+=0.25*pixel.x;
   let dark=1.0-pixel.x;
   if(pixel.y<=0.0){laid+=dark;continue;}
   let size=pnSize(pixel.yz);
   let parts=dark*vec4f(pnBandPart(size,0u),pnBandPart(size,1u),pnBandPart(size,2u),pnBandPart(size,3u));
   narrow+=parts.xy;
   past+=parts.z+parts.w;
   reached+=parts.xy/pixel.y;
   blocked+=0.25*vec4f(parts.zw,parts.zw/pixel.y);
   hidden+=0.25*dark*vec2f(pnNarrower(size,2u),pnNarrower(size,3u));
  }
  let near=narrow.x+narrow.y;
  let face=PnFace(surfaces[kept].w,normal/max(length(normal),1e-20),vec2u(kept&1u,kept>>1u),s==0u&&merge.at.y!=8u);
  q.laid=laid/max(laid+near+past,1e-20);
  q.wide=past/max(near+past,1e-20);
  q.second=narrow.y/max(near,1e-20);
  q.reach=narrow/max(reached,vec2f(1e-20));
  textureStore(pnCells,pnCellOrigin(1u)+tile*4+vec2i(cell),pnCellLayer(layer,s),pnPackQuad(face,q));
  pnSurface[to]=vec4f(face.n,face.z);
  pnLit[to]=vec4f(light,0.25*laid,covered,f32(base+(kept>>1u)*8u+(kept&1u)));
  pnBlocked[to]=blocked;
  pnHidden[to]=hidden;
 }
}
/** Merges the four cells of half the band's side into the cell \`cell\` of the tile, and writes it. */
fn pnMergeCell(first:vec2i,tile:vec2i,cell:vec2u,band:u32,layer:i32){
 let half=1u<<(band-1u);
 let side=2u*half;
 let base=(cell.y*8u+cell.x)*side;
 var cover:array<f32,8>;
 for(var j=0u;j<8u;j++){cover[j]=pnLit[pnFrom(base,half,j)].z;}
 let merge=pnMergeOf(first,base,half,8u,cover);
 var normal:array<vec3f,2>;
 var depth=vec2f(0.0);
 var place=vec2f(0.0);
 var lit:array<vec3f,2>;
 var blocked:array<vec4f,2>;
 var hidden:array<vec2f,2>;
 for(var s=0u;s<2u;s++){
  if(merge.at[s]==8u){continue;}
  let kept=pnFrom(base,half,merge.at[s]);
  depth[s]=pnSurface[kept].w;
  place[s]=pnLit[kept].w;
  for(var j=0u;j<8u;j++){
   let w=0.25*select(merge.first[j],merge.second[j],s==1u);
   if(w<=0.0||cover[j]<=0.0){continue;}
   let source=pnFrom(base,half,j);
   normal[s]+=w*cover[j]*pnSurface[source].xyz;
   lit[s]+=w*pnLit[source].xyz;
   blocked[s]+=w*pnBlocked[source];
   hidden[s]+=w*pnHidden[source];
  }
 }
 let b=band-2u;
 for(var s=0u;s<2u;s++){
  let to=base+64u*s;
  let n=normal[s]/max(length(normal[s]),1e-20);
  pnSurface[to]=vec4f(n,depth[s]);
  pnLit[to]=vec4f(lit[s],place[s]);
  pnBlocked[to]=blocked[s];
  pnHidden[to]=hidden[s];
  if(s==1u&&depth.y==0.0){continue;}
  let at=u32(place[s]);
  let masses=vec4f(lit[s].x,blocked[s][b],hidden[s][b],lit[s].y);
  let face=PnFace(depth[s],n,vec2u(at&7u,at>>3u)%side,s==0u&&depth.y!=0.0);
  let c=PnCell(masses,blocked[s][b]/max(blocked[s][b+2u],1e-20));
  textureStore(pnCells,pnCellOrigin(band)+tile*i32(8u>>band)+vec2i(cell),pnCellLayer(layer,s),pnPackCell(face,c));
 }
}
@compute @workgroup_size(64)
fn pagedShadowPenumbraCells(@builtin(workgroup_id) wid:vec3u,@builtin(local_invocation_index) at:u32){
 let i=wid.y*DN_LIST_ROW+wid.x;
 if(i>=pnSources[1]){return;}
 let index=i32(pnSources[2u+i]);
 let tile=vec2i(index%dnTilesX(),index/dnTilesX());
 let first=dn.rect.xy+tile*DN_TILE;
 for(var layer=0;layer<min(dn.extra.x,PN_SUNS);layer++){
  if(!(dn.suns[layer].w>0.0)){continue;}
  let r=pnPixelOf(first+vec2i(i32(at&7u),i32(at>>3u)),layer,pnLight(layer));
  pnSurface[at]=vec4f(r.n,r.z);
  pnLit[at]=vec4f(r.share,r.reach,f32(at));
  workgroupBarrier();
  if(at<16u){pnMergeQuad(first,tile,vec2u(at&3u,at>>2u),layer);}
  workgroupBarrier();
  if(at<4u){pnMergeCell(first,tile,vec2u(at&1u,at>>1u),2u,layer);}
  workgroupBarrier();
  if(at==0u){pnMergeCell(first,tile,vec2u(0u),3u,layer);}
  workgroupBarrier();
 }
}
`

/** The program of the reduction, on the bindings of `CELLS_BINDING` (`denoisePass.ts`). */
export const pagedShadowPenumbraCellsWgsl = () =>
  wgslProgram(PENUMBRA_CELLS_WGSL, [DENOISE_PARAMS_WGSL, PENUMBRA_SURFACE_WGSL])
