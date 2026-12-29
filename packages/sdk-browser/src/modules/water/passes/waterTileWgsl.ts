import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { zOrderDecode } from '../../../../../math/src/wgsl/integer.ts'
import { FLAT_INDEX_WGSL, GROUP_GRID_WGSL, indirectArgsWgsl } from '../../../gpu/dispatch/grid.ts'
import {
  WATER_TILE_ARGS as A,
  WATER_TILE_BINDINGS as T,
  WATER_TILE_DRAWS as D,
  WATER_TILE_PIXELS,
  WATER_VIEW_VERTEX,
  WATER_WHOLE_QUARTERS,
} from '../waterLayout.ts'
import { WATER_MATH_WGSL } from '../waterMathWgsl.ts'

/**
 * THE TILES THAT HOLD WATER: the target cut into tiles of `WATER_TILE_PIXELS` pixels across, a list of
 * those that hold a water pixel, and the draw of that list (`waterTileVertexWgsl.ts`).
 *
 * - `csWaterMark` (one workgroup a tile, a thread a pixel): the tile holds water where a pixel's
 *   water depth is nearer than the scene's — the water's depth pass has changed it —; it sets the tile's bit
 *   in `tileMask`, a bit a tile, and in the mask's second half where a pixel of that tile has no surface: the sky is behind the water there.
 * - `csWaterList` (one workgroup of 8 by 8 threads covers 64 tiles, in Z-order so that the list keeps the
 *   screen's locality): each thread whose tile's bit is set appends the tile's coordinates (x in the low
 *   half, y in the high half of a word) to `tileList` and counts it in the instance count of the indirect
 *   draw (`args[1]`). The subgroup variant (`thinWaterWaveOps`, where the device grants subgroups) takes one
 *   atomic a subgroup, its lanes writing at the prefix of the used tiles among them; the plain one takes one a tile.
 * - `csWaterGrow` (a thread a tile) lists beside, in `tileGrown`, the tiles that hold water and their neighbours: what a pass that
 *   reads past a listed tile, by less than a tile, finds written there. Any pass that keeps or redraws what lies about the water takes this list.
 * - `csWaterDispatch` (one thread) turns the count into the arguments of an indirect dispatch of one workgroup a
 *   listed tile (`tileDispatch`, cut in rows past the device's width), for the passes that run over the list, and the two counts
 *   into the draws of the two lists (`tileDraws`): the tiles, or the whole view past `WATER_WHOLE_QUARTERS` of it.
 * - `csWaterIds` (over the view) and `csWaterTileIds` (over the listed tiles) clear the visibility identifier of every pixel the water covers, so that the temporal pass reads
 *   the water's pixel as a surface that does not move by itself (the camera's motion alone, at the water's depth).
 */

/** What the kernels bind, and what they ask of a pixel and of a tile. */
const TILE_DATA = `@group(0) @binding(${T.params}) var<uniform> water:WaterParams;
@group(0) @binding(${T.waterDepth}) var waterDepthTexture:texture_depth_2d;
@group(0) @binding(${T.opaqueDepth}) var opaqueDepth:texture_depth_2d;
@group(0) @binding(${T.mask}) var<storage,read_write> tileMask:array<atomic<u32>>;
@group(0) @binding(${T.list}) var<storage,read_write> tileList:array<u32>;
@group(0) @binding(${T.args}) var<storage,read_write> args:array<atomic<u32>,${A.words}>;
@group(0) @binding(${T.ids}) var visIds:texture_storage_2d<r32uint,write>;
@group(0) @binding(${T.dispatch}) var<storage,read_write> tileDispatch:array<u32>;
@group(0) @binding(${T.grown}) var<storage,read_write> tileGrown:array<u32>;
@group(0) @binding(${T.draws}) var<storage,read_write> tileDraws:array<u32>;
// What the pixels of the tile hold: 1 water, 2 no surface.
var<workgroup> tileHolds:atomic<u32>;
// Water stands at the pixel: nearer than the scene, or where the water's depth was drawn with none of the scene's in it (\`water.filters.w\`),
// as near, what the shading draws too.
fn holdsWaterAt(at:vec2i,scene:f32)->bool{
 let z=textureLoad(waterDepthTexture,at,0);
 return z>scene||(water.filters.w!=0u&&z==scene&&z>0.0);
}
fn tileMarked(tile:vec2u)->bool{
 let at=tile.y*water.tiles.x+tile.x;
 return ((atomicLoad(&tileMask[at>>5u])>>(at&31u))&1u)!=0u;
}
fn clearWaterId(pixel:vec2u){
 let at=vec2i(pixel);
 if(all(pixel<water.tiles.zw)&&textureLoad(waterDepthTexture,at,0)!=textureLoad(opaqueDepth,at,0)){textureStore(visIds,at,vec4u(0u));}
}`

/** The tiles marked, and the list grown by one tile. */
const TILE_MARKS = `@compute @workgroup_size(${WATER_TILE_PIXELS},${WATER_TILE_PIXELS})
fn csWaterMark(@builtin(global_invocation_id) thread:vec3u,@builtin(workgroup_id) place:vec3u,@builtin(local_invocation_index) lane:u32){
 let group=place.xy+water.marked.xy;
 let id=thread.xy+water.marked.xy*${WATER_TILE_PIXELS}u;
 if(lane==0u){atomicStore(&tileHolds,0u);}
 workgroupBarrier();
 let size=water.tiles.zw;
 if(all(id.xy<size)){
  let behind=textureLoad(opaqueDepth,vec2i(id.xy),0);
  let holds=select(0u,1u,holdsWaterAt(vec2i(id.xy),behind))|select(0u,2u,behind<=0.0);
  if(holds!=0u){atomicOr(&tileHolds,holds);}
 }
 workgroupBarrier();
 if(lane!=0u){return;}
 let held=atomicLoad(&tileHolds);
 if((held&1u)!=0u){
  let at=group.y*water.tiles.x+group.x;
  atomicOr(&tileMask[at>>5u],1u<<(at&31u));
  if(held==3u){atomicOr(&tileMask[arrayLength(&tileMask)/2u+(at>>5u)],1u<<(at&31u));}
 }
}
@compute @workgroup_size(${WATER_TILE_PIXELS},${WATER_TILE_PIXELS})
fn csWaterGrow(@builtin(global_invocation_id) id:vec3u){
 let tile=id.xy;
 if(any(tile>=water.tiles.xy)){return;}
 let first=max(tile,vec2u(1u))-1u;
 let last=min(tile+1u,water.tiles.xy-1u);
 var near=false;
 for(var y=first.y;y<=last.y;y++){
  for(var x=first.x;x<=last.x;x++){near=near||tileMarked(vec2u(x,y));}
 }
 if(near){tileGrown[atomicAdd(&args[${A.grownCount}],1u)]=tile.x|(tile.y<<16u);}
}`

/** The draws and the dispatch of the lists, and the identifiers of the water's pixels. */
const TILE_DRAWS = `// The draw of a list of \`count\` tiles: six vertices a tile, or one triangle over the view where the list holds most of it.
fn writeTileDraw(at:u32,count:u32){
 let whole=count*4u>water.tiles.x*water.tiles.y*${WATER_WHOLE_QUARTERS}u;
 tileDraws[at]=select(6u,3u,whole);
 tileDraws[at+1u]=select(count,1u,whole);
 tileDraws[at+2u]=select(0u,${WATER_VIEW_VERTEX}u,whole);
 tileDraws[at+3u]=0u;
}
@compute @workgroup_size(1)
fn csWaterDispatch(){
 let rows=groupGrid(atomicLoad(&args[${A.count}]));
 writeIndirectArgs(0u,rows.x,rows.y,1u);
 writeTileDraw(${D.listed}u,atomicLoad(&args[${A.count}]));
 writeTileDraw(${D.grown}u,atomicLoad(&args[${A.grownCount}]));
}
@compute @workgroup_size(${WATER_TILE_PIXELS},${WATER_TILE_PIXELS})
fn csWaterIds(@builtin(global_invocation_id) id:vec3u){clearWaterId(id.xy);}
@compute @workgroup_size(${WATER_TILE_PIXELS},${WATER_TILE_PIXELS})
fn csWaterTileIds(@builtin(workgroup_id) group:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_id) lane:vec3u){
 let rank=flatIndex(group,groups,1u);
 if(rank>=atomicLoad(&args[${A.count}])){return;}
 let packed=tileList[rank];
 clearWaterId(vec2u(packed&0xffffu,packed>>16u)*${WATER_TILE_PIXELS}u+lane.xy);
}`

/** The list of the marked tiles, `waves` with the subgroups. */
const tileList = (
  waves: boolean,
) => `@compute @workgroup_size(${WATER_TILE_PIXELS},${WATER_TILE_PIXELS})
fn csWaterList(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) lane:u32){
 let tile=group.xy*${WATER_TILE_PIXELS}u+zOrderDecode(lane);
 var used=false;
 if(all(tile<water.tiles.xy)){
  used=tileMarked(tile);
 }
 let packed=tile.x|(tile.y<<16u);
${
  waves
    ? ` let one=select(0u,1u,used);
 let count=subgroupAdd(one);
 let before=subgroupExclusiveAdd(one);
 var first=0u;
 if(subgroupElect()&&count>0u){first=atomicAdd(&args[${A.count}],count);}
 first=subgroupBroadcastFirst(first);
 if(used){tileList[first+before]=packed;}`
    : ` if(used){tileList[atomicAdd(&args[${A.count}],1u)]=packed;}`
}
}`

/** The program text of the tiles' kernels; `waves` the subgroup variant of the list. */
export const waterTileKernels = (waves: boolean) =>
  wgslModule(
    wgslBlock(
      `waterTileKernels(${waves})`,
      [
        WATER_MATH_WGSL,
        zOrderDecode,
        GROUP_GRID_WGSL,
        FLAT_INDEX_WGSL,
        indirectArgsWgsl('tileDispatch'),
      ],
      `${waves ? 'enable subgroups;\ndiagnostic(off,subgroup_uniformity);\n' : ''}${TILE_DATA}
${TILE_MARKS}
${TILE_DRAWS}
${tileList(waves)}`,
    ),
  )
