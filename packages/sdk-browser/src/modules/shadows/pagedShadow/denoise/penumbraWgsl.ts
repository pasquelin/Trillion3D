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
 * (`../projection/projectionEntryWgsl.ts`). Each shadowed pixel spreads its shadow by its own occluder's distance: over the ellipse the
 * sun's disk, that distance times the tangent of its angular radius, is on the surface in the screen (`pnEllipse`), each axis held to
 * `PN_REACH` pixels, less the spread the filtered read gave the edge already. A pixel sums what the shadows about it spread onto it, and
 * the light within the mean of their reaches; its share is that light over the two. An occluder far behind a near one's edge so
 * adds the little it takes there, and does not widen that edge; and no share steps as either moves.
 *
 * The penumbras are told apart in bands by their reach (`penumbraBandsWgsl.ts`), each gathered over cells of a quarter of its widest: the
 * pixels themselves under 4 pixels, their averages past (`penumbraCellsWgsl.ts`), some seventy cells at every width. Every pixel under a
 * penumbra is in one: a post thinner than any spacing of taps is averaged with the rest. A pixel no penumbra reaches, and one whose own
 * is under half a pixel, keeps the share the filtered read gave it: the contact stays hard. Nothing in it is random: the same image gives the same
 * shadow, and a jittered one a shadow moved by its own jitter alone.
 *
 * The cells are weighed by the plane of the pixel's surface and its normal, so a penumbra never spreads onto another surface. One
 * filter pass over the tiles a penumbra reaches (`dnPenumbraBands`, `denoiseTilesWgsl.ts`) and the copy of them back into the mask, as the
 * denoise's (`denoisePass.ts`); a sun past `PENUMBRA_SUNS`, or of no disk, keeps its edge. A group reads the cells about its tile once
 * into its own memory, for its 64 pixels: a pixel's reads are 4 pixels' share, distance, depth and normal for the narrow band, 1 to 3
 * cells for each other.
 */
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { PI } from '../../../../../../math/src/wgsl/constants.ts'
import { DENOISE_BINDING, DENOISE_LIST_WGSL } from './denoiseWgsl.ts'
import {
  DENOISE_FORMAT,
  DENOISE_GROUP,
} from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { PENUMBRA_SURFACE_WGSL } from './penumbraSurfaceWgsl.ts'

/** The most cells a side a group holds: those of the narrow band, its own 8 pixels and 4 on each side (`pnAround`). */
const PN_SIDE = DENOISE_GROUP + 2 * 4

const PENUMBRA_WGSL = /* wgsl */ `
@group(0) @binding(${DENOISE_BINDING.orig}) var pnCells:texture_2d_array<u32>;
@group(0) @binding(${DENOISE_BINDING.result}) var dnOut:texture_storage_2d_array<${DENOISE_FORMAT.penumbra},write>;
/** The cells on each side of a pixel's own the band is gathered over: its widest reach is 4.3 cells and half of one, from a pixel that
 *  lies up to half a cell off its cell's centre, but in the narrow band. */
fn pnAround(band:u32)->i32{return select(5,4,band==0u);}
/** The square of the radius, in pixels, of the disk that spreads an edge as the filtered read's own window did already, taken off
 *  the disk's: the two spreads add as squares. The window's variance is 10/12 of a texel's square, a disk's a quarter of its
 *  radius's: 0.4 to 1.5 for texels of a third to two thirds of a pixel, 0.9 on average. A cell, a pixel's too, spreads what it
 *  averages as well, by a third of its side's square: the narrow penumbras keep their exact width on average. */
const PN_FILTER_SPREAD:f32=0.9;
const PN_CELL_SPREAD:f32=1.0/3.0;
/** The weight a pixel's own share keeps beside its cells': all of it where no cell holds its surface. */
const PN_OWN:f32=0.002;
/** The band's cells about the tile: the normal and the depth of each, 0 for none; and its masses (\`PnCell\`), its reach, its place. */
var<workgroup> pnNear:array<vec4f,${PN_SIDE * PN_SIDE}>;
var<workgroup> pnHeld:array<vec3u,${PN_SIDE * PN_SIDE}>;
/** The cells a side the group holds of the band. */
fn pnSide(band:u32)->i32{return DN_TILE/pnCell(band)+2*pnAround(band);}
/** Reads the cell \`at\` of those the group of the tile \`tile\` holds of the band. */
fn pnGather(tile:vec2i,at:i32,band:u32,layer:i32,l:vec3f){
 let side=pnSide(band);
 let cell=tile*(DN_TILE/pnCell(band))+vec2i(at%side,at/side)-vec2i(pnAround(band));
 pnNear[at]=vec4f(0.0);
 if(any(cell<vec2i(0))||any(cell*pnCell(band)>=dn.rect.zw-dn.rect.xy)){return;}
 var c:PnCell;
 if(band==0u){
  let r=pnPixelOf(dn.rect.xy+cell,layer,l);
  let dark=1.0-r.share;
  let blocked=select(0.0,dark*pnBandPart(r.reach,0u),r.reach>0.0);
  c=PnCell(r.z,r.n,0u,vec4f(r.share,blocked,0.0,select(dark,0.0,r.reach>0.0)),r.reach);
 }else{
  c=pnUnpackCell(textureLoad(pnCells,pnCellOrigin(band)+cell,layer,0));
 }
 pnNear[at]=vec4f(c.n,c.z);
 pnHeld[at]=vec3u(pack4x8unorm(c.masses),bitcast<u32>(c.reach),c.place);
}
/** The ellipse of a pixel's surface: of the screen's plane, the direction of its major axis as the products of its two coordinates
 *  (xx, xy, yy), and the length of its minor axis over the major's. Where the two are alike the direction turns at once, and weighs
 *  nothing. */
struct PnShape{along:vec3f,ratio:f32,}
fn pnShapeOf(e:vec4f)->PnShape{
 let axes=pnAxes(e);
 let apart=max(axes.x-axes.y,1e-6*axes.x);
 return PnShape(vec3f(e.x-axes.y,e.y,e.w-axes.y)/apart,axes.y/axes.x);
}
/** What the cell of side \`side\` at the offset \`o\` takes of a disk whose major axis reaches \`reach\` pixels: the part of the cell
 *  under its ellipse, over the ellipse's area. Both axes are held to the reach apart, and the narrower to what a cell resolves. */
fn pnTaken(o:vec2f,reach:f32,side:f32,shape:PnShape)->f32{
 let spread=PN_FILTER_SPREAD+PN_CELL_SPREAD*side*side;
 let least=select(0.0,0.25*side*side,side>1.0);
 let major=min(reach,PN_REACH);
 let minor=min(reach*shape.ratio,PN_REACH);
 let squares=max(vec2f(major*major,minor*minor)-spread,vec2f(max(least,1e-6)));
 let far=dot(o,o);
 let along=shape.along.x*o.x*o.x+2.0*shape.along.y*o.x*o.y+shape.along.z*o.y*o.y;
 let out=sqrt(along/squares.x+max(far-along,0.0)/squares.y);
 let rim=select(sqrt(far)*(1.0/max(out,1e-6)-1.0),sqrt(squares.y),far<1e-6);
 return saturate(rim/side+0.5)*side*side/(PI*sqrt(squares.x*squares.y)+0.5*side*side);
}
/** What a pixel gathers: the shadow spread onto it, and that times the light it stands against and the laid shadows there. */
struct PnSum{shadow:f32,light:f32,laid:f32,}
/** The part of the light around the pixel p a near occluder leaves, over its 3 × 3 pixels. */
fn pnOpen(p:vec2i,layer:i32)->f32{
 var sum=0.0;
 for(var j=-1;j<=1;j++){
  for(var i=-1;i<=1;i++){sum+=textureLoad(dnSrc,dnClampTo(p+vec2i(i,j)),layer,0).r;}
 }
 return sum/9.0;
}
/** Adds the band to what the pixel p of the group's tile \`tile\` gathers: its surface of depth z, normal n and plane offset \`plane\`. */
fn pnAddBand(sum:PnSum,p:vec2i,tile:vec2i,band:u32,layer:i32,plane:f32,z:f32,n:vec3f,shape:PnShape)->PnSum{
 let cells=pnCell(band);
 let side=f32(cells);
 let widest=pnBandRange(band).y+0.5*side;
 let own=(p-dn.rect.xy)/cells;
 let start=own-tile*(DN_TILE/cells);
 let across=pnSide(band);
 let around=pnAround(band);
 let centre=vec2f(p-dn.rect.xy-own*cells)+0.5-0.5*side;
 var shadow=0.0;
 var reached=0.0;
 for(var j=0;j<=2*around;j++){
  for(var i=0;i<=2*around;i++){
   let at=(start.y+j)*across+start.x+i;
   let held=pnHeld[at];
   if(pnNear[at].w==0.0||(held.x&0xff00u)==0u){continue;}
   let step=vec2i(i,j)-vec2i(around);
   let o=vec2f(step)*side-centre;
   if(dot(o,o)>widest*widest){continue;}
   let reach=bitcast<f32>(held.y);
   let taken=pnTaken(o,reach,side,shape);
   if(taken<=0.0){continue;}
   let w=taken*unpack4x8unorm(held.x).y*pnCellSame(at,own+step,cells,plane,z,n);
   shadow+=w;
   reached+=w*reach;
  }
 }
 if(shadow<=0.0){return sum;}
 let reach=reached/shadow;
 var light=vec4f(0.0);
 for(var j=0;j<=2*around;j++){
  for(var i=0;i<=2*around;i++){
   let at=(start.y+j)*across+start.x+i;
   let held=pnHeld[at];
   if(pnNear[at].w==0.0||(held.x&0xffff00ffu)==0u){continue;}
   let step=vec2i(i,j)-vec2i(around);
   let o=vec2f(step)*side-centre;
   if(dot(o,o)>widest*widest){continue;}
   let taken=pnTaken(o,reach,side,shape);
   if(taken<=0.0){continue;}
   light+=taken*pnCellSame(at,own+step,cells,plane,z,n)*unpack4x8unorm(held.x);
  }
 }
 // A nearer occluder's shadow hides no light from the far one: it counts as lit for it, where the pixel is not under it itself.
 if(light.z>0.0){light.x+=light.z*pnOpen(p,layer);}
 return PnSum(sum.shadow+shadow,sum.light+shadow*light.x,sum.laid+shadow*light.w);
}
/** The weight of the surface of the cell \`at\` the group holds, the cell \`cell\` of side \`cells\` of the view, for the pixel's. */
fn pnCellSame(at:i32,cell:vec2i,cells:i32,plane:f32,z:f32,n:vec3f)->f32{
 let place=vec2i(i32(pnHeld[at].z&7u),i32(pnHeld[at].z>>3u));
 return pnSame(plane,z,n,dn.rect.xy+cell*cells+place,pnNear[at].w,pnNear[at].xyz);
}
/** The share the pixel keeps, of its own \`c\` and what it gathered. */
fn pnShare(c:f32,sum:PnSum)->f32{
 if(sum.shadow<=0.0){return c;}
 let own=PN_OWN;
 return (sum.light/sum.shadow+own*c)/((sum.light+sum.laid)/sum.shadow+sum.shadow+own);
}
@compute @workgroup_size(${DENOISE_GROUP},${DENOISE_GROUP},1)
fn pagedShadowDenoise(@builtin(workgroup_id) wid:vec3u,@builtin(local_invocation_id) lid:vec3u,@builtin(local_invocation_index) lane:u32){
 let slot=wid.y*DN_LIST_ROW+wid.x;
 if(slot>=dnList[0]){return;}
 let index=dnList[1u+slot];
 let tile=vec2i(i32(index)%dnTilesX(),i32(index)/dnTilesX());
 let p=dn.rect.xy+tile*DN_TILE+vec2i(lid.xy);
 let layer=i32(wid.z);
 let inside=dnInRect(p);
 var c=0.0;
 if(inside){c=textureLoad(dnSrc,p,layer,0).r;}
 // The copy pass, a sun past the penumbra's, and one of which no penumbra reaches the tile keep every share.
 let bands=select((dnFlags[index]>>(4u*u32(layer)))&15u,0u,dn.phase.y>0.5||layer>=PN_SUNS);
 if(bands!=0u){
  let l=pnLight(layer);
  let depth=textureLoad(dnDepth,min(p,dn.rect.zw-vec2i(1)),0);
  let seen=inside&&depth>0.0;
  let z=dnViewZ(depth);
  let n=dnNormalView(p);
  let plane=dnPlaneOffset(z,n,p);
  var shape:PnShape;
  if(seen){shape=pnShapeOf(pnEllipse(p,pnPoint(p,z),n,l,1.0));}
  var sum:PnSum;
  for(var band=0u;band<PN_BANDS;band++){
   if((bands&(1u<<band))==0u){continue;}
   workgroupBarrier();
   let count=pnSide(band)*pnSide(band);
   for(var at=i32(lane);at<count;at+=DN_TILE*DN_TILE){pnGather(tile,at,band,layer,l);}
   workgroupBarrier();
   if(seen){sum=pnAddBand(sum,p,tile,band,layer,plane,z,n,shape);}
  }
  c=pnShare(c,sum);
 }
 if(inside){textureStore(dnOut,p,layer,vec4f(c,0.0,0.0,1.0));}
}
`

/** The program of the suns' penumbra (`PENUMBRA_WGSL`), on the denoise's bindings of a suns' array, the cells in the place of the mask as
 *  the projection wrote it (`denoisePass.ts`). */
export const pagedShadowPenumbraWgsl = () =>
  wgslProgram(PENUMBRA_WGSL, [DENOISE_LIST_WGSL, PENUMBRA_SURFACE_WGSL, PI])
