import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { fastAcos } from '../../../../../math/src/wgsl/geometry.ts'
import { downsampleBase } from '../../../../../math/src/wgsl/sampling.ts'
import { edgeWeight } from '../../../../../math/src/wgsl/youngHistory.ts'
import { spOcclusionRead } from './occlusionReadWgsl.ts'

/**
 * THE OCCLUSION CELLS OF A WORKGROUP'S TILE (`spFillCells`, `spCellAt`), read once for the workgroup's pixels: the cells its pixels'
 * picks and neighbourhoods reach — the workgroup's pixels over the downsample and a cell of border either side, `SP_TILE_SIDE` a side,
 * counted from the cell before the first its pixels' picks are counted from (`spCellOrigin`), each held to the image's cells — with
 * the surface each cell's texel stands for (`spSurfaceAt` at `spOcclusionPixel`: its point, its normal, whether it is a lit surface and
 * of which kind) and the word of its occlusion texel (`spOcclusionWord`, unpacked where it is read, as the pass unpacks it:
 * `spOcclusionOfWord`); the pre-blur near what moves reads its taps there too where they fall in the tile (`spPreTap`). A
 * pixel's pick weighed up to four cells' surfaces and its neighbourhood eight more, each three texture reads and an unprojection, and
 * the workgroup's pixels read every cell about twelve times over: the workgroup reads each once (36 cells for 64 pixels at a
 * downsample of two, 100 at one) and every pixel reads them back from its memory, the same numbers bit for bit; a cell of the sky
 * costs its depth alone. Every thread of the workgroup fills its share before any reads (`temporal`'s barrier), the threads past the
 * image's edge too.
 */
const SP_CELLS_TILE = `/** The cells a side of the workgroup's tile, and the cells it holds. */
const SP_TILE_SIDE:i32=i32(SP_GROUP/SP_OCCLUSION_DOWNSAMPLE)+2;
const SP_TILE_CELLS:u32=u32(SP_TILE_SIDE*SP_TILE_SIDE);
/** Each cell's point with whether it is a lit surface and of which kind (\`w\`: none; one; two with backface diffuse light), its normal, the
 *  word of its occlusion texel (\`spOcclusionWord\`). */
var<workgroup> spCellPoints:array<vec4f,SP_TILE_CELLS>;
var<workgroup> spCellNormals:array<vec3f,SP_TILE_CELLS>;
var<workgroup> spCellWords:array<u32,SP_TILE_CELLS>;
struct SpCell{lit:bool,foliage:bool,P:vec3f,N:vec3f,word:u32,}
/** The cell the tile of the workgroup of \`pixel\` starts at: the one before the first its pixels' picks are counted from. */
fn spCellOrigin(pixel:vec2u)->vec2i{return vec2i((pixel/SP_GROUP)*(SP_GROUP/SP_OCCLUSION_DOWNSAMPLE))-vec2i(1);}
/** The cell \`at\` of the tile, as \`spFillCells\` left it. */
fn spCellAt(at:vec2i)->SpCell{
 let i=at.y*SP_TILE_SIDE+at.x;
 let point=spCellPoints[i];
 return SpCell(point.w>0.0,point.w>1.5,point.xyz,spCellNormals[i],spCellWords[i]);
}
/** The tile of the workgroup of the pixel \`at\`, the thread \`lane\` its share of the cells. */
fn spFillCells(at:vec2u,lane:u32){
 let origin=spCellOrigin(at);
 for(var t=lane;t<SP_TILE_CELLS;t+=SP_GROUP*SP_GROUP){
  let cell=clamp(origin+vec2i(i32(t)%SP_TILE_SIDE,i32(t)/SP_TILE_SIDE),vec2i(0),spOcclusionLast());
  let pixel=spOcclusionPixel(vec2u(cell));
  // A cell whose pixel shows no surface (no depth: the sky) is no lit surface, its flags and its normal not read: nothing reads its point.
  var point=vec4f(0.0);
  var normal=vec3f(0.0);
  if(hizOpaqueDepth(vec2i(pixel))>0.0){
   let s=spSurfaceAt(pixel);
   point=vec4f(s.P,select(0.0,select(1.0,2.0,s.foliage),s.lit));
   normal=s.N;
  }
  spCellPoints[t]=point;
  spCellNormals[t]=normal;
  spCellWords[t]=spOcclusionWord(cell);
 }
}`

/** The texel a pixel picks among the four round it, stochastically, by how near each stands to the pixel's surface. */
const SP_OCCLUSION_PICK = `/** The occlusion texel a pixel reads: \`cell\`; \`moved\` how far it lies from the cell the pick is counted from (the pick's offset
 *  and the clamp to the image's edge move it); \`valid\` whether a texel could stand for the pixel at all. */
struct SpOcclusionPick{cell:vec2i,moved:vec2i,valid:bool,}
/** The least sum of the texels' weights a pixel can be rebuilt from. */
const SP_OCCLUSION_MIN_WEIGHT:f32=0.01;
fn spOcclusionCell(pixel:vec2i,s:SpSurface,noise:f32)->SpOcclusionPick{
 let last=spOcclusionLast();
 if(SP_OCCLUSION_DOWNSAMPLE==1u){return SpOcclusionPick(clamp(pixel,vec2i(0),last),vec2i(0),true);}
 // The cell the pick's offset is counted from, for the weights and for the texel read alike: at the first row or column it is the cell -1, which weighs nothing.
 let base=downsampleBase(pixel,i32(SP_OCCLUSION_DOWNSAMPLE));
 let origin=spCellOrigin(vec2u(pixel));
 let depth=spDepthOf(s.P);
 var weights=vec4f(0.0);
 for(var i=0;i<4;i++){
  let cell=base+vec2i(i&1,i>>1);
  if(any(cell<vec2i(0))||any(cell>last)){continue;}
  let stand=vec2i(spOcclusionPixel(vec2u(cell)));
  let apart=abs(vec2f(stand-pixel));
  // The triangle is left as it is: a texel three pixels away on one axis weighs under zero.
  let triangle=(2.0-apart.x)*(2.0-apart.y);
  if(triangle==0.0){continue;}
  let other=spCellAt(cell-origin);
  if(!other.lit){continue;}
  let away=abs(dot(other.P-s.P,s.N))/depth;
  let angle=1.0-saturate(fastAcos(saturate(dot(other.N,s.N))));
  weights[i]=triangle*exp2(SP_PLANE_SCALE*away*away)*angle*angle;
 }
 let reach=vec4f(weights.x,weights.x+weights.y,weights.x+weights.y+weights.z,weights.x+weights.y+weights.z+weights.w);
 let valid=reach.w>=SP_OCCLUSION_MIN_WEIGHT;
 let pick=noise*reach.w;
 // A pixel nothing can stand for keeps the first texel, the offset none.
 var k=0;
 if(valid){
  k=3;
  if(pick<=reach.x&&weights.x>0.0){k=0;}
  else if(pick<=reach.y&&weights.y>0.0){k=1;}
  else if(pick<=reach.z&&weights.z>0.0){k=2;}
 }
 let cell=clamp(base+vec2i(k&1,k>>1),vec2i(0),last);
 return SpOcclusionPick(cell,cell-base,valid);
}`

/** The mean and deviation over the three by three round the texel picked, taken in the workgroup's tile of cells. */
const SP_OCCLUSION_HOOD = `/** Where the texel picked lies in the workgroup's tile, for the pixel \`local\` of the workgroup. */
fn spOcclusionInTile(pick:SpOcclusionPick,local:vec2u)->vec2i{
 if(SP_OCCLUSION_DOWNSAMPLE==1u){return vec2i(local)+vec2i(1);}
 let downsample=i32(SP_OCCLUSION_DOWNSAMPLE);
 return vec2i((vec2i(local)+vec2i(downsample-1))/vec2i(downsample))+pick.moved;
}
/** The mean and the deviation of the texel picked and of the eight round it that lie in the workgroup's tile, each weighed by how far
 *  the surface its cell stands for lies on the pixel's surface \`s\` — the young history's one edge weight (\`edgeWeight\`: its distance to
 *  the pixel's plane over the depth, its normal's), as the pick weighs its texels —: a floor's neighbourhood holds the floor's texels, not
 *  the dark ones of an object standing on it, nor a texel that shows no lit surface. A texel whose weight is under the least the pick
 *  rebuilds a pixel from (\`SP_OCCLUSION_MIN_WEIGHT\`) stands for another surface and weighs nothing: a deviation grows as the root of a
 *  share, and three texels of a foot half a metre up at ten metres, at 2^-12.5 each, spread a floor's box by 0.0065 of nothing. */
fn spOcclusionHood(pick:SpOcclusionPick,local:vec2u,s:SpSurface)->array<vec4f,2>{
 let inTile=spOcclusionInTile(pick,local);
 let centre=spOcclusionOfWord(spCellAt(inTile).word);
 let depth=spDepthOf(s.P);
 var sum=centre;
 var square=centre*centre;
 var taps=1.0;
 for(var i=0;i<9;i++){
  let at=inTile+vec2i(i%3-1,i/3-1);
  if(i==4||any(at<vec2i(0))||any(at>=vec2i(SP_TILE_SIDE))){continue;}
  let other=spCellAt(at);
  if(!other.lit){continue;}
  let w=edgeWeight(SP_PLANE_SCALE,abs(dot(other.P-s.P,s.N))/depth,1.0-saturate(fastAcos(saturate(dot(other.N,s.N)))));
  if(w<SP_OCCLUSION_MIN_WEIGHT){continue;}
  let value=spOcclusionOfWord(other.word);
  sum+=w*value;
  square+=w*value*value;
  taps+=w;
 }
 let mean=sum/taps;
 return array<vec4f,2>(mean,sqrt(max(square/taps-mean*mean,vec4f(0.0))));
}`

/**
 * THE OCCLUSION A PIXEL OF THE TEMPORAL PASS READS, with the occlusion of this image at `binding` (`spOcclusionRead`): the workgroup's
 * tile of cells (`SP_CELLS_TILE`); the texel it picks among the four round it (`spOcclusionCell`), stochastically — each stands for the
 * full-size pixel the search ran from (`spOcclusionPixel`), is weighed by its triangle distance to the pixel, how near the pixel's plane
 * that pixel's point lies and how near its normal is the pixel's, and the pixel's blue noise picks one by those weights (the last where
 * one weighs but the noise reaches past them); where they weigh a hundredth or less together none can stand for the pixel
 * (`SpOcclusionPick.valid` down) and the first is kept —; and the mean and the deviation of the four numbers over the three by three
 * texels round the one picked that lie in the tile (`spOcclusionHood`). The program names the workgroup's side (`SP_GROUP`) and the
 * occlusion's downsample (`SP_OCCLUSION_DOWNSAMPLE`), and binds the surfaces (`spSurface`).
 */
export const spOcclusionCells = (binding: number, bentNormal: boolean) =>
  wgslBlock(
    `spOcclusionCells(${binding}, ${bentNormal})`,
    [spOcclusionRead(binding, bentNormal), edgeWeight, fastAcos, downsampleBase],
    [SP_CELLS_TILE, SP_OCCLUSION_PICK, SP_OCCLUSION_HOOD].join('\n'),
  )
