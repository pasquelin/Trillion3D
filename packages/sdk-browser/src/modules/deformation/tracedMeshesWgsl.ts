import { NO_INDEX } from '../../../../math/src/wgsl/constants.ts'
import { wgslConsts } from '../../../../math/src/wgsl/consts.ts'
import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { pow2FromExponent } from '../../../../math/src/wgsl/integer.ts'
import { transformPoint } from '../../../../math/src/wgsl/projection.ts'
import { PALETTE_FLOATS } from '../../../../sdk-core/src/world/animation/engine.ts'
import { WAVE_FLOATS } from '../../../../sdk-core/src/fluids/waves.ts'
import {
  RAY_TRACING_LEAF_COUNT_SHIFT,
  RAY_TRACING_LEAF_OFFSET_MASK,
  RAY_TRACING_MIN_EXPONENT,
  RAY_TRACING_NODE_BYTES,
  RAY_TRACING_RECORD_AT,
  RAY_TRACING_TRIANGLE_BYTES,
  RAY_TRACING_WIDTH,
} from '../../../../sdk-core/src/contracts/rayTracingAbi.ts'
import { RAY_TRACING_RECORD_WORDS } from '../../../../sdk-core/src/lighting/rayTracingFile.ts'
import {
  DEFORMATION_HEAD_AT,
  DEFORMATION_HEAD_WORDS,
  DEFORMATION_MOVE_WORDS,
  DEFORMATION_VERTEX,
} from '../../../../sdk-core/src/lighting/rayTracingDeformation.ts'
import { waveOffsetOf } from '../../geometry/cluster/waveTermsWgsl.ts'
import {
  paletteJointFn,
  skinBlendFn,
  type PaletteSource,
} from '../../geometry/cluster/skinBlendWgsl.ts'
import { computeStorageEntry, computeUniformEntry } from '../../gpu/core/computeBindings.ts'
import { WORKGROUP_THREADS_WGSL } from '../../gpu/dispatch/grid.ts'
import {
  POSE_AT,
  POSE_PLACE,
  POSE_WORLD_FLOATS,
  POSED_NODE_HIGH,
  POSED_NODE_WORDS,
} from '../../lighting/rays/sceneTrace/sceneTracePoseLayout.ts'
import { sceneTraceParamsWgsl } from '../../lighting/rays/sceneTrace/sceneTraceWgsl.ts'

/** The bindings of the pass that poses the meshes the rays meet: the scene trace's parameters, geometry and table, the jobs
 *  (`TRACED_JOB_WORDS` each), and where a dispatch's own begin (`tmSlot`, at a dynamic offset). */
export const TRACED_MESH_BINDING = { params: 0, geometry: 1, table: 2, jobs: 3, slot: 4 } as const
export const tracedMeshLayoutEntries = () => [
  computeUniformEntry(TRACED_MESH_BINDING.params),
  computeStorageEntry(TRACED_MESH_BINDING.geometry, false),
  computeStorageEntry(TRACED_MESH_BINDING.table, true),
  computeStorageEntry(TRACED_MESH_BINDING.jobs, false),
  computeUniformEntry(TRACED_MESH_BINDING.slot, { hasDynamicOffset: true, minBindingSize: 16 }),
]

/** The pass's two kernels: the vertices where the pose puts them, then the nodes' boxes over them, the deepest first. */
export const TRACED_MESH_ENTRY = { vertices: 'poseVertices', boxes: 'poseBoxes' } as const
/** The words of a job, a workgroup's: the placement, the first of its vertices or nodes, and how many, one word over. */
export const TRACED_JOB_WORDS = 4

/** The poses' reads: the floats of the scene trace's table. */
const POSE_SOURCE: PaletteSource = {
  prefix: 'tmPose',
  float: (at) => `bitcast<f32>(stTable[${at}])`,
}
const R = RAY_TRACING_RECORD_AT
const { params, geometry, table, jobs, slot } = TRACED_MESH_BINDING

/**
 * THE MESHES A POSE MOVES, POSED FOR THE RAYS (#1867): for each placement whose pose changed, `poseVertices` moves each vertex of its run-time
 * tree once, as the deformation stage moves the vertices the rasters draw (`deformWgsl.ts`, `deformVertex`: the targets, then the joints,
 * then the waves), and `poseBoxes` writes each node over the vertices and the nodes under it, its children's boxes quantised as the file's: those the walk reads
 * (`sceneTraceDeformWgsl.ts`). A dispatch writes the nodes of one depth: a node's children lie one deeper, written by the dispatch before.
 * A box is grown by a few units of the last place, as the file's are (`StNode.slack`), so that the slab test never misses what it holds.
 */
export const TRACED_MESH_WGSL = wgslProgram(
  `${wgslConsts({
    TM_NODE_VECS: RAY_TRACING_NODE_BYTES / 16,
    TM_TRIANGLE_VECS: RAY_TRACING_TRIANGLE_BYTES / 16,
    TM_WIDTH: RAY_TRACING_WIDTH,
    TM_COUNT_SHIFT: RAY_TRACING_LEAF_COUNT_SHIFT,
    TM_OFFSET_MASK: RAY_TRACING_LEAF_OFFSET_MASK,
    TM_RECORD: RAY_TRACING_RECORD_WORDS,
    TM_FIRST_NODE: R.firstNode,
    TM_NODES: R.nodeCount,
    TM_FIRST_TRIANGLE: R.firstTriangle,
    TM_HEAD: DEFORMATION_HEAD_WORDS,
    TM_INFLUENCES: DEFORMATION_HEAD_AT.influences,
    TM_TARGETS: DEFORMATION_HEAD_AT.targets,
    TM_VERTICES: DEFORMATION_HEAD_AT.verticesAt,
    TM_MOVES: DEFORMATION_HEAD_AT.movesAt,
    TM_MOVE: DEFORMATION_MOVE_WORDS,
    TM_JOINTS: POSE_AT.joints,
    TM_POSED: POSE_AT.targets,
    TM_WAVES: POSE_AT.waves,
    TM_MESH: POSE_AT.mesh,
    TM_PALETTE: POSE_AT.palette,
    TM_PLACE: POSE_PLACE,
    TM_JOINT: PALETTE_FLOATS,
    TM_WORLD: POSE_WORLD_FLOATS,
    TM_WAVE: WAVE_FLOATS,
    TM_NODE: POSED_NODE_WORDS,
    TM_HIGH: POSED_NODE_HIGH,
  })}
${wgslConsts({ TM_MIN_EXPONENT: RAY_TRACING_MIN_EXPONENT }, 'i32')}
@group(0) @binding(${geometry}) var<storage,read> stGeometry:array<vec4u>;
@group(0) @binding(${table}) var<storage,read_write> stTable:array<u32>;
@group(0) @binding(${jobs}) var<storage,read> tmJobs:array<vec4u>;
@group(0) @binding(${slot}) var<uniform> tmSlot:vec4u;
/** A placement's mesh: its record's word, its pose's, its record's part of the deformation table (NO_INDEX for none: each corner its own
 *  vertex), and where its boxes and its vertices begin. */
struct TmMesh{record:u32,pose:u32,part:u32,boxes:u32,vertices:u32,}
fn tmMeshOf(placement:u32)->TmMesh{
 let rank=stTable[stParams.placementWord+placement];
 let record=rank*TM_RECORD;
 let pose=stParams.poseWord+(stTable[stParams.poseWord+placement]&TM_PLACE);
 let boxes=stParams.poseWord+stTable[pose+TM_MESH];
 var part=NO_INDEX;
 if(stParams.deformWord!=NO_INDEX){
  let own=stTable[stParams.deformWord+rank];
  if(own!=0u){part=stParams.deformWord+own;}
 }
 return TmMesh(record,pose,part,boxes,boxes+TM_NODE*stTable[record+TM_NODES]);
}
fn tmVec3(at:u32)->vec3f{return bitcast<vec3f>(vec3u(stTable[at],stTable[at+1u],stTable[at+2u]));}
fn tmWrite(at:u32,p:vec3f){
 let words=bitcast<vec3u>(p);
 stTable[at]=words.x;stTable[at+1u]=words.y;stTable[at+2u]=words.z;
}
/** Corner corner at rest, counted from the first triangle of the mesh. */
fn tmRest(m:TmMesh,corner:u32)->vec3f{
 let at=stParams.triangleBase+(stTable[m.record+TM_FIRST_TRIANGLE]+corner/3u)*TM_TRIANGLE_VECS;
 let v0=stGeometry[at];
 let v1=stGeometry[at+1u];
 let own=corner%3u;
 if(own==0u){return bitcast<vec3f>(v0.xyz);}
 if(own==1u){return bitcast<vec3f>(vec3u(v0.w,v1.x,v1.y));}
 return bitcast<vec3f>(vec3u(v1.z,v1.w,stGeometry[at+2u].x));
}
/** The 4×4 matrix at word at of the table, column by column. */
fn tmMatrix(at:u32)->mat4x4f{
 return mat4x4f(${Array.from({ length: 16 }, (_, k) => `bitcast<f32>(stTable[at+${k}u])`).join(',')});
}
/** How far the count waves from word at carry the world point p (the stage's deformWaves, its displacement alone: no normal). */
fn tmWaves(at:u32,count:u32,p:vec3f)->vec3f{
 var d=vec3f(0.0);
 for(var i=0u;i<count;i++){
  let b=at+i*TM_WAVE;
  ${waveOffsetOf((at) => `bitcast<f32>(stTable[${at}])`)}
 }
 return d;
}
${paletteJointFn(POSE_SOURCE)}
${skinBlendFn(POSE_SOURCE, {
  name: 'tmSkin',
  params: 'own:u32,influences:u32',
  influences: 'influences',
  weight: 'bitcast<f32>(stTable[own+influences+k])',
  joint: 'stTable[own+k]',
})}
/** The words of a vertex (deformationVertexWords, the one rule). */
fn tmVertexWords(influences:u32,targets:u32)->u32{
 return ${DEFORMATION_VERTEX.corner}u+${DEFORMATION_VERTEX.perInfluence}u*influences+select(0u,${DEFORMATION_VERTEX.moves}u,targets>0u);
}
/** Vertex vertex of the mesh m where its pose puts it, in its placement's space. */
fn tmPosed(m:TmMesh,vertex:u32)->vec3f{
 let joints=stTable[m.pose+TM_JOINTS];
 let posed=stTable[m.pose+TM_POSED];
 let palette=m.pose+TM_PALETTE;
 let weights=palette+joints*TM_JOINT;
 var p:vec3f;
 if(m.part==NO_INDEX){p=tmRest(m,vertex);}
 else{
  let influences=stTable[m.part+TM_INFLUENCES];
  let targets=stTable[m.part+TM_TARGETS];
  let words=m.part+TM_HEAD;
  let at=words+stTable[m.part+TM_VERTICES]+vertex*tmVertexWords(influences,targets);
  let own=at+${DEFORMATION_VERTEX.corner}u;
  p=tmRest(m,stTable[at]);
  if(targets>0u){
   let list=own+${DEFORMATION_VERTEX.perInfluence}u*influences;
   let first=words+stTable[m.part+TM_MOVES]+stTable[list]*TM_MOVE;
   for(var k=0u;k<stTable[list+1u];k++){
    let moveAt=first+k*TM_MOVE;
    let shape=stTable[moveAt];
    if(shape>=posed){continue;}
    let weight=bitcast<f32>(stTable[weights+shape]);
    if(weight!=0.0){p+=weight*tmVec3(moveAt+1u);}
   }
  }
  if(influences>0u&&joints>0u){p=tmSkin(own,influences,palette,joints,vec4f(p,1.0));}
 }
 let waves=stTable[m.pose+TM_WAVES];
 if(waves==0u){return p;}
 let at=weights+posed;
 let world=transformPoint(tmMatrix(at),p);
 return transformPoint(tmMatrix(at+16u),world+tmWaves(at+TM_WORLD,waves,world));
}
/** The exponent of the least power of two whose 255 steps span extent, as the file's nodes take theirs. */
fn tmExponent(extent:f32)->i32{
 if(extent<=0.0){return TM_MIN_EXPONENT;}
 return clamp(i32((bitcast<u32>(extent/255.0)>>23u)&255u)-126,TM_MIN_EXPONENT,127);
}
/** Node node (its rank among the record's) over what lies under it, as the file lays a node: the box of each child on the grid of its own. */
fn tmNode(m:TmMesh,node:u32){
 let at=(stTable[m.record+TM_FIRST_NODE]+node)*TM_NODE_VECS;
 let inner=stGeometry[at].w>>24u;
 let links=stGeometry[at+1u];
 var lows:array<vec3f,TM_WIDTH>;
 var highs:array<vec3f,TM_WIDTH>;
 var low=vec3f(3e38);
 var high=vec3f(-3e38);
 for(var slot=0u;slot<TM_WIDTH;slot++){
  lows[slot]=vec3f(3e38);
  highs[slot]=vec3f(-3e38);
  let bit=1u<<slot;
  if((inner&bit)!=0u){
   let child=m.boxes+(links.x+countOneBits(inner&(bit-1u)))*TM_NODE;
   lows[slot]=tmVec3(child);
   highs[slot]=tmVec3(child+TM_HIGH);
  }else{
   let code=(select(links.z,links.w,slot>=4u)>>((slot&3u)*8u))&255u;
   let first=3u*(links.y+(code&TM_OFFSET_MASK));
   for(var corner=first;corner<first+3u*(code>>TM_COUNT_SHIFT);corner++){
    var vertex=corner;
    if(m.part!=NO_INDEX){vertex=stTable[m.part+TM_HEAD+corner];}
    let p=tmVec3(m.vertices+3u*vertex);
    let slack=abs(p)*4.8e-7;
    lows[slot]=min(lows[slot],p-slack);
    highs[slot]=max(highs[slot],p+slack);
   }
  }
  low=min(low,lows[slot]);
  high=max(high,highs[slot]);
 }
 let out=m.boxes+node*TM_NODE;
 let exponents=vec3i(tmExponent(high.x-low.x),tmExponent(high.y-low.y),tmExponent(high.z-low.z));
 let scale=vec3f(pow2FromExponent(exponents.x),pow2FromExponent(exponents.y),pow2FromExponent(exponents.z));
 // Two words an axis, a byte a child: the least corners, then the greatest.
 var grid:array<u32,12>;
 for(var slot=0u;slot<TM_WIDTH;slot++){
  if(lows[slot].x>highs[slot].x){continue;}
  let least=vec3u(clamp(floor((lows[slot]-low)/scale),vec3f(0.0),vec3f(255.0)));
  let most=vec3u(clamp(ceil((highs[slot]-low)/scale),vec3f(0.0),vec3f(255.0)));
  let word=slot>>2u;
  let shift=(slot&3u)*8u;
  grid[word]|=least.x<<shift;
  grid[2u+word]|=least.y<<shift;
  grid[4u+word]|=least.z<<shift;
  grid[6u+word]|=most.x<<shift;
  grid[8u+word]|=most.y<<shift;
  grid[10u+word]|=most.z<<shift;
 }
 tmWrite(out,low);
 stTable[out+3u]=(u32(exponents.x)&255u)|((u32(exponents.y)&255u)<<8u)|((u32(exponents.z)&255u)<<16u)|(inner<<24u);
 for(var word=0u;word<12u;word++){stTable[out+4u+word]=grid[word];}
 tmWrite(out+TM_HIGH,high);
}
@compute @workgroup_size(WORKGROUP_THREADS)
fn ${TRACED_MESH_ENTRY.vertices}(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) thread:u32){
 let job=tmJobs[tmSlot.x+group.x];
 if(thread>=job.z){return;}
 let m=tmMeshOf(job.x);
 tmWrite(m.vertices+3u*(job.y+thread),tmPosed(m,job.y+thread));
}
@compute @workgroup_size(WORKGROUP_THREADS)
fn ${TRACED_MESH_ENTRY.boxes}(@builtin(workgroup_id) group:vec3u,@builtin(local_invocation_index) thread:u32){
 let job=tmJobs[tmSlot.x+group.x];
 if(thread>=job.z){return;}
 tmNode(tmMeshOf(job.x),job.y+thread);
}`,
  [
    NO_INDEX,
    WORKGROUP_THREADS_WGSL,
    pow2FromExponent,
    transformPoint,
    sceneTraceParamsWgsl(0, params, true),
  ],
)
