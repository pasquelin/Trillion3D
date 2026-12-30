import { wgslProgram } from '../../../../math/src/wgsl/assemble.ts'
import { wgslConsts } from '../../../../math/src/wgsl/consts.ts'
import { wgslBlock, wgslFn } from '../../../../math/src/wgsl/decl.ts'
import { NO_INDEX } from '../../../../math/src/wgsl/constants.ts'
import { doubleAsSingle } from '../../../../math/src/wgsl/f32.ts'
import { rayInverseDirection, transformHalfExtent } from '../../../../math/src/wgsl/geometry.ts'
import { wgslF32 } from '../../../../math/src/wgsl/number.ts'
import { markReachWgsl, reachUnboundedWgsl } from '../../geometry/dag/placement/rootReach.ts'
import { MARK_WORD, ROOT_WORD } from '../../geometry/dag/frameTable.ts'
import { MARGIN } from '../../geometry/dag/placement/placementTree.ts'
import { DAG_BINDING, DAG_READ_TABLES_WGSL } from '../../geometry/dag/shader/bindings.ts'
import { worldAtEyeWgsl } from '../../geometry/dag/shader/worldPoseWgsl.ts'
import { eyeAsSingle } from '../../geometry/dag/tree/treeWalkWgsl.ts'
import { worldTableWgsl } from '../../geometry/dag/worlds/worldTable.ts'
import { POSE_MOVED } from '../rays/sceneTrace/sceneTracePoseLayout.ts'
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../gpu/dispatch/grid.ts'
import { NO_RAY_TRACING_ROOT } from '../../visibility/shader/castingMark.ts'

/**
 * THE MOVERS' LIST OF AN IMAGE (#1598): the boxes, gathered by the world's cells, of the placements whose pose moved since the last drawn
 * frame — each cluster its box now and its box at the last drawn image —, which every pass that must tell a mover's light from the still
 * world's reads: the view probes (their rays traced through a mover past their reach, the mover's level, `../bounce/viewProbes/`) and the
 * reflections. One listing an image, whoever reads it (`moverList.ts`), from what every path that draws holds: the cut's own tables (its
 * roots' nodes, frames and worlds, `DAG_READ_TABLES_WGSL`) and the poses the last drawn frame drew (`previous`, `../../geometry/dag/previousPoses.ts`)
 * —, so a world whose rays are marched through the world field lists what travels as one cast through the triangles does. Those cast
 * through the triangles meet what deforms in its pose (#1867): where a pose moved, its placement is listed too, its world still or not, by the
 * word the scene trace's table holds of it (`POSE_MOVED`, from `placements.y`; none, `NO_INDEX`, without a trace or a pose that moved). No ray tests every placement: it tests the clusters, `MOVER_CLUSTERS` at most.
 *
 * Listed once an image a pose moved, a thread a placement (`listMovers`), past the list's clearing (`clearMovers`). A placement with a root,
 * one traced rays may meet (`NO_RAY_TRACING_ROOT` down) and of a bounded reach, whose world at the eye is not the one the last drawn frame drew
 * it at (`worldsWorldAtEye` against `previousWorldAtEye`: the test of `placementMotionAtEye`, exact — a pose that moved at all, never a share of
 * a depth), joins the cluster of its box's centre's cell (`MOVER_CELL` metres a side, the cell's key held by the first free cluster from its
 * hash on): its root's box grown by its reach, carried by each world to the world in single precision from the eye and grown past that
 * rounding as the scene trace's culling grows a box (`moverWorldBox`), grows the cluster's box now and its box before (each corner's
 * coordinate a word whose order is the float's, `moverOrder`, the low ones complemented, so one `atomicMax` grows either from the cleared
 * zeros). Past `MOVER_CLUSTERS` cells a mover grows the cluster its hash names: bigger boxes, never more boxes a ray tests.
 *
 * Words (`MOVER_LIST_WORDS`): the head — the clusters held, a bit each, then three spare —, then `MOVER_CLUSTER_WORDS` a cluster, four
 * `vec4u`: its cell's key and its low corner now, a spare and its high corner now, a spare and its low corner before, a spare and its high
 * corner before. A reader binds them as a uniform (`moverListRead`).
 */
const MOVER_CLUSTERS = 32
/** The side of the world's cells the movers are gathered by, in metres: the parts of one vehicle in one cluster, two vehicles a cell apart in two. */
const MOVER_CELL = 8
const MOVER_LIST_HEAD = 4
/** The words of a cluster: four `vec4u`. */
const MOVER_CLUSTER_WORDS = 16
/** The words of the list. */
export const MOVER_LIST_WORDS = MOVER_LIST_HEAD + MOVER_CLUSTERS * MOVER_CLUSTER_WORDS
/** The words of the listing's parameters: the eye's three doubles (`eyeXY`, `eyeZ`), then the placements the cut's tables hold and the word their poses' begin at, how many
 *  the table has room for. */
export const MOVER_PARAMS_WORDS = 12

/** The listing's bindings, its one group: the cut's tables at the culling's bindings (`DAG_BINDING`), the poses the last drawn frame drew, the
 *  list written and its parameters. */
export const MOVER_LIST_BINDING = { list: 20, params: 21, poses: 22 } as const

/** The listing's entries: the clearing of the list, then the listing a thread a placement. */
export const CLEAR_MOVERS = 'clearMovers',
  LIST_MOVERS = 'listMovers'

const MOVER_LIST_CONSTS = wgslBlock(
  'MOVER_LIST_CONSTS',
  [],
  wgslConsts({ MOVER_CLUSTERS, MOVER_CLUSTER_WORDS }),
)

/** A cluster's words: the key of the cell, the clusters' coordinate words, the growth of a cluster's box now (`at` 1) or before (`at` 9). */
const MOVER_LIST_WRITE = `@group(0) @binding(${MOVER_LIST_BINDING.list}) var<storage,read_write> moverWords:array<atomic<u32>>;
struct MoverParams{eyeXY:vec4u,eyeZ:vec4u,placements:vec4u,}
@group(0) @binding(${MOVER_LIST_BINDING.params}) var<uniform> moverParams:MoverParams;
@group(0) @binding(${MOVER_LIST_BINDING.poses}) var<storage,read> moverPoses:array<u32>;
struct MoverBox{low:vec3f,high:vec3f,}
fn moverOrder(x:f32)->u32{
 let bits=bitcast<u32>(x);
 return select(bits|0x80000000u,0xffffffffu^bits,(bits&0x80000000u)!=0u);
}
fn moverCellKey(centre:vec3f)->u32{
 let cell=vec3u(vec3i(floor(centre*${wgslF32(1 / MOVER_CELL)})));
 return ((cell.x*73856093u)^(cell.y*19349663u)^(cell.z*83492791u))|1u;
}
fn moverCluster(key:u32)->u32{
 for(var i=0u;i<MOVER_CLUSTERS;i++){
  let c=(key+i)%MOVER_CLUSTERS;
  let held=atomicCompareExchangeWeak(&moverWords[${MOVER_LIST_HEAD}u+c*MOVER_CLUSTER_WORDS],0u,key);
  if(held.exchanged||held.old_value==key){return c;}
 }
 return key%MOVER_CLUSTERS;
}
fn moverGrow(at:u32,box:MoverBox){
 for(var a=0u;a<3u;a++){
  atomicMax(&moverWords[at+a],0xffffffffu^moverOrder(box.low[a]));
  atomicMax(&moverWords[at+4u+a],moverOrder(box.high[a]));
 }
}
fn moverWorldBox(world:mat4x4f,low:vec3f,high:vec3f,eye:vec3f)->MoverBox{
 let placed=eye+(world*vec4f((low+high)*0.5,1.0)).xyz;
 let extent=transformHalfExtent(world,(high-low)*0.5);
 let far=max(abs(eye),abs(placed)+extent);
 let grown=extent+vec3f(max(max(far.x,far.y),far.z)*${wgslF32(MARGIN)});
 return MoverBox(placed-grown,placed+grown);
}`

/** The program that lists the movers' clusters (`clearMovers`, then `listMovers`). */
export const MOVER_LIST_WGSL = wgslProgram(
  `${wgslConsts({
    ML_ROOT_WORD: ROOT_WORD,
    ML_MARK_WORD: MARK_WORD,
    ML_NO_RAY_TRACING: NO_RAY_TRACING_ROOT,
    ML_WORDS: MOVER_LIST_WORDS,
    ML_POSE_MOVED: POSE_MOVED,
  })}
${MOVER_LIST_WRITE}
fn moverPlacement(w:u32){
 let root=framesWord(w,ML_ROOT_WORD);
 if(root==NO_INDEX){return;}
 let mark=framesWord(w,ML_MARK_WORD);
 if((mark&ML_NO_RAY_TRACING)!=0u||reachUnbounded(mark)){return;}
 let now=worldsWorldAtEye(w,moverParams.eyeXY,moverParams.eyeZ);
 let before=previousWorldAtEye(w,moverParams.eyeXY,moverParams.eyeZ);
 let posed=moverParams.placements.y!=NO_INDEX&&(moverPoses[moverParams.placements.y+w]&ML_POSE_MOVED)!=0u;
 if(!posed&&all(now[0]==before[0])&&all(now[1]==before[1])&&all(now[2]==before[2])&&all(now[3]==before[3])){return;}
 let eye=${eyeAsSingle('moverParams.eyeXY', 'moverParams.eyeZ.xy')};
 let reach=vec3f(markReach(mark));
 // A pose that moved, or was lost, may have reached farther at the last image.
 let reachBefore=max(reach,vec3f(select(0.0,bitcast<f32>(moverPoses[moverParams.placements.y+moverParams.placements.z+w]),posed)));
 let low=nodesLow(root);
 let high=nodesHigh(root);
 let box=moverWorldBox(now,low-reach,high+reach,eye);
 let c=moverCluster(moverCellKey((box.low+box.high)*0.5));
 let at=${MOVER_LIST_HEAD}u+c*MOVER_CLUSTER_WORDS;
 moverGrow(at+1u,box);
 moverGrow(at+9u,moverWorldBox(before,low-reachBefore,high+reachBefore,eye));
 atomicOr(&moverWords[0],1u<<c);
}
@compute @workgroup_size(WORKGROUP_THREADS) fn ${CLEAR_MOVERS}(@builtin(global_invocation_id) id:vec3u){
 if(id.x<ML_WORDS){atomicStore(&moverWords[id.x],0u);}
}
@compute @workgroup_size(WORKGROUP_THREADS) fn ${LIST_MOVERS}(@builtin(global_invocation_id) id:vec3u,@builtin(num_workgroups) n:vec3u){
 let w=flatIndex(id,n,WORKGROUP_THREADS);
 if(w<moverParams.placements.x){moverPlacement(w);}
}`,
  [
    MOVER_LIST_CONSTS,
    DAG_READ_TABLES_WGSL,
    worldAtEyeWgsl('worlds'),
    worldTableWgsl('previous', { group: 0, binding: DAG_BINDING.previous, access: 'read' }),
    worldAtEyeWgsl('previous'),
    doubleAsSingle,
    transformHalfExtent,
    markReachWgsl,
    reachUnboundedWgsl,
    NO_INDEX,
    FLAT_INDEX_WGSL,
    WORKGROUP_THREADS_WGSL,
  ],
)

/** Where the ray from `P` along `d` enters the box `low`–`high` and leaves it (none before `P`), and the face it enters by: the axis whose slab
 *  it enters last, twice, plus one where it goes down that axis — face 0 the low x face a ray going up x enters by. A ray that misses has its
 *  entry past its exit. */
const MOVER_BOX_ENTRY = wgslFn(
  'moverBoxEntry',
  [rayInverseDirection],
  `fn moverBoxEntry(low:vec3f,high:vec3f,P:vec3f,d:vec3f)->vec3f{
 let inverse=rayInverseDirection(d);
 let first=(low-P)*inverse;
 let second=(high-P)*inverse;
 let near=min(first,second);
 let far=max(first,second);
 var axis=0u;
 if(near.y>near.x){axis=1u;}
 if(near.z>near[axis]){axis=2u;}
 let face=axis*2u+select(1u,0u,d[axis]>0.0);
 return vec3f(max(near[axis],0.0),min(min(far.x,far.y),far.z),f32(face));
}`,
)

/**
 * THE LIST AS ITS READERS BIND IT, the uniform at `binding` of group 0 (`MoverList`, `moverList`): the clusters held (`moverList.held.x`, a
 * bit each) and, of cluster `c`, its world box now (`moverLow`, `moverHigh`) and at the last drawn image (`moverLowBefore`,
 * `moverHighBefore`), in single precision — a reader takes them to its own frame from its eye —; with them the slab test that tells where a
 * ray crosses a box and by which face (`moverBoxEntry`). A reader asks the list only at an image it was listed (`moverList.ts`): else its
 * words are another image's.
 */
export const moverListRead = (binding: number) =>
  wgslBlock(
    `moverListRead(${binding})`,
    [MOVER_LIST_CONSTS, MOVER_BOX_ENTRY],
    `struct MoverList{held:vec4u,clusters:array<vec4u,${(MOVER_CLUSTERS * MOVER_CLUSTER_WORDS) / 4}>,}
@group(0) @binding(${binding}) var<uniform> moverList:MoverList;
fn moverCoordinate(word:u32)->f32{return bitcast<f32>(select(0xffffffffu^word,word&0x7fffffffu,(word&0x80000000u)!=0u));}
fn moverLowAt(words:vec4u)->vec3f{
 return vec3f(moverCoordinate(0xffffffffu^words.y),moverCoordinate(0xffffffffu^words.z),moverCoordinate(0xffffffffu^words.w));
}
fn moverHighAt(words:vec4u)->vec3f{return vec3f(moverCoordinate(words.y),moverCoordinate(words.z),moverCoordinate(words.w));}
fn moverLow(c:u32)->vec3f{return moverLowAt(moverList.clusters[4u*c]);}
fn moverHigh(c:u32)->vec3f{return moverHighAt(moverList.clusters[4u*c+1u]);}
fn moverLowBefore(c:u32)->vec3f{return moverLowAt(moverList.clusters[4u*c+2u]);}
fn moverHighBefore(c:u32)->vec3f{return moverHighAt(moverList.clusters[4u*c+3u]);}`,
  )
