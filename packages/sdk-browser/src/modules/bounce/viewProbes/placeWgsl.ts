import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { spCommon, spParams } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { spProbeWord, spSurface, spWay, spWeights } from './probesWgsl.ts'
import {
  PIXEL_TILE_SIDE,
  VIEW_PROBE_ARGS,
  VIEW_PROBE_FORMATS as F,
  bindingTable,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { LANE_SCAN_WGSL, laneRunOffsets } from '../../../gpu/core/laneScanWgsl.ts'
import { WORKGROUP_THREADS_WGSL } from '../../../gpu/dispatch/grid.ts'
import { listWgsl } from '../../../gpu/dispatch/list.ts'
import { spVectors } from '../../../lighting/bounce/screen/vectorsWgsl.ts'

/** The placement group's bindings: the image's normals and flags beside its depth (the reflection group's),
 *  the probes' records, the pixel of every probe, the mask of the samples that need an adaptive probe, the
 *  count of adaptive probes placed, each tile's own count and list, the surfaces' vectors, the indirect arguments
 *  the kernels over the probes in use are dispatched by, the last image's records (where a uniform probe stood) and the list of
 *  the tiles with content (`spTileHasContent`) and that of the tiles of pixels that show or showed a surface, with their memory
 *  (`spListPixelTiles`), which the uniform placement fills. */
export const PLACE_BINDINGS = bindingTable({
  params: [0, 'uniform'],
  normals: [1, 'float'],
  flags: [2, 'uint'],
  info: [3, { store: F.info }],
  normal: [4, { store: F.normal }],
  pixels: [5, 'buffer'],
  mask: [6, 'buffer'],
  counts: [7, 'buffer'],
  indices: [9, 'buffer'],
  vectors: [10, 'uint'],
  args: [11, 'buffer'],
  historyInfo: [12, 'float'],
  tiles: [13, 'buffer'],
  pixelTiles: [14, 'buffer'],
  occlusionTiles: [15, 'buffer'],
})

const B = PLACE_BINDINGS.at

/** The adaptive placement's bindings, at the placement's numbers: those the adaptive probes read and write, and the list of the tiles
 *  with content read alone — the list its dispatches are driven by (`listWgsl`). */
export const ADAPTIVE_BINDINGS = bindingTable({
  params: [B.params, 'uniform'],
  normals: [B.normals, 'float'],
  flags: [B.flags, 'uint'],
  info: [B.info, { store: F.info }],
  normal: [B.normal, { store: F.normal }],
  pixels: [B.pixels, 'buffer'],
  mask: [B.mask, 'buffer'],
  counts: [B.counts, 'buffer'],
  indices: [B.indices, 'buffer'],
  vectors: [B.vectors, 'uint'],
  tiles: [B.tiles, 'buffer-read'],
})

/** The tiles a workgroup of the adaptive placement runs, a thread a sample of each. */
const TILE_LANES = 'WORKGROUP_THREADS/SP_SAMPLES'

/** The scale of the plane test of a point of the last image (`exp2(scale · (distance / depth)²)`) and the weight over which it stands
 *  on a plane. */
const PLANE_SCALE = -10000
const PLANE_MIN_WEIGHT = 0.1

/** Whether the point `Q` of the last image stands on the plane of the point `P` of normal `N`, at the view depth `depth`
 *  (`spOnPlane`): its distance from that plane, over the depth, weighs `exp2(-10000 · (distance / depth)²)` over a tenth — about
 *  1.8 % of the depth. What the surface a uniform probe stays on is told by (`spStandsOn`). */
const SP_ON_PLANE = wgslBlock(
  'SP_ON_PLANE',
  [],
  `const SP_FILTER_PLANE_SCALE:f32=${PLANE_SCALE};
const SP_FILTER_MIN_WEIGHT:f32=${PLANE_MIN_WEIGHT};
fn spOnPlane(Q:vec3f,P:vec3f,N:vec3f,depth:f32)->bool{
 let away=abs(dot(Q,N)-dot(P,N))/depth;
 return exp2(SP_FILTER_PLANE_SCALE*away*away)>SP_FILTER_MIN_WEIGHT;
}`,
)

/** The bindings the placement writes, and the writing of a probe: the surface at a pixel, the speed it moves at. */
const PLACE_DECLARATIONS = wgslBlock(
  'PLACE_DECLARATIONS',
  [spProbeWord],
  `@group(0) @binding(${B.info}) var info:texture_storage_2d<${F.info},write>;
@group(0) @binding(${B.normal}) var normal:texture_storage_2d<${F.normal},write>;
@group(0) @binding(${B.pixels}) var<storage,read_write> pixels:array<u32>;
@group(0) @binding(${B.mask}) var<storage,read_write> mask:array<atomic<u32>>;
@group(0) @binding(${B.counts}) var<storage,read_write> counts:array<atomic<u32>>;
/** Where the kept ranks of the tile \`tile\` stand (\`adaptiveSpawn\`): the second half of the mask, as many words as the first and from a
 *  multiple of 64 of them, the integration's own binding of it (\`headerBinding\`, \`resources.ts\`). */
fn spHeaderAt(tile:u32)->u32{return arrayLength(&mask)/2u+tile;}
@group(0) @binding(${B.indices}) var<storage,read_write> indices:array<u32>;
/** The pixel the uniform probe of \`tile\` stands on this image, as its placement wrote it (\`spStayingPixel\`). */
fn spPlacedPixel(tile:vec2u)->vec2u{
 let word=pixels[spIndexOf(tile)];
 return vec2u(word&0xffffu,word>>16u);
}
/** The record of the uniform probe of \`tile\`: its surface at the pixel it was written at. */
fn spCornerProbe(tile:vec2u)->SpProbe{
 let s=spSurfaceAt(spPlacedPixel(tile));
 return SpProbe(s.P,select(-1.0,spDepthOf(s.P),s.lit),s.N,0.0,s.foliage,s.hair);
}
/** Writes the probe \`index\` of the atlas: the surface at \`pix\`, the speed it moves at and its kind; on a lit surface, lists it after
 *  the two counts (\`spListedAtlas\`), in the order the threads reach the list: what the kernels over the probes are dispatched over. */
fn spWriteProbe(index:u32,pix:vec2u){
 let s=spSurfaceAt(pix);
 if(s.lit){atomicStore(&counts[2u+atomicAdd(&counts[1],1u)],index);}
 let at=vec2i(spAtlasOf(index));
 textureStore(info,at,vec4f(s.P,select(-1.0,spDepthOf(s.P),s.lit)));
 textureStore(normal,at,vec4u(spProbeWord(s.N,select(0.0,spMotionOf(vec2i(pix),s.P,vec2f(0.0)).speed,s.lit),s.foliage,s.hair),0u,0u,0u));
 pixels[index]=pix.x|(pix.y<<16u);
}`,
)

/**
 * THE UNIFORM PROBES: every tile of the image takes a probe on a pixel of its own, held (`placeUniform`): its surface — the world point,
 * the normal, the depth — written in the atlas; the same thread empties its tile's mask and kept ranks, and the first the count of
 * adaptive probes, which `adaptiveNumber` sets. `probeArgs`, once the adaptive probes are placed, writes the arguments the kernels over the
 * probes in use are dispatched by: the rows of the list of the probes on a lit surface (`spWriteProbe`, its count emptied before
 * the pass), the trace texels over them and the texels of each level of the filtered radiance, in groups of 8 × 8.
 *
 * A UNIFORM PROBE STAYS ON THE SURFACE IT STOOD ON while that surface is seen at its pixel or beside it (`spStayingPixel`, #1598): the image
 * is drawn at a sub-pixel jitter that turns every image, so a pixel within half a pixel of a silhouette shows one surface on one image and
 * the other on the next, and the pixels round a probe there would take or lose a corner on their plane at each turn. Where the history is
 * read (`SP_FLAG_TEMPORAL`) and the last image's record of the same uniform probe, at its place in the atlas, stood on a lit surface, the
 * probe takes its own pixel where its surface holds that point — on its plane and near its point (`spStandsOn`, `spOnPlane`) —, else the
 * first of the eight pixels round it, in a fixed order, whose surface holds it, else its own. A still view's probes stay on their
 * surfaces whatever the jitter: an edge moves by half a pixel at most, so the surface stays among the eight. A probe whose surface left the
 * eight, or with no record, takes its own pixel's. AT THE JITTER'S FIRST PHASE (`SP_FLAG_CANONICAL_JITTER`: the temporal pass's `sample`
 * zero, the phase a still view is held on, or no jitter) every probe takes its own pixel's surface: two worlds that reached one still view
 * by other histories meet the same jitter there and place their probes alike from then on, where a probe a moving view left on a
 * silhouette's other surface held it for ever, a few pixels of other light at rest (the ghost proof of the indirect light). At rest that
 * surface is the one the probe takes again at every first phase, and holds between them: no image moves it. The pixel written is the one it stands on: the trace starts there, and the
 * adaptive placement reads the probe there (`spPlacedPixel`). Cost: one load of the last record a probe; at a silhouette's or a mover's
 * edge, up to eight pixels' surfaces more.
 */
const PLACE_UNIFORM = wgslBlock(
  'PLACE_UNIFORM',
  [
    PLACE_DECLARATIONS,
    SP_ON_PLANE,
    WORKGROUP_THREADS_WGSL,
    listWgsl({ name: 'contentTiles', group: 0, binding: B.tiles, entry: 'u32', append: true }),
    listWgsl({ name: 'pixelTiles', group: 0, binding: B.pixelTiles, entry: 'u32', append: true }),
    listWgsl({
      name: 'occlusionTiles',
      group: 0,
      binding: B.occlusionTiles,
      entry: 'u32',
      append: true,
    }),
  ],
  `${wgslConsts({ SP_PIXEL_TILE: PIXEL_TILE_SIDE })}
@group(0) @binding(${B.historyInfo}) var historyInfo:texture_2d<f32>;
@group(0) @binding(${B.args}) var<storage,read_write> args:array<u32>;
/**
 * WHETHER THE SAMPLES OF \`tile\` MAY STAND ON A SURFACE: whether a pixel they stand on — the tile's own, moved by its jitter
 * (\`spAdaptivePixel\`), held in the image — holds a depth that is not the background (reverse-Z, zero), read from the nearest bound
 * of the depth pyramid (\`hizCellNearest\`: the closest depth under a cell, which the pyramid's full build writes in every mode and the
 * lighting's build of this image ends before the placement) over the cells of the level of the tile's side that cover those pixels:
 * two by two at most, four loads a tile. A single pixel of geometry in a corner lists the tile; a sample on no surface places no
 * adaptive probe (\`adaptiveMark\`), so a tile left out places none either way.
 */
fn spTileHasContent(tile:vec2u)->bool{
 let first=tile*sp.size.z+spTileJitter(sp.mode.x);
 if(any(first>=sp.size.xy)){return false;}
 return spDepthIn(first,min(first+vec2u(sp.size.z-1u),sp.size.xy-vec2u(1u)));
}
/** Whether a pixel from \`first\` to \`last\` (both held) holds a depth that is not the background: the nearest bound of the depth pyramid
 *  over the cells of the level of the span's side that cover them, two by two at most (\`spTileHasContent\`); every span where the
 *  pyramid holds no coarser level than the depth. */
fn spDepthIn(first:vec2u,last:vec2u)->bool{
 if(hizLevelCount()<2){return true;}
 let span=max(last.x-first.x,last.y-first.y)+1u;
 let level=u32(clamp(i32(firstLeadingBit(span)),1,hizLevelCount()-1));
 let low=first>>vec2u(level);
 let high=last>>vec2u(level);
 for(var y=low.y;y<=high.y;y++){
  for(var x=low.x;x<=high.x;x++){
   if(hizCellNearest(vec2i(vec2u(x,y)),i32(level))>0.0){return true;}
  }
 }
 return false;
}
/**
 * THE MEMORY OF A TILE OF PIXELS (\`spContentKept\`): whether it showed a surface in this image and each of the two before, a bit each,
 * the memory \`kept\` moved by one image. The pixels' passes (the temporal pass, the texel picks) run over a tile while one bit is up: the
 * temporal pass writes what a pixel keeps — its depth, which the next image's reprojection takes a texel of zero for none
 * (\`spReproject\`) — into one of two textures in turn, so a tile is left out only once both hold its zeros, two images after its last
 * surface, and is run again from the first image it shows one. An image whose history is dropped (\`SP_FLAG_TEMPORAL\` down: a cut, a
 * new size, whose tiles another memory's places may name) runs every tile, and the two images after it.
 */
fn spContentKept(kept:u32,content:bool)->u32{
 if(!spFlag(SP_FLAG_TEMPORAL)){return 7u;}
 return ((kept<<1u)|select(0u,1u,content))&7u;
}
/** The first tile of \`side\` pixels, along each axis, whose first pixel lies in the probe tile \`tile\` or past it: those of a probe tile
 *  run from its own to the next one's, so each lies in one probe tile. */
fn spFirstTile(tile:vec2u,side:u32)->vec2u{return (tile*sp.size.z+vec2u(side-1u))/side;}
/**
 * THE TILES OF THE NEAR OCCLUSION (\`spListOcclusionTiles\`): eight by eight of its texels, \`SP_OCCLUSION_DOWNSAMPLE\` pixels a side each — a
 * workgroup of its pass, as the whole image's dispatch cut them —, those whose first pixel lies in the probe tile \`tile\`, each listed
 * (\`x | y << 16\`) where its pixels or those of the texel round its edge hold a depth (\`spDepthIn\`, up to nine loads of the pyramid a
 * tile). What the temporal pass reads of the occlusion this image is the texel a pixel picks among the four round its own, the three by
 * three round it, of lit cells, and the first of the four where it picks none: all within a texel of a pixel that shows a surface. No
 * memory: the occlusion is read in its own image alone.
 */
fn spListOcclusionTiles(tile:vec2u){
 let side=8u*SP_OCCLUSION_DOWNSAMPLE;
 let tiles=(sp.size.xy+vec2u(side-1u))/side;
 let first=spFirstTile(tile,side);
 let end=min(spFirstTile(tile+vec2u(1u),side),tiles);
 for(var y=first.y;y<end.y;y++){
  for(var x=first.x;x<end.x;x++){
   let at=vec2u(x,y)*side;
   let low=at-min(at,vec2u(SP_OCCLUSION_DOWNSAMPLE));
   let high=min(at+vec2u(side-1u+SP_OCCLUSION_DOWNSAMPLE),sp.size.xy-vec2u(1u));
   if(spDepthIn(low,high)){occlusionTiles.entries[occlusionTilesAppend(1u,1u)]=x|(y<<16u);}
  }
 }
}
/** The tiles of pixels (\`PIXEL_TILE_SIDE\`) whose first pixel lies in the probe tile \`tile\`, each in one probe tile: each one's memory
 *  moved (\`spContentKept\`, in the second half of the list's entries, which the list's head leaves be) and the tile listed, \`x | y << 16\`,
 *  while it holds a bit. One load of the pyramid a tile of pixels. */
fn spListPixelTiles(tile:vec2u){
 let tiles=(sp.size.xy+vec2u(SP_PIXEL_TILE-1u))/SP_PIXEL_TILE;
 let first=spFirstTile(tile,SP_PIXEL_TILE);
 let end=min(spFirstTile(tile+vec2u(1u),SP_PIXEL_TILE),tiles);
 let half=arrayLength(&pixelTiles.entries)/2u;
 for(var y=first.y;y<end.y;y++){
  for(var x=first.x;x<end.x;x++){
   let at=y*tiles.x+x;
   if(at>=half){continue;}
   let pixel=vec2u(x,y)*SP_PIXEL_TILE;
   let kept=spContentKept(pixelTiles.entries[half+at],spDepthIn(pixel,min(pixel+vec2u(SP_PIXEL_TILE-1u),sp.size.xy-vec2u(1u))));
   pixelTiles.entries[half+at]=kept;
   if(kept!=0u){pixelTiles.entries[pixelTilesAppend(1u,1u)]=x|(y<<16u);}
  }
 }
}
/** Whether the surface at \`pix\` is lit and holds the point \`Q\`: on its plane (\`spOnPlane\`) and as near its own point, by the same
 *  measure — a face seen edge-on holds on its plane the wall just past its silhouette, never near its points. */
fn spStandsOn(pix:vec2u,Q:vec3f)->bool{
 let s=spSurfaceAt(pix);
 let depth=spDepthOf(s.P);
 let apart=distance(Q,s.P)/depth;
 return s.lit&&spOnPlane(Q,s.P,s.N,depth)&&exp2(SP_FILTER_PLANE_SCALE*apart*apart)>SP_FILTER_MIN_WEIGHT;
}
/** The pixel the uniform probe of \`tile\` stands on: its own, or, where the surface of its last record left it, the first pixel beside it that shows that surface. */
fn spStayingPixel(tile:vec2u)->vec2u{
 let own=spUniformPixel(tile,sp.mode.x);
 if(!spFlag(SP_FLAG_TEMPORAL)||spFlag(SP_FLAG_CANONICAL_JITTER)){return own;}
 let kept=textureLoad(historyInfo,vec2i(tile),0);
 if(!(kept.w>0.0)||spStandsOn(own,kept.xyz)){return own;}
 let last=vec2i(sp.size.xy)-vec2i(1);
 for(var k=0u;k<9u;k++){
  if(k==4u){continue;}
  let beside=vec2u(clamp(vec2i(own)+vec2i(i32(k%3u),i32(k/3u))-vec2i(1),vec2i(0),last));
  if(spStandsOn(beside,kept.xyz)){return beside;}
 }
 return own;
}
@compute @workgroup_size(8,8)
fn placeUniform(@builtin(global_invocation_id) id:vec3u){
 if(any(id.xy>=sp.grid.xy)){return;}
 let tile=id.y*sp.grid.x+id.x;
 atomicStore(&mask[tile],0u);
 atomicStore(&mask[spHeaderAt(tile)],0u);
 if(all(id.xy==vec2u(0u))){atomicStore(&counts[0],0u);}
 spWriteProbe(spIndexOf(id.xy),spStayingPixel(id.xy));
 // The tiles the adaptive placement runs over (\`spTileHasContent\`), a workgroup of it \`${TILE_LANES}\` of them.
 if(sp.grid.w>0u&&spTileHasContent(id.xy)){contentTiles.entries[contentTilesAppend(1u,${TILE_LANES})]=tile;}
 // The tiles of pixels the pixels' passes run over (\`spContentKept\`), a workgroup each.
 spListPixelTiles(id.xy);
 // The tiles the near occlusion runs over (\`spListOcclusionTiles\`), a workgroup each.
 spListOcclusionTiles(id.xy);
}
@compute @workgroup_size(1)
fn probeArgs(){
 let rows=min(sp.grid.z,(atomicLoad(&counts[1])+sp.grid.x-1u)/sp.grid.x);
 args[0]=sp.grid.x;
 args[1]=rows;
 args[2]=1u;
 args[3]=(sp.grid.x*sp.counts.w+7u)/8u;
 args[4]=(rows*sp.counts.w+7u)/8u;
 args[5]=1u;
 // Each level of the filtered radiance, its texels with the border (\`gatherMipSide\`) in groups of 8 × 8.
 for(var level=0u;level<SP_GATHER_LEVELS;level++){
  let side=(sp.counts.w+(1u<<SP_GATHER_LEVELS))>>level;
  let at=${VIEW_PROBE_ARGS.levels}u+3u*level;
  args[at]=(sp.grid.x*side+7u)/8u;
  args[at+1u]=(rows*side+7u)/8u;
  args[at+2u]=1u;
 }
}`,
)

/**
 * THE ADAPTIVE PROBES, in two steps over the tiles whose uniform probes do not cover a surface, a thread a sample of each tile the uniform
 * placement listed with content (`spTileHasContent`, `spSampleOf`): `adaptiveMark` takes,
 * for each tile, `SP_SAMPLES` pixels of it and marks, in a word of the tile's, those whose four uniform probes weigh under
 * the minimum (`spInterpolation`: the surface at a plane the probes' planes are not), and `adaptiveSpawn` keeps each marked
 * sample unless a sample of a lower rank, in its own tile or its neighbours', already covers it (`spAdaptiveWeight`),
 * marking the survivors by rank in their tile; `adaptiveNumber` then numbers them after the uniform probes in the order of the tiles
 * and of the ranks, and `adaptiveWrite` writes each at its number and lists it at its rank in its tile, up to the most the atlas
 * holds. A uniform probe is the surface at the pixel it was written at: its record is the same whether it is written or read again here
 * (`spCornerProbe`, at `spPlacedPixel`), so the weights need no read of the atlas.
 */
const PLACE_ADAPTIVE = wgslBlock(
  'PLACE_ADAPTIVE',
  [
    PLACE_DECLARATIONS,
    spWay,
    WORKGROUP_THREADS_WGSL,
    listWgsl({ name: 'contentTiles', group: 0, binding: B.tiles, entry: 'u32', append: false }),
  ],
  `/** A thread a sample of a tile: its tile, its rank among the tile's samples. */
struct SpSample{tile:vec2u,rank:u32,valid:bool,}
/** The sample of the thread of rank \`i\`: the rank \`i % SP_SAMPLES\` of the tile the list of the tiles with content holds at \`i / SP_SAMPLES\`
 *  (\`spTileHasContent\`), none past its end. */
fn spSampleOf(i:u32)->SpSample{
 let at=i/SP_SAMPLES;
 if(at>=contentTiles.count){return SpSample(vec2u(0u),0u,false);}
 let tile=contentTiles.entries[at];
 return SpSample(vec2u(tile%sp.grid.x,tile/sp.grid.x),i%SP_SAMPLES,true);
}
@compute @workgroup_size(WORKGROUP_THREADS)
fn adaptiveMark(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let at=spSampleOf(flatIndex(id,n,WORKGROUP_THREADS));
 if(!at.valid){return;}
 let pix=spAdaptivePixel(at.tile,at.rank);
 if(any(pix>=sp.size.xy)){return;}
 let s=spSurfaceAt(pix);
 if(!s.lit){return;}
 // The placement weighs its samples' probes by their plane alone (no \`seen\`): a probe behind a step covers no sample by its way (\`spCoversSample\`).
 let covered=spInterpolation(pix,s.P,s.N,spDepthOf(s.P),s.foliage,vec3f(0.0));
 if(!spCoversSample(pix,s,covered)){atomicOr(&mask[at.tile.y*sp.grid.x+at.tile.x],1u<<at.rank);}
}
/** Whether the probe at the pixel \`to\` and the point \`Q\` stands on the surface of the sample \`pix\` (\`s\`) as the image shows it, the way
 *  read only where the probe could lie behind a step, off both the shading plane and the image's own (\`spWayCanFailSeen\`,
 *  \`spOnSurfaceOnScreen\`); a sheet's sample, lit from its back, as before. */
fn spSampleSees(pix:vec2u,s:SpSurface,to:vec2u,Q:vec3f)->bool{
 if(s.foliage||!spWayCanFailSeen(spWayTo(pix,s.P,s.z,to),pix,s.P,s.N,s.z,Q)){return true;}
 return spOnSurfaceOnScreen(pix,s.P,s.N,s.z,to,Q);
}
/**
 * Whether the uniform probes round the sample \`pix\` (\`s\`), weighing \`covered\`, cover it: their weights reach the minimum, those
 * behind a step of the image's surface from the sample — or across the sky — left out (\`spSampleSees\`, #1598). A van's rear face
 * whose one covering probe stood on its wheel under the bumper, half weighed by the plane, was covered: no adaptive probe of its own,
 * the wheel's dark nook its light. Where no probe is left out the test is the sum's alone, as before.
 */
fn spCoversSample(pix:vec2u,s:SpSurface,covered:SpWeights)->bool{
 var held=dot(covered.w,vec4f(1.0));
 if(held<SP_MIN_WEIGHT){return false;}
 for(var corner=0u;corner<4u;corner++){
  let w=covered.w[corner];
  if(!(w>0.0)){continue;}
  let tile=min(covered.tile+vec2u(corner%2u,corner/2u),sp.grid.xy-vec2u(1u));
  if(!spSampleSees(pix,s,spPlacedPixel(tile),spCornerProbe(tile).P)){
   held-=w;
   if(held<SP_MIN_WEIGHT){return false;}
  }
 }
 return true;
}
/** Whether the sample \`pix\` of rank \`rank\` is covered by a marked sample of a lower rank round it. */
fn spCovered(pix:vec2u,rank:u32,s:SpSurface,depth:f32)->bool{
 let full=clamp(vec2f(pix)-vec2f(spTileJitter(sp.mode.x)),vec2f(0.0),vec2f(sp.size.xy)-vec2f(1.0));
 let first=min(vec2u(full/f32(sp.size.z)),max(sp.grid.xy,vec2u(2u))-vec2u(2u));
 var covered=vec4f(0.0);
 for(var corner=0u;corner<4u;corner++){
  let cornerTile=min(first+vec2u(corner%2u,corner/2u),sp.grid.xy-vec2u(1u));
  var bits=atomicLoad(&mask[cornerTile.y*sp.grid.x+cornerTile.x]);
  while(bits!=0u){
   let k=firstTrailingBit(bits);
   bits^=1u<<k;
   if(k>=rank){break;}
   let other=spAdaptivePixel(cornerTile,k);
   let Q=spSurfaceAt(other).P;
   let weight=spAdaptiveWeight(pix,s.P,s.N,depth,s.foliage,other,Q,vec3f(0.0));
   // A sample behind a step of the image's surface covers none (\`spSampleSees\`): the face keeps its own probe.
   if(weight.x>covered[corner]&&spSampleSees(pix,s,other,Q)){covered[corner]=weight.x;}
   if(covered.x+covered.y+covered.z+covered.w>=SP_MIN_WEIGHT){return true;}
  }
 }
 return false;
}
/** Kept probes are numbered in the fixed order of the tiles then of the ranks, never in the order the threads arrive. Numbering by arrival (a counter shared by the group for the number in the group, a second for the group's base, a third for the rank in the tile) gives one
 *  scene, from one image to the next, other numbers, other tile lists, other probes kept past the atlas's capacity and other winners for the ties between a tile's probes. Here \`adaptiveSpawn\` only marks the ranks kept,
 *  \`adaptiveNumber\` gives each tile its first number by a prefix sum, \`adaptiveWrite\` the number of each rank: two images of the same inputs number alike, and the first probes in that order are those kept when the atlas runs short. */
@compute @workgroup_size(WORKGROUP_THREADS)
fn adaptiveSpawn(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let at=spSampleOf(flatIndex(id,n,WORKGROUP_THREADS));
 if(!at.valid){return;}
 let tileIndex=at.tile.y*sp.grid.x+at.tile.x;
 if((atomicLoad(&mask[tileIndex])&(1u<<at.rank))==0u){return;}
 let pix=spAdaptivePixel(at.tile,at.rank);
 let s=spSurfaceAt(pix);
 if(spCovered(pix,at.rank,s,spDepthOf(s.P))){return;}
 // Kept, not yet numbered: the numbers follow the order of the tiles then of the ranks (\`adaptiveNumber\`), never the order the threads of this dispatch reach this line in.
 atomicOr(&mask[spHeaderAt(tileIndex)],1u<<at.rank);
}
/** Writes each kept probe at its number: the tile's first plus the kept probes of a lower rank in it. The list of a tile holds the number of the probe of each rank; the numbers from \`sp.grid.w\` up fit no row of the atlas and are read as none. */
@compute @workgroup_size(WORKGROUP_THREADS)
fn adaptiveWrite(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let at=spSampleOf(flatIndex(id,n,WORKGROUP_THREADS));
 if(!at.valid){return;}
 let tileIndex=at.tile.y*sp.grid.x+at.tile.x;
 let kept=atomicLoad(&mask[spHeaderAt(tileIndex)]);
 if((kept&(1u<<at.rank))==0u){return;}
 let adaptive=atomicLoad(&mask[tileIndex])+countOneBits(kept&((1u<<at.rank)-1u));
 indices[tileIndex*SP_SAMPLES+at.rank]=adaptive;
 if(adaptive>=sp.grid.w){return;}
 spWriteProbe(sp.counts.y+adaptive,spAdaptivePixel(at.tile,at.rank));
}`,
)

/** The numbering of the adaptive probes kept (`adaptiveNumber`), in the placement's program: the adaptive placement's kernels read the list
 *  of the tiles with content alone, this one writes the count the arguments of the kernels over the probes follow. */
const PLACE_NUMBER = wgslBlock(
  'PLACE_NUMBER',
  [PLACE_DECLARATIONS, LANE_SCAN_WGSL],
  `/** The number of the first adaptive probe of each tile: the probes kept by the tiles before it, in the tiles' order, left in the tile's word of the mask, which nothing reads any more; the total in the count. One workgroup. */
@compute @workgroup_size(WORKGROUP_THREADS)
fn adaptiveNumber(@builtin(local_invocation_index) lane:u32){
 let tiles=sp.grid.x*sp.grid.y;
 let span=laneRun(lane,tiles);
 ${laneRunOffsets('tile', 'span', 'lane', '0u+', 'countOneBits(atomicLoad(&mask[spHeaderAt(tile)]))', 'atomicStore(&mask[tile],cursor)')}
 if(lane==0u){atomicStore(&counts[0],laneSums[WORKGROUP_THREADS-1u]);}
}`,
)

/** The placement's program over `samples` of a tile, the filtered radiance holding `levels` levels of detail (`viewProbeGatherNumMips`), the
 *  near occlusion reduced by `occlusionDownsample`: the
 *  uniform probes and their arguments, the adaptive ones. */
export const placeShader = (
  samples: readonly [number, number],
  levels = 1,
  occlusionDownsample = 1,
) =>
  wgslProgram(
    `${spParams(B.params)}
${wgslConsts({ SP_GATHER_LEVELS: levels, SP_OCCLUSION_DOWNSAMPLE: occlusionDownsample })}`,
    [
      spCommon(samples),
      spWeights,
      spSurface(B.normals, B.flags),
      spVectors(B.vectors),
      PLACE_UNIFORM,
      PLACE_NUMBER,
    ],
  )

/** The adaptive placement's program over `samples` of a tile (`adaptiveMark`, `adaptiveSpawn`, `adaptiveWrite`), dispatched over the list
 *  of the tiles with content the uniform placement fills. */
export const adaptiveShader = (samples: readonly [number, number]) =>
  wgslProgram(spParams(B.params), [
    spCommon(samples),
    spWeights,
    spSurface(B.normals, B.flags),
    spVectors(B.vectors),
    PLACE_ADAPTIVE,
  ])
