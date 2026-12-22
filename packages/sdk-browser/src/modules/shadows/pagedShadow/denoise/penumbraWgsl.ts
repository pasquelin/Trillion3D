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
 * The penumbras are told apart in bands by their size (`pnSize`, `penumbraBandsWgsl.ts`), each gathered over cells of a quarter of its
 * widest: the pixels themselves under 4 pixels, their averages past (`penumbraCellsWgsl.ts`), as far as the major axis reaches. A long
 * and narrow ellipse, a disk on a ground seen from low, is of the size of its minor axis: its cells stay finer than it is narrow. Every
 * pixel under a penumbra is in a cell: a post thinner than any spacing of taps is averaged with the rest. A pixel no penumbra reaches,
 * and one whose own is under half a pixel, keeps the share the filtered read gave it: the contact stays hard. Nothing in it is random:
 * the same image gives the same shadow, and a jittered one a shadow moved by its own jitter alone.
 *
 * The cells are weighed by the plane of the pixel's surface and its normal, so a penumbra never spreads onto another surface; a cell
 * holds two, so a thin one is gathered wherever it falls in their grid. One filter pass over the tiles a penumbra reaches
 * (`dnPenumbraFlag`, `denoiseTilesWgsl.ts`) and the copy of them back into the mask, as the denoise's (`denoisePass.ts`); a sun past
 * `PENUMBRA_SUNS`, or of no disk, keeps its edge. A group reads the cells about its tile once into its own memory, for its 64 pixels:
 * those of the slanted box about the ellipses of all of them (`pnRegionOf`); a pixel then walks the cells of its own ellipse alone.
 */
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { PI } from '../../../../../../math/src/wgsl/constants.ts'
import { DENOISE_BINDING, DENOISE_LIST_WGSL } from './denoiseWgsl.ts'
import {
  DENOISE_FORMAT,
  DENOISE_GROUP,
} from '../../../../lighting/shadows/pagedShadow/denoise/denoiseHeld.ts'
import { PENUMBRA_SURFACE_WGSL } from './penumbraSurfaceWgsl.ts'

/** The cells a group holds of a band, 16 bytes each, in the 16 KiB of memory every device gives it, with what it bounds them by. */
const PN_HELD = 1000

/** `name`: what the cell of side `side` at the offset (x, y) takes of a disk whose axes reach `reach` pixels: the part of the cell
 *  under its ellipse, over the ellipse's area. The narrower axis is held to what a cell resolves. */
const taken = (name: string, T: 'f32' | 'vec4f') => /* wgsl */ `
fn ${name}(x:${T},y:${T},reach:vec2f,side:f32,along:vec3f)->${T}{
 let squares=max(reach*reach-(PN_FILTER_SPREAD+PN_CELL_SPREAD*side*side),vec2f(0.25*side*side));
 let far=x*x+y*y;
 let lengthwise=along.x*x*x+2.0*along.y*x*y+along.z*y*y;
 let out=sqrt(lengthwise/squares.x+max(far-lengthwise,${T}(0.0))/squares.y);
 let rim=select(sqrt(far)*(1.0/max(out,${T}(1e-6))-1.0),${T}(sqrt(squares.y)),far<${T}(1e-6));
 return saturate(rim/side+0.5)*(side*side/(PI*sqrt(squares.x*squares.y)+0.5*side*side));
}`

/** What the cells take of a disk, one at a time and the four pixels of a quad at once. */
const PENUMBRA_TAKEN_WGSL = wgslBlock(
  'PENUMBRA_TAKEN_WGSL',
  [PI],
  /* wgsl */ `
/** The square of the radius, in pixels, of the disk that spreads an edge as the filtered read's own window did already, taken off
 *  the disk's: the two spreads add as squares. The window's variance is 10/12 of a texel's square, a disk's a quarter of its
 *  radius's: 0.4 to 1.5 for texels of a third to two thirds of a pixel, 0.9 on average. A cell, a pixel's too, spreads what it
 *  averages as well, by a third of its side's square: the narrow penumbras keep their exact width on average. */
const PN_FILTER_SPREAD:f32=0.9;
const PN_CELL_SPREAD:f32=1.0/3.0;
${taken('pnTaken', 'f32')}
${taken('pnTakenPixels', 'vec4f')}
`,
)

const PENUMBRA_WGSL = /* wgsl */ `
@group(0) @binding(${DENOISE_BINDING.orig}) var pnCells:texture_2d_array<u32>;
@group(0) @binding(${DENOISE_BINDING.result}) var dnOut:texture_storage_2d_array<${DENOISE_FORMAT.penumbra},write>;
/** The weight a pixel's own share keeps beside its cells': all of it where no cell holds its surface. */
const PN_OWN:f32=0.002;
const PN_HELD:i32=${PN_HELD};
/** The band's cells the group holds, as their texels, the second surfaces past all the first (\`PnRegion\`). */
var<workgroup> pnHeld:array<vec4u,PN_HELD>;
/** What bounds them, in 64ths of a pixel from the tile's centre: how far down the ellipses of its pixels go, how far across, the
 *  tallest's slope below its height, and how far across they go from a line of that slope; the longest reach they
 *  hold, in 16ths, and whether one of them holds a second surface. */
var<workgroup> pnDown:atomic<u32>;
var<workgroup> pnAcross:atomic<u32>;
var<workgroup> pnLean:atomic<u32>;
var<workgroup> pnBeside:atomic<u32>;
var<workgroup> pnLongest:atomic<u32>;
var<workgroup> pnTwofold:atomic<u32>;
/** The side of the band's cells in their image, a quad's for the pixels of the first. */
fn pnGrid(band:u32)->i32{return pnCell(max(band,1u));}
/** The pixels the filter searches past a cell's centre to be sure of what it takes: half a cell, and the pixels of a quad. */
fn pnMargin(band:u32)->f32{return select(0.5*f32(pnCell(band)),1.25,band==0u);}
/** The ellipse of a pixel's surface: of the screen's plane, the direction of its major axis as the products of its two coordinates
 *  (xx, xy, yy), and the length of its minor axis over the major's. Where the two are alike the direction turns at once, and weighs
 *  nothing. */
struct PnShape{along:vec3f,ratio:f32,}
fn pnShapeOf(e:vec4f)->PnShape{
 let axes=pnAxes(e);
 let apart=max(axes.x-axes.y,1e-6*axes.x);
 return PnShape(vec3f(e.x-axes.y,e.y,e.w-axes.y)/apart,max(axes.y/axes.x,1e-3));
}
/** The axes of the ellipse whose major one reaches \`reach\` pixels, each held to the widest apart. */
fn pnHeldAxes(reach:f32,shape:PnShape)->vec2f{return min(vec2f(reach,reach*shape.ratio),vec2f(PN_REACH));}
/** The ellipse of axes \`axes\` as the products of its matrix by itself (xx, xy, yy): it goes the root of yy down. */
fn pnSquares(axes:vec2f,shape:PnShape)->vec3f{
 let s=axes*axes;
 return vec3f(s.y,0.0,s.y)+(s.x-s.y)*shape.along;
}
/** The longest major axis of the band's penumbras on a surface of the shape \`shape\` within the tile's own \`reach\`. */
fn pnBandReach(band:u32,reach:f32,shape:PnShape)->f32{
 return select(min(reach,f32(4u<<band)*PN_BAND_BLEND/shape.ratio),reach,band+1u==PN_BANDS);
}
/** The ellipse the pixel searches the band in, a cell's margin about it. */
fn pnField(band:u32,reach:f32,shape:PnShape)->vec3f{
 return pnSquares(max(pnHeldAxes(reach,shape),vec2f(0.5*f32(pnCell(band))))+pnMargin(band),shape);
}
fn pnFixed(v:f32)->u32{return u32(ceil(clamp(v,0.0,500.0)*64.0));}
/** The slope of the line its rows' middles lie on, from the vertical, as the whole number the lanes agree on. */
fn pnSlopeOf(field:vec3f)->u32{return u32(clamp(field.y/field.z,-15.0,15.0)*1024.0+16384.0);}
fn pnSlope()->f32{return (f32(atomicLoad(&pnLean)&0xffffu)-16384.0)/1024.0;}
/** The cells the group holds of a band: \`rows\` of \`columns\` from the row \`top\` of the tile's own first, each row's first where
 *  the box about the ellipses begins, \`slope\` pixels across a pixel down; and whether their second surfaces find room. */
struct PnRegion{top:i32,rows:i32,columns:i32,slope:f32,across:f32,side:f32,second:bool,}
fn pnRegionOf(band:u32)->PnRegion{
 var r:PnRegion;
 r.side=f32(pnGrid(band));
 let down=f32(atomicLoad(&pnDown))/64.0;
 let middle=0.5*f32(DN_TILE);
 r.top=i32(ceil((middle-down)/r.side-0.5));
 r.rows=min(i32(floor((middle+down)/r.side-0.5))-r.top+1,PN_HELD);
 let upright=f32(atomicLoad(&pnAcross))/64.0;
 let slanted=f32(atomicLoad(&pnBeside))/64.0;
 r.slope=select(0.0,pnSlope(),slanted<upright);
 r.across=min(upright,slanted);
 r.columns=min(i32(floor(2.0*r.across/r.side))+1,PN_HELD/max(r.rows,1));
 r.second=2*r.rows*r.columns<=PN_HELD;
 return r;
}
/** The first column, of the tile's own first, of the row \`row\` of the region. */
fn pnFirstOf(r:PnRegion,row:i32)->i32{
 let middle=0.5*f32(DN_TILE);
 let down=(f32(r.top+row)+0.5)*r.side-middle;
 return i32(ceil((middle+r.slope*down-r.across)/r.side-0.5));
}
/** The major axis of the band's penumbras a cell's texel holds, 0 for none. */
fn pnReachOf(w:vec4u,band:u32)->f32{
 if(band>1u){return select(0.0,unpack2x16float(w.w).x,(w.z&0xff00u)!=0u);}
 let c=pnUnpackQuad(w);
 let part=select(1.0-c.second,c.second,band==1u);
 return select(0.0,select(c.reach.x,c.reach.y,band==1u),part>0.0&&any(c.shares<c.cover));
}
/** Reads the cell \`at\` of the region of the group of the tile \`tile\`, and its second surface. */
fn pnGather(tile:vec2i,at:i32,r:PnRegion,band:u32,layer:i32){
 let side=pnGrid(band);
 let row=at/r.columns;
 let cell=tile*(DN_TILE/side)+vec2i(pnFirstOf(r,row)+at%r.columns,r.top+row);
 var first=vec4u(0u);
 var second=vec4u(0u);
 if(all(cell>=vec2i(0))&&all(cell*side<dn.rect.zw-dn.rect.xy)){
  let texel=pnCellOrigin(max(band,1u))+cell;
  first=textureLoad(pnCells,texel,pnCellLayer(layer,0u),0);
  if(r.second&&first.x!=0u&&pnFaceOf(first,band).more){
   second=textureLoad(pnCells,texel,pnCellLayer(layer,1u),0);
   atomicStore(&pnTwofold,1u);
  }
 }
 pnHeld[at]=first;
 if(r.second){pnHeld[at+r.rows*r.columns]=second;}
 atomicMax(&pnLongest,u32(ceil(16.0*max(pnReachOf(first,band),pnReachOf(second,band)))));
}
/** The pixel that gathers: its place, its surface's depth, normal, plane offset and ellipse. */
struct PnEye{p:vec2i,z:f32,n:vec3f,plane:f32,shape:PnShape,}
/** The weight, for the pixel's surface, of the surface \`w\` of the band's cell of first pixel q. */
fn pnCellSame(eye:PnEye,w:vec4u,q:vec2i,band:u32)->f32{
 let f=pnFaceOf(w,band);
 return pnSame(eye.plane,eye.z,eye.n,q+vec2i(f.place),f.z,f.n);
}
/** What the four pixels of a quad, its centre \`o\` pixels from the pixel's, take of a disk (\`pnTaken\`). */
fn pnTakenQuad(o:vec2f,axes:vec2f,along:vec3f)->vec4f{
 return pnTakenPixels(o.x+vec4f(-0.5,0.5,-0.5,0.5),o.y+vec4f(-0.5,-0.5,0.5,0.5),axes,1.0,along);
}
/** What the surface \`w\` of the cell of first pixel q, its centre \`o\` pixels from the pixel's, spreads onto the pixel: the shadow the
 *  band's penumbras take, and that over their major axis, held to \`most\`. */
fn pnShadowOf(w:vec4u,q:vec2i,o:vec2f,band:u32,most:f32,eye:PnEye)->vec2f{
 var taken=0.0;
 var reach=0.0;
 if(band<2u){
  // Every pixel lit.
  if(w.y==0xffffffffu){return vec2f(0.0);}
  let c=pnUnpackQuad(w);
  let dark=c.cover*(1.0-c.shares)*((1.0-c.laid)*(1.0-c.wide)*select(1.0-c.second,c.second,band==1u));
  if(dot(dark,vec4f(1.0))<=0.0){return vec2f(0.0);}
  reach=min(select(c.reach.x,c.reach.y,band==1u),most);
  let axes=pnHeldAxes(reach,eye.shape);
  if(band==0u){taken=dot(dark,pnTakenQuad(o,axes,eye.shape.along));}
  else{taken=0.25*dot(dark,vec4f(1.0))*pnTaken(o.x,o.y,axes,2.0,eye.shape.along);}
 }else{
  if((w.z&0xff00u)==0u){return vec2f(0.0);}
  let c=pnUnpackCell(w);
  reach=min(c.reach,most);
  taken=c.masses.y*pnTaken(o.x,o.y,pnHeldAxes(reach,eye.shape),f32(pnCell(band)),eye.shape.along);
 }
 if(taken<=0.0){return vec2f(0.0);}
 return vec2f(1.0,1.0/reach)*(taken*pnCellSame(eye,w,q,band));
}
/** What that surface holds of the ellipse of axes \`axes\` about the pixel: the light, the narrower bands' shadow and the laid ones'. */
fn pnLightOf(w:vec4u,q:vec2i,o:vec2f,band:u32,axes:vec2f,eye:PnEye)->vec3f{
 var held=vec3f(0.0);
 if(band<2u){
  let c=pnUnpackQuad(w);
  let lit=c.cover*c.shares;
  let dark=c.cover-lit;
  if(band==0u){
   let taken=pnTakenQuad(o,axes,eye.shape.along);
   held=vec3f(dot(taken,lit),0.0,dot(taken,dark)*c.laid);
  }else{
   let narrow=(1.0-c.laid)*(1.0-c.wide)*(1.0-c.second)*pnNarrower(pnSize(c.reach.x*vec2f(1.0,eye.shape.ratio)),1u);
   held=0.25*vec3f(dot(lit,vec4f(1.0)),dot(dark,vec4f(1.0))*vec2f(narrow,c.laid));
   held*=pnTaken(o.x,o.y,axes,2.0,eye.shape.along);
  }
 }else{
  if((w.z&0xffff00ffu)==0u){return held;}
  held=pnUnpackCell(w).masses.xzw*pnTaken(o.x,o.y,axes,f32(pnCell(band)),eye.shape.along);
 }
 if(held.x+held.y+held.z<=0.0){return vec3f(0.0);}
 return held*pnCellSame(eye,w,q,band);
}
/** What a pixel gathers: the shadow spread onto it, and that times the light it stands against, the narrower shadows' and the laid. */
struct PnSum{shadow:f32,light:f32,hidden:f32,laid:f32,}
/** The part of the light around the pixel p a near occluder leaves, over its 3 × 3 pixels. */
fn pnOpen(p:vec2i,layer:i32)->f32{
 var sum=0.0;
 for(var j=-1;j<=1;j++){
  for(var i=-1;i<=1;i++){sum+=textureLoad(dnSrc,dnClampTo(p+vec2i(i,j)),layer,0).r;}
 }
 return sum/9.0;
}
/** The rows of the region the ellipse \`field\` about the pixel \`at\` of the tile crosses, the last excluded. */
fn pnRows(r:PnRegion,field:vec3f,at:vec2f)->vec2i{
 let down=sqrt(field.z);
 return clamp(vec2i(i32(ceil((at.y-down)/r.side-0.5)),i32(floor((at.y+down)/r.side-0.5))+1)-r.top,vec2i(0),vec2i(r.rows));
}
/** The columns of the region's row \`row\`, whose first is the tile's \`begin\`, it crosses, the last excluded. */
fn pnColumns(r:PnRegion,field:vec3f,at:vec2f,row:i32,begin:i32)->vec2i{
 let down=(f32(r.top+row)+0.5)*r.side-at.y;
 let middle=at.x+field.y/field.z*down;
 let half=sqrt(max((field.x*field.z-field.y*field.y)*(1.0-down*down/field.z)/field.z,0.0));
 return clamp(vec2i(i32(ceil((middle-half)/r.side-0.5)),i32(floor((middle+half)/r.side-0.5))+1)-begin,vec2i(0),vec2i(r.columns));
}
/** Adds the band to what the pixel gathers: \`at\` its centre in the tile of first pixel \`first\`, \`most\` the longest major axis searched. */
fn pnAddBand(sum:PnSum,eye:PnEye,first:vec2i,r:PnRegion,band:u32,most:f32)->PnSum{
 let at=vec2f(eye.p-first)+0.5;
 let surfaces=1+i32(atomicLoad(&pnTwofold));
 let reachable=min(most,f32(atomicLoad(&pnLongest))/16.0);
 if(reachable<=0.0){return sum;}
 var shadow=vec2f(0.0);
 var field=pnField(band,reachable,eye.shape);
 var rows=pnRows(r,field,at);
 for(var j=rows.x;j<rows.y;j++){
  let begin=pnFirstOf(r,j);
  let columns=pnColumns(r,field,at,j,begin);
  for(var i=columns.x;i<columns.y;i++){
   let cell=vec2i(begin+i,r.top+j);
   let o=(vec2f(cell)+0.5)*r.side-at;
   for(var s=0;s<surfaces;s++){
    let w=pnHeld[(s*r.rows+j)*r.columns+i];
    if(w.x==0u){break;}
    shadow+=pnShadowOf(w,first+cell*i32(r.side),o,band,most,eye);
   }
  }
 }
 if(shadow.x<=0.0){return sum;}
 let reach=shadow.x/shadow.y;
 let axes=pnHeldAxes(reach,eye.shape);
 var light=vec3f(0.0);
 field=pnField(band,reach,eye.shape);
 rows=pnRows(r,field,at);
 for(var j=rows.x;j<rows.y;j++){
  let begin=pnFirstOf(r,j);
  let columns=pnColumns(r,field,at,j,begin);
  for(var i=columns.x;i<columns.y;i++){
   let cell=vec2i(begin+i,r.top+j);
   let o=(vec2f(cell)+0.5)*r.side-at;
   for(var s=0;s<surfaces;s++){
    let w=pnHeld[(s*r.rows+j)*r.columns+i];
    if(w.x==0u){break;}
    light+=pnLightOf(w,first+cell*i32(r.side),o,band,axes,eye);
   }
  }
 }
 light*=shadow.x;
 return PnSum(sum.shadow+shadow.x,sum.light+light.x,sum.hidden+light.y,sum.laid+light.z);
}
/** The share the pixel keeps, of its own \`c\` and what it gathered: a nearer occluder's shadow hides no light from the far one, and
 *  counts as lit for it, where the pixel is not under it itself. */
fn pnShare(c:f32,sum:PnSum,p:vec2i,layer:i32)->f32{
 if(sum.shadow<=0.0){return c;}
 var light=sum.light;
 if(sum.hidden>0.0){light+=sum.hidden*pnOpen(p,layer);}
 return (light/sum.shadow+PN_OWN*c)/((light+sum.laid)/sum.shadow+sum.shadow+PN_OWN);
}
@compute @workgroup_size(${DENOISE_GROUP},${DENOISE_GROUP},1)
fn pagedShadowDenoise(@builtin(workgroup_id) wid:vec3u,@builtin(local_invocation_id) lid:vec3u,@builtin(local_invocation_index) lane:u32){
 let index=dnListTile(wid);
 if(index<0){return;}
 let first=dnTileFirst(index);
 let p=first+vec2i(lid.xy);
 let layer=i32(wid.z);
 let inside=dnInRect(p);
 var c=0.0;
 if(inside){c=textureLoad(dnSrc,p,layer,0).r;}
 // The copy pass, a sun past the penumbra's, and one of which no penumbra reaches the tile keep every share.
 let copied=dn.phase.y>0.5||layer>=PN_SUNS;
 var bands=0u;
 if(!copied){bands=pnFlagBands(dnFlags[index],u32(layer));}
 if(bands!=0u){
  let depth=textureLoad(dnDepth,min(p,dn.rect.zw-vec2i(1)),0);
  let seen=inside&&depth>0.0;
  var eye:PnEye;
  eye.shape.ratio=1.0;
  if(seen){
   eye.p=p;
   eye.z=dnViewZ(depth);
   eye.n=dnNormalView(p);
   eye.plane=dnPlaneOffset(eye.z,eye.n,p);
   eye.shape=pnShapeOf(pnEllipse(p,pnPoint(p,eye.z),eye.n,pnLight(layer),1.0));
  }
  // The widest is held along each axis apart: past it the major one is as long as the minor makes it.
  let reach=pnFlagReach(dnFlags[index],u32(layer));
  let longest=select(reach,PN_REACH/eye.shape.ratio,reach>=PN_REACH);
  let away=vec2f(lid.xy)+0.5-0.5*f32(DN_TILE);
  var sum:PnSum;
  for(var band=0u;band<PN_BANDS;band++){
   if((bands&(1u<<band))==0u){continue;}
   workgroupBarrier();
   if(lane==0u){
    atomicStore(&pnDown,0u);
    atomicStore(&pnAcross,0u);
    atomicStore(&pnLean,0u);
    atomicStore(&pnBeside,0u);
    atomicStore(&pnLongest,0u);
    atomicStore(&pnTwofold,0u);
   }
   workgroupBarrier();
   let most=pnBandReach(band,longest,eye.shape);
   let field=pnField(band,most,eye.shape);
   if(seen){
    let down=pnFixed(sqrt(field.z));
    atomicMax(&pnDown,pnFixed(abs(away.y)+sqrt(field.z)));
    atomicMax(&pnAcross,pnFixed(abs(away.x)+sqrt(field.x)));
    atomicMax(&pnLean,(down<<16u)|pnSlopeOf(field));
   }
   workgroupBarrier();
   if(seen){
    let slope=pnSlope();
    atomicMax(&pnBeside,pnFixed(abs(away.x-slope*away.y)+sqrt(max(field.x-2.0*slope*field.y+slope*slope*field.z,0.0))));
   }
   workgroupBarrier();
   let region=pnRegionOf(band);
   for(var at=i32(lane);at<region.rows*region.columns;at+=DN_TILE*DN_TILE){
    pnGather((first-dn.rect.xy)/DN_TILE,at,region,band,layer);
   }
   workgroupBarrier();
   if(seen){sum=pnAddBand(sum,eye,first,region,band,most);}
  }
  if(seen){c=pnShare(c,sum,p,layer);}
 }
 if(inside){textureStore(dnOut,p,layer,vec4f(c,0.0,0.0,1.0));}
}
`

/** The program of the suns' penumbra (`PENUMBRA_WGSL`), on the denoise's bindings of a suns' array, the cells in the place of the mask as
 *  the projection wrote it (`denoisePass.ts`). */
export const pagedShadowPenumbraWgsl = () =>
  wgslProgram(PENUMBRA_WGSL, [DENOISE_LIST_WGSL, PENUMBRA_SURFACE_WGSL, PENUMBRA_TAKEN_WGSL])
