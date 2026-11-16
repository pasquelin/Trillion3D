import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { spCommon, spParams } from '../../../lighting/bounce/screen/commonWgsl.ts'
import { spProbeWord, spSurface, spWay, spWeights } from './probesWgsl.ts'
import {
  SCREEN_PROBE_FORMATS as F,
  bindingTable,
} from '../../../lighting/bounce/screen/screenProbeLayout.ts'
import { LANE_SCAN_WGSL, laneRunOffsets } from '../../../gpu/core/laneScanWgsl.ts'
import { spVectors } from '../../../lighting/bounce/screen/vectorsWgsl.ts'

/** The placement group's bindings: the image's normals and flags beside its depth (the reflection group's),
 *  the probes' records, the pixel of every probe, the mask of the samples that need an adaptive probe, the
 *  count of adaptive probes placed, each tile's own count and list, the surfaces' vectors, the indirect arguments
 *  the kernels over the probes in use are dispatched by, and the last image's records (where a uniform probe stood). */
export const PLACE_BINDINGS = bindingTable({
  params: [0, 'uniform'],
  normals: [1, 'float'],
  flags: [2, 'uint'],
  info: [3, { store: F.info }],
  normal: [4, { store: F.normal }],
  pixels: [5, 'buffer'],
  mask: [6, 'buffer'],
  counts: [7, 'buffer'],
  header: [8, 'buffer'],
  indices: [9, 'buffer'],
  vectors: [10, 'uint'],
  args: [11, 'buffer'],
  historyInfo: [12, 'float'],
})

const B = PLACE_BINDINGS.at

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
@group(0) @binding(${B.header}) var<storage,read_write> header:array<atomic<u32>>;
@group(0) @binding(${B.indices}) var<storage,read_write> indices:array<u32>;
@group(0) @binding(${B.args}) var<storage,read_write> args:array<u32>;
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
/** Writes the probe \`index\` of the atlas: the surface at \`pix\`, the speed it moves at and its kind. */
fn spWriteProbe(index:u32,pix:vec2u){
 let s=spSurfaceAt(pix);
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
 * probes in use are dispatched by: the atlas's rows that hold one, and the trace texels over them in groups of 8 × 8.
 *
 * A UNIFORM PROBE STAYS ON THE SURFACE IT STOOD ON while that surface is seen at its pixel or beside it (`spStayingPixel`, #1598): the image
 * is drawn at a sub-pixel jitter that turns every image, so a pixel within half a pixel of a silhouette shows one surface on one image and
 * the other on the next, and the pixels round a probe there would take or lose a corner on their plane at each turn. Where the history is
 * read (`SP_FLAG_TEMPORAL`) and the last image's record of the same uniform probe, at its place in the atlas, stood on a lit surface, the
 * probe takes its own pixel where its surface holds that point — on its plane and near its point (`spStandsOn`, `spOnPlane`) —, else the
 * first of the eight pixels round it, in a fixed order, whose surface holds it, else its own. A still view's probes stay on their
 * surfaces whatever the jitter: an edge moves by half a pixel at most, so the surface stays among the eight. A probe whose surface left the
 * eight, or with no record, takes its own pixel's. The pixel written is the one it stands on: the trace starts there, and the
 * adaptive placement reads the probe there (`spPlacedPixel`). Cost: one load of the last record a probe; at a silhouette's or a mover's
 * edge, up to eight pixels' surfaces more.
 */
const PLACE_UNIFORM = wgslBlock(
  'PLACE_UNIFORM',
  [PLACE_DECLARATIONS, SP_ON_PLANE],
  `@group(0) @binding(${B.historyInfo}) var historyInfo:texture_2d<f32>;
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
 if(!spFlag(SP_FLAG_TEMPORAL)){return own;}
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
 atomicStore(&header[tile],0u);
 if(all(id.xy==vec2u(0u))){atomicStore(&counts[0],0u);}
 spWriteProbe(spIndexOf(id.xy),spStayingPixel(id.xy));
}
@compute @workgroup_size(1)
fn probeArgs(){
 let placed=min(atomicLoad(&counts[0]),sp.grid.w);
 let rows=min(sp.grid.z,(sp.counts.y+placed+sp.grid.x-1u)/sp.grid.x);
 args[0]=sp.grid.x;
 args[1]=rows;
 args[2]=1u;
 args[3]=(sp.grid.x*sp.counts.w+7u)/8u;
 args[4]=(rows*sp.counts.w+7u)/8u;
 args[5]=1u;
}`,
)

/**
 * THE ADAPTIVE PROBES, in two steps over the tiles whose uniform probes do not cover a surface: `adaptiveMark` takes,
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
  [PLACE_DECLARATIONS, LANE_SCAN_WGSL, spWay],
  `/** A thread a sample of a tile: its tile, its rank among the tile's samples. */
struct SpSample{tile:vec2u,rank:u32,valid:bool,}
fn spSampleOf(id:vec2u)->SpSample{
 let tile=id/vec2u(SP_SAMPLES_X,SP_SAMPLES_Y);
 let sub=id%vec2u(SP_SAMPLES_X,SP_SAMPLES_Y);
 return SpSample(tile,sub.x+SP_SAMPLES_X*sub.y,all(tile<sp.grid.xy));
}
@compute @workgroup_size(8,8)
fn adaptiveMark(@builtin(global_invocation_id) id:vec3u){
 let at=spSampleOf(id.xy);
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
@compute @workgroup_size(8,8)
fn adaptiveSpawn(@builtin(global_invocation_id) id:vec3u){
 let at=spSampleOf(id.xy);
 if(!at.valid){return;}
 let tileIndex=at.tile.y*sp.grid.x+at.tile.x;
 if((atomicLoad(&mask[tileIndex])&(1u<<at.rank))==0u){return;}
 let pix=spAdaptivePixel(at.tile,at.rank);
 let s=spSurfaceAt(pix);
 if(spCovered(pix,at.rank,s,spDepthOf(s.P))){return;}
 // Kept, not yet numbered: the numbers follow the order of the tiles then of the ranks (\`adaptiveNumber\`), never the order the threads of this dispatch reach this line in.
 atomicOr(&header[tileIndex],1u<<at.rank);
}
/** The number of the first adaptive probe of each tile: the probes kept by the tiles before it, in the tiles' order, left in the tile's word of the mask, which nothing reads any more; the total in the count. One workgroup. */
@compute @workgroup_size(WORKGROUP_THREADS)
fn adaptiveNumber(@builtin(local_invocation_index) lane:u32){
 let tiles=sp.grid.x*sp.grid.y;
 let span=laneRun(lane,tiles);
 ${laneRunOffsets('tile', 'span', 'lane', '0u+', 'countOneBits(atomicLoad(&header[tile]))', 'atomicStore(&mask[tile],cursor)')}
 if(lane==0u){atomicStore(&counts[0],laneSums[WORKGROUP_THREADS-1u]);}
}
/** Writes each kept probe at its number: the tile's first plus the kept probes of a lower rank in it. The list of a tile holds the number of the probe of each rank; the numbers from \`sp.grid.w\` up fit no row of the atlas and are read as none. */
@compute @workgroup_size(8,8)
fn adaptiveWrite(@builtin(global_invocation_id) id:vec3u){
 let at=spSampleOf(id.xy);
 if(!at.valid){return;}
 let tileIndex=at.tile.y*sp.grid.x+at.tile.x;
 let kept=atomicLoad(&header[tileIndex]);
 if((kept&(1u<<at.rank))==0u){return;}
 let adaptive=atomicLoad(&mask[tileIndex])+countOneBits(kept&((1u<<at.rank)-1u));
 indices[tileIndex*SP_SAMPLES+at.rank]=adaptive;
 if(adaptive>=sp.grid.w){return;}
 spWriteProbe(sp.counts.y+adaptive,spAdaptivePixel(at.tile,at.rank));
}`,
)

/** The placement's program over `samples` of a tile: the uniform probes and their arguments, the adaptive ones. */
export const placeShader = (samples: readonly [number, number]) =>
  wgslProgram(spParams(B.params), [
    spCommon(samples),
    spWeights,
    spSurface(B.normals, B.flags),
    spVectors(B.vectors),
    PLACE_UNIFORM,
    PLACE_ADAPTIVE,
  ])
