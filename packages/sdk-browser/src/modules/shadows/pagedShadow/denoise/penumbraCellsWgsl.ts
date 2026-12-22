/**
 * THE CELLS THE WIDE PENUMBRAS ARE GATHERED OVER (`penumbraWgsl.ts`): the pixels of a tile averaged into cells of 2, 4 and 8 pixels, a
 * band of penumbras each (`penumbraBandsWgsl.ts`), so that a pixel under a penumbra of 32 pixels reads some seventy cells that hold every
 * pixel under it, where as many taps among three thousand pixels miss a post, or an occluder, whole.
 *
 * A cell holds one surface, the one most of its pixels lie on: four cells merge about the one whose plane and normal the others
 * agree with the most, each weighed by that agreement, so that no shadow crosses a silhouette. It keeps the light the pixels hold,
 * and of the shadow what the band's own occluders take, by their distance, apart from the rest.
 *
 * Run over the tiles the marks found within the reach of a wide penumbra (`dnSources`), once a tile a sun: 64 pixels read, 21 cells written.
 */
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { CELLS_BINDING, DENOISE_PARAMS_WGSL } from './denoiseWgsl.ts'
import { PENUMBRA_SURFACE_WGSL } from './penumbraSurfaceWgsl.ts'

const PENUMBRA_CELLS_WGSL = /* wgsl */ `
@group(0) @binding(${CELLS_BINDING.cells}) var pnCells:texture_storage_2d_array<rgba32uint,write>;
@group(0) @binding(${CELLS_BINDING.sources}) var<storage,read> pnSources:array<u32>;
/** The cells being merged, each at its first pixel: its surface (normal, depth) and place; the light kept and the laid shadows'; and
 *  of each wide band its occluders' part, that times their reach, and the narrower bands' part. */
var<workgroup> pnSurface:array<vec4f,64>;
var<workgroup> pnLight1:array<vec3f,64>;
var<workgroup> pnBlocked:array<vec3f,64>;
var<workgroup> pnReached:array<vec3f,64>;
var<workgroup> pnHidden:array<vec3f,64>;
/** The pixel \`at\` of the tile whose first pixel is \`first\`, as a cell of its own. Its reach is held where the minor axis of
 *  its ellipse, too, is past the widest: the filter holds each axis to it apart. */
fn pnLeaf(first:vec2i,at:u32,layer:i32,l:vec3f){
 let r=pnPixelOf(first+vec2i(i32(at&7u),i32(at>>3u)),layer,l);
 pnSurface[at]=vec4f(r.n,r.z);
 let dark=1.0-r.share;
 var blocked=vec3f(0.0);
 var hidden=vec3f(0.0);
 if(r.reach>0.0){
  for(var b=1u;b<PN_BANDS;b++){
   blocked[b-1u]=dark*pnBandPart(r.reach,b);
   hidden[b-1u]=dark*pnNarrower(r.reach,b);
  }
 }
 let there=r.z!=0.0;
 pnLight1[at]=select(vec3f(0.0),vec3f(r.share,select(dark,0.0,r.reach>0.0),f32(at)),there);
 pnBlocked[at]=select(vec3f(0.0),blocked,there);
 pnReached[at]=select(vec3f(0.0),blocked*min(r.reach,PN_REACH/PN_LEAST_COSINE),there);
 pnHidden[at]=select(vec3f(0.0),hidden,there);
}
/** Merges the four cells of half the band's side at the cell \`cell\` of the tile, in the place of the first. */
fn pnMerge(first:vec2i,cell:vec2u,band:u32){
 let side=1u<<(band-1u);
 let base=(cell.y*16u+cell.x*2u)*side;
 var best=0u;
 var most=-1.0;
 var weights=vec4f(0.0);
 for(var i=0u;i<4u;i++){
  let a=pnSurface[base+((i>>1u)*8u+(i&1u))*side];
  if(a.w==0.0){continue;}
  let ia=u32(pnLight1[base+((i>>1u)*8u+(i&1u))*side].z);
  let plane=dnPlaneOffset(a.w,a.xyz,first+vec2i(i32(ia&7u),i32(ia>>3u)));
  var w=vec4f(0.0);
  for(var j=0u;j<4u;j++){
   let b=pnSurface[base+((j>>1u)*8u+(j&1u))*side];
   if(b.w==0.0){continue;}
   let ib=u32(pnLight1[base+((j>>1u)*8u+(j&1u))*side].z);
   w[j]=pnSame(plane,a.w,a.xyz,first+vec2i(i32(ib&7u),i32(ib>>3u)),b.w,b.xyz);
  }
  let agreed=dot(w,vec4f(1.0));
  if(agreed>most){most=agreed;best=i;weights=w;}
 }
 let kept=base+((best>>1u)*8u+(best&1u))*side;
 var normal=vec3f(0.0);
 var light=vec2f(0.0);
 var blocked=vec3f(0.0);
 var reached=vec3f(0.0);
 var hidden=vec3f(0.0);
 for(var j=0u;j<4u;j++){
  let at=base+((j>>1u)*8u+(j&1u))*side;
  let w=0.25*weights[j];
  normal+=w*pnSurface[at].xyz;
  light+=w*pnLight1[at].xy;
  blocked+=w*pnBlocked[at];
  reached+=w*pnReached[at];
  hidden+=w*pnHidden[at];
 }
 let place=pnLight1[kept].z;
 pnSurface[base]=vec4f(normal/max(length(normal),1e-20),pnSurface[kept].w);
 pnLight1[base]=vec3f(light,place);
 pnBlocked[base]=blocked;
 pnReached[base]=reached;
 pnHidden[base]=hidden;
}
/** The merged cell \`cell\` of the band, as the filter reads it. */
fn pnMerged(cell:vec2u,band:u32)->vec4u{
 let side=1u<<band;
 let at=(cell.y*8u+cell.x)*side;
 let place=u32(pnLight1[at].z);
 let blocked=pnBlocked[at][band-1u];
 let within=(place&7u)%side+8u*((place>>3u)%side);
 return pnPackCell(PnCell(pnSurface[at].w,pnSurface[at].xyz,within,vec4f(pnLight1[at].x,blocked,pnHidden[at][band-1u],pnLight1[at].y),pnReached[at][band-1u]/max(blocked,1e-20)));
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
  pnLeaf(first,at,layer,pnLight(layer));
  for(var band=1u;band<PN_BANDS;band++){
   workgroupBarrier();
   let across=8u>>band;
   if(at<across*across){
    let cell=vec2u(at%across,at/across);
    pnMerge(first,cell,band);
    textureStore(pnCells,pnCellOrigin(band)+tile*i32(across)+vec2i(cell),layer,pnMerged(cell,band));
   }
  }
  workgroupBarrier();
 }
}
`

/** The program of the reduction, on the bindings of `CELLS_BINDING` (`denoisePass.ts`). */
export const pagedShadowPenumbraCellsWgsl = () =>
  wgslProgram(PENUMBRA_CELLS_WGSL, [DENOISE_PARAMS_WGSL, PENUMBRA_SURFACE_WGSL])
