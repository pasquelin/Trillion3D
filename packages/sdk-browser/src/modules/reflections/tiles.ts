import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { zOrderDecode } from '../../../../math/src/wgsl/integer.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { surfaceReflects } from '../../materials/surface/surfaceModel.ts'
import { REFLECTION_SIDE } from '../../lighting/reflections/constants.ts'
import { listWgsl } from '../../gpu/dispatch/list.ts'
import { REFLECTION_PIXEL_TRACES_WGSL } from '../../lighting/reflections/reach.ts'
import { REFLECTION_SURFACES_WGSL } from '../../lighting/reflections/surfacesWgsl.ts'
import { REFLECTION_EMPTY_FORMAT } from '../../lighting/reflections/grids.ts'
import {
  REFLECTION_TILES_WGSL,
  REFLECTION_TRACE_BINDINGS as B,
} from '../../lighting/reflections/trace/traceBindings.ts'

/** The tiles a block of workgroups of the classification spans across and down (its workgroups follow the Z-order curve inside the block). */
const CLASSIFY_BLOCK = 8

/**
 * The rest of the classification of a tracing tile `tile` (a workgroup-wide value inside the grid): the pixels its texels' blocks hold that trace, the mask of the resolve tiles they are in, and the tile
 * appended to its lists, a clear tile with what it already holds empty (`reflectionTileCleared`), a resolve tile's marks taken back (`reflectionTileResolved`). Shared by the classification over the whole grid (`classifyTiles`) and the one over the tiles listed for a closure past the first (`classifyClosureTiles`,
 * `trace/closureTilesWgsl.ts`), which differ in where the tile comes from alone, and in the marks: the closure's keeps none (`REFLECTION_EMPTY_TILES_NONE`).
 */
export const CLASSIFY_TILE_STATEMENTS = ` let coord=tile*${REFLECTION_SIDE}u+local.xy;
 let inside=all(coord<reflectionGridSize());
 let viewport=reflectionViewport();
 var mask=0u;
 for(var k=0u;inside&&k<reflectionBlock().x*reflectionBlock().y;k++){
  let pixel=reflectionBlockPixel(coord,k);
  if(any(pixel>=viewport)){continue;}
  let flags=surfaceFlagsAt(vec2i(pixel));
  if(surfaceReflects(flags)&&reflectionPixelTraces(vec2i(pixel),flags)){mask|=1u<<k;}
 }
 // The resolve tiles of pixels this tracing tile of texels covers, \`resolves\` across and down: the texels a resolve tile holds, \`texels\` across and down.
 let resolves=reflectionBlock();
 let texels=vec2u(${REFLECTION_SIDE}u)/resolves;
 let resolve=local.xy/texels;
 if(mask!=0u){atomicOr(&tileTraces,1u<<(resolve.x+resolves.x*resolve.y));}
 workgroupBarrier();
 let traced=atomicLoad(&tileTraces);
 if(lane==0u){
  let entry=tile.x|(tile.y<<16u);
  if(traced!=0u){tracingOut.entries[tracingOutAppend(1u,1u)]=entry;}
  else{clearTracingOut.entries[clearTracingOutAppend(1u,1u)]=entry;}
 }
 if(lane<resolves.x*resolves.y){
  let resolveTile=tile*resolves+vec2u(lane%resolves.x,lane/resolves.x);
  if(all(resolveTile*${REFLECTION_SIDE}u<viewport)){
   let entry=resolveTile.x|(resolveTile.y<<16u);
   if(((traced>>lane)&1u)!=0u){reflectionTileResolved(resolveTile);resolveOut.entries[resolveOutAppend(1u,1u)]=entry;}
   else{clearOut.entries[clearOutAppend(1u,1u)]=entry|reflectionTileCleared(resolveTile,viewport);}
  }
 }
}`

/** The marks of the empty tiles where a program keeps none (the classification of a closure past the first, `trace/closureClassify.ts`): a
 *  resolve tile marks nothing, and a clear tile holds nothing empty its clear could pass over — it writes every texel, every image. */
const REFLECTION_EMPTY_TILES_NONE = wgslBlock(
  'REFLECTION_EMPTY_TILES_WGSL',
  [],
  `fn reflectionTileResolved(tile:vec2u){}
fn reflectionTileCleared(tile:vec2u,viewport:vec2u)->u32{return 0u;}`,
  { weak: true },
)

/**
 * THE MARKS OF THE EMPTY TILES of a surface (`grids.ts`, `emptyMarks`), which the classification alone reads and sets, so that the clear
 * of a clear tile (`../bilateralWgsl.ts`) writes no texel that already holds what it would write: a resolve tile `tile` of a pixel `REFLECTION_SIDE`²
 * a side whose resolved pixels hold only zeros, and whose history of the image's parity does — the history the clear writes, `history[parity]`,
 * the group binding that parity's layer (`trace/traceGroups.ts`) — is marked so in its layer, one word each.
 *
 * - `reflectionTileResolved`: a resolve tile is no longer empty — the resolve writes its resolved pixels, the accumulation its history of the parity:
 *   both marks taken back.
 * - `reflectionTileCleared`: a clear tile is told, in its word of the clear list, what it already holds empty (`REFLECTION_EMPTY_RESOLVED`,
 *   `REFLECTION_EMPTY_HISTORY`: its marks, read before they are set), which its clear does not write; once cleared it holds zeros
 *   wholly where it lies wholly inside the viewport `viewport`, and is marked so — a tile the viewport cuts is cleared within it alone, its
 *   pixels past it keep whatever an earlier image left, and is marked not empty.
 *
 * One lane a resolve tile reads and writes its marks, no two lanes the same tile. Nothing else writes the resolved pixels nor the history: a mark
 * holds until the tile is resolved again, and until the marks are made again with the textures they tell of (`emptyMarks`). The clear's
 * writes so left out are the same zeros it wrote before: what every later kernel reads is unchanged. Cost: two words read and two written a
 * listed resolve tile; saved, a clear tile that stays clear writes none of its 8 + 16 bytes a pixel of resolved pixels and history.
 */
export const REFLECTION_EMPTY_TILES_WGSL = wgslBlock(
  'REFLECTION_EMPTY_TILES_WGSL',
  [REFLECTION_TILES_WGSL],
  `@group(0) @binding(${B.emptyResolved}) var reflectionEmptyResolved:texture_storage_2d<${REFLECTION_EMPTY_FORMAT},read_write>;
@group(0) @binding(${B.emptyHistory}) var reflectionEmptyHistory:texture_storage_2d<${REFLECTION_EMPTY_FORMAT},read_write>;
fn reflectionTileResolved(tile:vec2u){
 textureStore(reflectionEmptyResolved,tile,vec4u(0u));
 textureStore(reflectionEmptyHistory,tile,vec4u(0u));
}
fn reflectionTileCleared(tile:vec2u,viewport:vec2u)->u32{
 let resolved=select(0u,REFLECTION_EMPTY_RESOLVED,textureLoad(reflectionEmptyResolved,tile).x!=0u);
 let history=select(0u,REFLECTION_EMPTY_HISTORY,textureLoad(reflectionEmptyHistory,tile).x!=0u);
 let whole=vec4u(select(0u,1u,all((tile+vec2u(1u))*${REFLECTION_SIDE}u<=viewport)));
 textureStore(reflectionEmptyResolved,tile,whole);
 textureStore(reflectionEmptyHistory,tile,whole);
 return resolved|history;
}`,
)

/**
 * THE TILES A SURFACE'S REFLECTIONS RUN OVER, classified on the GPU every image (`classifyTiles`)
 * into four lists, so every later kernel runs only where it has work: a workgroup a TRACING tile of
 * `REFLECTION_SIDE`² grid texels (`grids.ts`), each thread a texel, reads its block's pixels — their
 * flags and, for a pixel that reflects, the lobe it traces (`reflectionPixelTraces`) —, and lists:
 *
 * - the tracing tile among the TRACING tiles (`tracingOut`) where a pixel of it traces — the ray generation
 *   (`generateRays`, `trace/trace.ts`) runs over these, picking each texel's pixel (`reflectionPickedPixel`) and writing its ray,
 *   then the screen stage —, else among the UNUSED ones (`clearTracingOut`), whose rays the clear empties (`clearTracing`), so no
 *   stale ray of an earlier image is left: no kernel reads a ray there;
 * - each of the RESOLVE tiles it covers, `REFLECTION_SIDE`² pixels inside the viewport — `block` of them a side, its
 *   texels' blocks being `block` pixels a side: one tile at a block of one pixel, four at two —, among the
 *   resolve tiles (`resolveOut`) where a pixel of it traces — the resolve, the accumulation and the
 *   last pass run over these —, else among the CLEAR ones (`clearOut`), where the last pass's clear
 *   empties the resolved pixels and the history, those the tile does not already hold empty (`REFLECTION_EMPTY_TILES_WGSL`), and answers a pixel
 *   that reflects with the probes' field alone. The block divides `REFLECTION_SIDE` (1 or 2: the level's rows).
 *
 * The workgroups are dispatched in whole blocks of `CLASSIFY_BLOCK`² tiles, the grid's width a multiple of it (`classifyGroups`), and each takes its
 * tile along the Z-order curve of its block (a block after the other along the rows), the workgroups past the grid's edge returning at once: the tiles
 * of a list follow each other as neighbours on the screen.
 *
 * Every kernel after it is dispatched indirectly over one of its lists, a row's last workgroups past
 * the count returning at once, no read back.
 *
 * Cost: a thread a grid texel, a flag read for each of its block's pixels, a normal for each that
 * reflects and a lobe word for each that carries one; one
 * atomic a texel that traces; a word and three atomics a listed tile, and its marks.
 */
export const REFLECTION_CLASSIFY_WGSL = wgslBlock(
  'REFLECTION_CLASSIFY_WGSL',
  [
    REFLECTION_SURFACES_WGSL,
    REFLECTION_PIXEL_TRACES_WGSL,
    REFLECTION_TILES_WGSL,
    REFLECTION_EMPTY_TILES_NONE,
    zOrderDecode,
    surfaceReflects,
    listWgsl({ name: 'tracingOut', group: 0, binding: B.tracingOut, entry: 'u32', append: true }),
    listWgsl({
      name: 'clearTracingOut',
      group: 0,
      binding: B.clearTracingOut,
      entry: 'u32',
      append: true,
    }),
    listWgsl({ name: 'resolveOut', group: 0, binding: B.resolveOut, entry: 'u32', append: true }),
    listWgsl({ name: 'clearOut', group: 0, binding: B.clearOut, entry: 'u32', append: true }),
  ],
  `/** The resolve tiles of the workgroup's tracing tile a pixel traces in, a bit each. */
var<workgroup> tileTraces:atomic<u32>;
@compute @workgroup_size(${REFLECTION_SIDE},${REFLECTION_SIDE})
fn classifyTiles(@builtin(workgroup_id) group:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_id) local:vec3u,@builtin(local_invocation_index) lane:u32){
 // The workgroups run in blocks of ${CLASSIFY_BLOCK}² tiles, a block after the other along the rows, the tiles of a block along the Z-order curve, so that tiles
 // that follow each other in a list are neighbours on the screen: the coherency of the trace that pulls its rays from them.
 let at=group.y*groups.x+group.x;
 let inBlock=zOrderDecode(at%${CLASSIFY_BLOCK * CLASSIFY_BLOCK}u);
 let block=at/${CLASSIFY_BLOCK * CLASSIFY_BLOCK}u;
 let across=groups.x/${CLASSIFY_BLOCK}u;
 let tile=vec2u((block%across)*${CLASSIFY_BLOCK}u,(block/across)*${CLASSIFY_BLOCK}u)+inBlock;
 if(any(tile*${REFLECTION_SIDE}u>=reflectionGridSize())){return;}
${CLASSIFY_TILE_STATEMENTS}
/** The clear of an unused tracing tile (\`clearTracingOut\`): its texels' depths set to none (\`REFLECTION_NO_RAY_DEPTH\`), so no
 *  kernel reads a ray of an earlier image there. */
@compute @workgroup_size(${REFLECTION_SIDE},${REFLECTION_SIDE})
fn clearTracing(@builtin(workgroup_id) tile:vec3u,@builtin(num_workgroups) groups:vec3u,@builtin(local_invocation_id) local:vec3u){
 let t=reflectionTileOf(tile,groups);
 if(t==REFLECTION_NO_TILE){return;}
 let g=reflectionTileOrigin(t)+local.xy;
 if(all(g<reflectionGridSize())){textureStore(surfaceRays,vec2i(g),REFLECTION_RAY_DEPTH,vec4u(bitcast<u32>(REFLECTION_NO_RAY_DEPTH),0u,0u,0u));}
}`,
)

/** The workgroups of the classification over a view drawn `size` pixels, one a tracing tile of its
 *  grid, a texel a block of `block` pixels across and down, written into `into`. */
export const classifyGroups = (
  size: readonly [number, number],
  block: readonly [number, number],
  into: [number, number],
) => {
  into[0] = ceilDiv(size[0], REFLECTION_SIDE * block[0] * CLASSIFY_BLOCK) * CLASSIFY_BLOCK
  into[1] = ceilDiv(size[1], REFLECTION_SIDE * block[1] * CLASSIFY_BLOCK) * CLASSIFY_BLOCK
  return into
}
