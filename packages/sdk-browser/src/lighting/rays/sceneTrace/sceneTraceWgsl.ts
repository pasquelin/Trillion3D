import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { wgslBlock, wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { NO_INDEX } from '../../../../../math/src/wgsl/constants.ts'
import {
  faceNormal,
  rayBoxFrom,
  rayInverseDirection,
  rayHitWeights,
  rayTriangleHit,
} from '../../../../../math/src/wgsl/geometry.ts'
import { pow2FromExponent } from '../../../../../math/src/wgsl/integer.ts'
import { transformPoint } from '../../../../../math/src/wgsl/projection.ts'
import { inverseTranspose3, unitOrZero } from '../../../../../math/src/wgsl/inverseTranspose.ts'
import {
  RAY_TRACING_FLAG_ACTOR,
  RAY_TRACING_FLAG_ALL_TRANSLUCENT,
  RAY_TRACING_FLAG_SKY,
  RAY_TRACING_FLAG_TRANSLUCENT,
  RAY_TRACING_FLAG_TWO_SIDED,
  RAY_TRACING_LEAF_COUNT_SHIFT,
  RAY_TRACING_LEAF_OFFSET_MASK,
  RAY_TRACING_LEAF_TRIANGLES,
  RAY_TRACING_NODE_BYTES,
  RAY_TRACING_MIN_EXPONENT,
  RAY_TRACING_RECORD_AT,
  RAY_TRACING_STACK,
  RAY_TRACING_TRIANGLE_AT,
  RAY_TRACING_TRIANGLE_BYTES,
  RAY_TRACING_WIDTH,
} from '../../../../../sdk-core/src/contracts/rayTracingAbi.ts'
import { RAY_TRACING_RECORD_WORDS } from '../../../../../sdk-core/src/lighting/rayTracingFile.ts'
import { fieldLayout } from '../../../gpu/core/fieldLayout.ts'
import { computeBufferEntry, computeUniformEntry } from '../../../gpu/core/computeBindings.ts'
import { CASTS_NO_SHADOW } from '../../../visibility/shader/spriteWgsl.ts'
import { WORLD_SPACE_ROOT } from '../../../visibility/shader/castingMark.ts'
import { DAG_READ_TABLES_WGSL } from '../../../geometry/dag/shader/bindings.ts'
import { worldAtEyeWgsl } from '../../../geometry/dag/shader/worldPoseWgsl.ts'
import {
  TREE_BLOCK,
  PLACEMENT_TREE_WALK_WGSL,
  placementTreeCast,
  TREE_STEPS,
} from '../../../geometry/dag/tree/treeWalkWgsl.ts'
import { PLACEMENT_ENTER_WGSL } from '../rayPlacementWgsl.ts'
import {
  TRACED_MATERIAL_AT,
  TRACED_MATERIAL_FLAGS,
  TRACED_MATERIAL_WORDS,
} from './materialWords.ts'
import type { SceneTrace } from './sceneTraceResources.ts'
import { WIDE_TRAVERSAL_WGSL, wideTraversal } from '../wideTraversalWgsl.ts'
import { ST_DEFORM_WGSL } from './sceneTraceDeformWgsl.ts'

/** The nodes a structure's walk keeps for later, the stack its walk is given: as many as the compiler lets a walk of any tree
 *  of the file need (`RAY_TRACING_STACK`, `stack_need`), so that the walk of a tree is never cut short by it. */
const BLAS_STACK = RAY_TRACING_STACK

/** The boxes of the trees a ray that asks it (`ST_SHORT_WALK`, in a program of `sceneTraceWgsl`'s `shortWalk`) tests, the placement tree's children and the primitives' nodes together: a pass waits for its
 *  slowest ray, and a ray that grazes a street walks the trees of every block along it, milliseconds on any machine. Past it the trace is incomplete: a nearer triangle may stay untested. */
const ST_MOST_NODES = 512
/** The nodes and the triangles of the posed meshes a trace may go through whatever `params.maxIterations`, which lets it more where it is higher
 *  (`stSpend`), counted together: forty times what the costliest ray of a crowd of thirty deformed bodies of 25 000 triangles takes (219), and
 *  little enough that a pose that spoils a tree never costs the device. */
const ST_MOST_WORK = 8192

/** A cell's word in the table (`sceneTraceResources.ts`): the bit that says the cut draws the cell's actor, and under it
 *  (`SCENE_TRACE_CELL_OBJECT_MASK`) the object a hit on the actor is told to a hit table by (`StHit.object`), plus one: zero for an
 *  actor with none, which a hit then names `NO_INDEX`, as a miss does. */
export const SCENE_TRACE_CELL_DRAWN = 0x80000000
const SCENE_TRACE_CELL_OBJECT_MASK = 0x7fffffff

/**
 * The scene trace's parameters, one uniform (`sceneTraceResources.ts` writes it): the eye the
 * rays and the placements are taken to — three doubles, as a ray of the ray query holds its origin —,
 * the culling radius in metres (where the screen's far trace of a reflection begins; the largest number
 * while no culling is on), the squared tangent of the culling angle, the bound on the steps of a trace,
 * the placement tree's top (none without a tree), the
 * placements the packing holds, where in the table buffer the table from a placement to its
 * record begins, the world's directory (none without HLOD actors in the file), where the words
 * of the HLOD cells (`SCENE_TRACE_CELL_DRAWN`) begin, how many an instance of the world DAG
 * holds, the two distances, in metres, under which a ray that asks it (`ST_SKIP_NEAR`)
 * passes a hit by: a back face of a one-sided primitive, any hit on a two-sided one, and the
 * culling of the placements (`sceneCullWgsl.ts`, which writes the words of the table at `cullWord`, one for
 * each placement, nonzero for one left out of the image): its mode, its switches (`SCENE_CULL_FLAGS`), the
 * direction the view looks along and the scale of the instances' draw distances, and whether the translucent primitives of a mesh that has
 * an opaque one are left out of the rays that ask it (`ST_SKIP_TRANSLUCENT`; `skipsTranslucentSections`, one by default), and where in the table the
 * placements' material words begin (`materialWord`, `TRACED_MATERIAL_WORDS` a placement, which the traced translucency reads a hit's material from), where in the geometry the triangles begin (`triangleBase`, in `vec4u`), and where in the table the corners' attributes, their cutout coordinates and the material words of the HLOD actors begin (`cornerWord`, `maskWord`, `actorWord`, `TRACED_MATERIAL_WORDS` for each rank an actor's record names), and where the deformation table of the records that deform begins (`deformWord`, `RayTracing.deformations`: a word for each record, zero for one that does not deform, else where its part lies from `deformWord`), `NO_INDEX` where none deforms; and where the poses of the deformed placements begin (`poseWord`, `sceneTracePoses.ts`: a word
 * for each placement, zero for one that does not deform, else where its pose lies from `poseWord`), `NO_INDEX` where none deforms.
 */
export const SCENE_TRACE_PARAMS = fieldLayout('StParams', [
  ['eyeXY', 'vec4u'],
  ['eyeZ', 'vec2u'],
  ['cullRadius', 'f32'],
  ['culledTanAngleSq', 'f32'],
  ['maxIterations', 'u32'],
  ['treeRoot', 'u32'],
  ['placements', 'u32'],
  ['placementWord', 'u32'],
  ['worldRecord', 'u32'],
  ['cellsWord', 'u32'],
  ['cells', 'u32'],
  ['skipBackFaceDistance', 'f32'],
  ['skipTwoSidedDistance', 'f32'],
  ['cullWord', 'u32'],
  ['cullMode', 'u32'],
  ['cullFlags', 'u32'],
  ['viewDirection', 'vec3f'],
  ['viewDistanceScale', 'f32'],
  ['skipsTranslucentSections', 'u32'],
  ['excludesSky', 'u32'],
  ['materialWord', 'u32'],
  ['triangleBase', 'u32'],
  ['cornerWord', 'u32'],
  ['maskWord', 'u32'],
  ['actorWord', 'u32'],
  ['worldWord', 'u32'],
  ['worlds', 'u32'],
  ['deformWord', 'u32'],
  ['poseWord', 'u32'],
  ['blockWord', 'u32'],
  ['blocks', 'u32'],
] as const)

/** The parameters' uniform `stParams` at binding `binding` of group `group`: what the trace and the culling pass share. */
export const sceneTraceParamsWgsl = (group: number, binding: number) =>
  wgslBlock(
    `sceneTraceParams(${group},${binding})`,
    [],
    `${SCENE_TRACE_PARAMS.wgsl}
@group(${group}) @binding(${binding}) var<uniform> stParams:StParams;
/** The eye's z words as the world at the eye takes its second operand (worldAtEyeWgsl): the x and y words are stParams.eyeXY. */
fn stEyeZ()->vec4u{return vec4u(stParams.eyeZ,0u,0u);}`,
  )

/**
 * The scene trace's declarations in group `group` from binding `first` (`sceneTraceLayoutEntries`
 * is their layout): `stParams`, `stGeometry` (the file's nodes, five `vec4u` a node, then from `stParams.triangleBase` its triangles, three `vec4u` a triangle), `stTable` (which also holds, from `stParams.cornerWord`, the attributes of the triangles' corners, from `stParams.maskWord`, their cutout coordinates and, from `stParams.deformWord`, how the triangles of the records that deform move). The trace takes two storage bindings, so that the programs that bind it stay within a stage's eight. The placement tree and the
 * placements' worlds are not here: they are the cut's record tables, listed beside
 * (`DAG_READ_TABLES_WGSL`, group 0 at the culling's bindings).
 */
const sceneTraceBindings = (group: number, first: number) =>
  wgslBlock(
    `sceneTraceBindings(${group},${first})`,
    [sceneTraceParamsWgsl(group, first)],
    `@group(${group}) @binding(${first + 1}) var<storage,read> stGeometry:array<vec4u>;
@group(${group}) @binding(${first + 2}) var<storage,read> stTable:array<u32>;`,
  )

/** The layout entries of `sceneTraceBindings` from `first`, and of the cut's tables it reads beside
 *  them: `dagReadLayoutEntries` (`../../../geometry/dag/shader/bindings.ts`), in group 0. */
export const sceneTraceLayoutEntries = (first: number): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(first),
  computeBufferEntry(first + 1, 'read-only-storage'),
  computeBufferEntry(first + 2, 'read-only-storage'),
]

/** The bindings the scene trace takes from `first`: a program that binds more of its own in the group starts past them. */
export const SCENE_TRACE_BINDINGS = 3

/** The bind group entries of `sceneTraceBindings` from `first`, over the resources of `trace`, whose table
 *  `syncPlacements` has made. */
export const sceneTraceBindEntries = (
  trace: Pick<SceneTrace, 'params' | 'geometry' | 'table'>,
  first: number,
): GPUBindGroupEntry[] =>
  [trace.params, trace.geometry, trace.table].map((buffer, at) => ({
    binding: first + at,
    resource: { buffer },
  }))

/** The words the image's culling keeps for a placement at `stParams.cullWord` (`sceneCullWgsl.ts`): its word, then its world box's low and high corners from these two. */
export const SCENE_CULL_LOW = 1,
  SCENE_CULL_HIGH = 4,
  SCENE_CULL_WORDS = 7

/** The words kept for a block of members of the placement tree (`TREE_BLOCK`) at `stParams.blockWord`: the low corner of the box round its members' boxes, then the high one. */
export const SCENE_BLOCK_WORDS = 6
/** The word before the blocks', whether the image joined them: the image's culling writes zero in it, the kernel that joins them one (`sceneCullWgsl.ts`). */
export const SCENE_BLOCKS_HEAD = 1

/** The word of the culling's table (`sceneCullWgsl.ts`) for a placement no ray meets — outside its draw distances, out of the rays, or
 *  parked —; any other word but zero under `SCENE_CULL_LEFT_OUT` is a placement culled by size or distance. */
export const SCENE_CULL_UNDRAWN = 2

/** The bits of a culling's word that say whether the image left the placement out (0 kept, 1 culled, `SCENE_CULL_UNDRAWN`), and the bit beside
 *  them that says its pose moved since the last drawn frame (`SCENE_CULL_MOVED`: its world at the trace's eye is not the one the previous image
 *  drew it at, `sceneCullWgsl.ts`), which a ray that asks it passes it by for (`ST_SKIP_MOVING`). */
export const SCENE_CULL_LEFT_OUT = 3
export const SCENE_CULL_MOVED = 4

/** What a ray's `flags` choose: the first hit, ignoring the faces toward the ray or those away from it, the shadow
 *  rule (the placements that cast none), the translucent primitives left out, the near hits passed by, the stand-ins of
 *  first-person objects met, the placements this image's culling left out by size or distance met all the same (`sceneCullWgsl.ts`), the translucent
 *  surfaces the imprints hold met all the same (`stLeavesOut`), the placements whose pose moved since the last drawn frame passed by
 *  (`SCENE_CULL_MOVED`: a cache that keeps what its rays find over many images holds none of them). */
const SCENE_TRACE_FLAGS = {
  anyHit: 1,
  cullFront: 2,
  shadow: 4,
  cullBack: 8,
  skipTranslucent: 16,
  skipNear: 32,
  meetWorldSpace: 64,
  barycentric: 128,
  meetTranslucent: 256,
  onlyTranslucent: 512,
  forceOpaque: 1024,
  meetSky: 2048,
  pathRay: 4096,
  accumulate: 8192,
  meetCulled: 16384,
  shortWalk: 32768,
  meetCarded: 65536,
  skipMoving: 131072,
} as const

const R = RAY_TRACING_RECORD_AT
/** A triangle's last vector: its words from the cluster's on, where a directory's entry names its actor and its cell. */
const TAIL = RAY_TRACING_TRIANGLE_AT.cluster & ~3

/** The words and masks the library reads, as the file lays them: a node and a triangle are read as `vec4u`. */
const SCENE_TRACE_CONSTS = wgslConsts({
  ST_NODE_VECS: RAY_TRACING_NODE_BYTES / 16,
  ST_TRIANGLE_VECS: RAY_TRACING_TRIANGLE_BYTES / 16,
  ST_TAIL_VEC: TAIL / 4,
  ST_TAIL_ACTOR: RAY_TRACING_TRIANGLE_AT.cluster - TAIL,
  ST_TAIL_CELL: RAY_TRACING_TRIANGLE_AT.tag - TAIL,
  ST_RECORD_WORDS: RAY_TRACING_RECORD_WORDS,
  ST_RECORD_PRIMITIVE: R.primitive,
  ST_RECORD_FLAGS: R.flags,
  ST_RECORD_FIRST_NODE: R.firstNode,
  ST_RECORD_NODES: R.nodeCount,
  ST_RECORD_FIRST_TRIANGLE: R.firstTriangle,
  ST_RECORD_BOX_MIN: R.boxMin,
  ST_RECORD_BOX_MAX: R.boxMax,
  ST_RECORD_TRIANGLES: R.triangleCount,
  ST_RECORD_MASK_TRIANGLE: R.maskTriangle,
  ST_CELL_DRAWN: SCENE_TRACE_CELL_DRAWN,
  ST_OBJECT_MASK: SCENE_TRACE_CELL_OBJECT_MASK,
  ST_WIDTH: RAY_TRACING_WIDTH,
  ST_MOST_WORK,
  ST_LEAF_TRIANGLES: RAY_TRACING_LEAF_TRIANGLES,
  ST_LEAF_COUNT_SHIFT: RAY_TRACING_LEAF_COUNT_SHIFT,
  ST_LEAF_OFFSET_MASK: RAY_TRACING_LEAF_OFFSET_MASK,
  ST_TWO_SIDED: RAY_TRACING_FLAG_TWO_SIDED,
  ST_TRANSLUCENT: RAY_TRACING_FLAG_TRANSLUCENT,
  ST_ALL_TRANSLUCENT: RAY_TRACING_FLAG_ALL_TRANSLUCENT,
  ST_IS_ACTOR: RAY_TRACING_FLAG_ACTOR,
  ST_SKY: RAY_TRACING_FLAG_SKY,
  ST_CASTS_NO_SHADOW: CASTS_NO_SHADOW,
  ST_ANY_HIT: SCENE_TRACE_FLAGS.anyHit,
  ST_CULL_FRONT: SCENE_TRACE_FLAGS.cullFront,
  ST_SHADOW: SCENE_TRACE_FLAGS.shadow,
  ST_CULL_BACK: SCENE_TRACE_FLAGS.cullBack,
  ST_SKIP_TRANSLUCENT: SCENE_TRACE_FLAGS.skipTranslucent,
  ST_SKIP_NEAR: SCENE_TRACE_FLAGS.skipNear,
  ST_MEET_WORLD_SPACE: SCENE_TRACE_FLAGS.meetWorldSpace,
  ST_BARYCENTRIC: SCENE_TRACE_FLAGS.barycentric,
  ST_MEET_TRANSLUCENT: SCENE_TRACE_FLAGS.meetTranslucent,
  ST_ONLY_TRANSLUCENT: SCENE_TRACE_FLAGS.onlyTranslucent,
  ST_FORCE_OPAQUE: SCENE_TRACE_FLAGS.forceOpaque,
  ST_MEET_SKY: SCENE_TRACE_FLAGS.meetSky,
  ST_PATH_RAY: SCENE_TRACE_FLAGS.pathRay,
  ST_ACCUMULATE: SCENE_TRACE_FLAGS.accumulate,
  ST_MEET_CULLED: SCENE_TRACE_FLAGS.meetCulled,
  ST_SHORT_WALK: SCENE_TRACE_FLAGS.shortWalk,
  ST_MEET_CARDED: SCENE_TRACE_FLAGS.meetCarded,
  ST_SKIP_MOVING: SCENE_TRACE_FLAGS.skipMoving,
  ST_UNDRAWN: SCENE_CULL_UNDRAWN,
  ST_CULL_LEFT_OUT: SCENE_CULL_LEFT_OUT,
  ST_CULL_MOVED: SCENE_CULL_MOVED,
  ST_CULL_WORDS: SCENE_CULL_WORDS,
  ST_BLOCK_WORDS: SCENE_BLOCK_WORDS,
  ST_CULL_LOW: SCENE_CULL_LOW,
  ST_CULL_HIGH: SCENE_CULL_HIGH,
  ST_MATERIAL_WORDS: TRACED_MATERIAL_WORDS,
  ST_MATERIAL_FLAGS_AT: TRACED_MATERIAL_AT.flags,
  ST_MATERIAL_TRANSLUCENT: TRACED_MATERIAL_FLAGS.translucent,
  ST_MATERIAL_CARDED: TRACED_MATERIAL_FLAGS.carded,
  ST_WORLD_SPACE_ROOT: WORLD_SPACE_ROOT,
})
/** The least exponent a node's scale takes, the compiler's (`RAY_TRACING_MIN_EXPONENT`). */
const SCENE_TRACE_SIGNED_CONSTS = wgslConsts({ ST_MIN_EXPONENT: RAY_TRACING_MIN_EXPONENT }, 'i32')

/** The constants, the structures and the state of the trace in progress. */
const ST_TYPES = `${SCENE_TRACE_CONSTS}
${SCENE_TRACE_SIGNED_CONSTS}
struct StRay{origin:vec3f,direction:vec3f,tMin:f32,tMax:f32,flags:u32,}
/** A hit: its distance, the placement it met, its record, its triangle in the file and the object a hit table names its surface by (the
 *  placement, for a placement's; for an HLOD actor's, the object the cut's cell word gives; NO_INDEX for a miss and for an actor with
 *  none), the normal, the faces, and, for a ray that asks it (ST_BARYCENTRIC), the weights of the triangle's second and third corners at the hit:
 *  during the walk the sides of their edges, undivided, and the sum of the three sides (sides), divided once the trace ends (stTrace). */
struct StHit{distance:f32,placement:u32,record:u32,triangle:u32,object:u32,normal:vec3f,bary:vec2f,sides:f32,frontFace:bool,twoSided:bool,hit:bool,}
/** A node of a primitive's structure: its corner, the size of a quantum along each axis, how far a
 *  rounded box may fall short of the exact one, the children that are nodes, the links, the eight
 *  metas and the children's boxes' bytes, as the file lays them. */
struct StNode{corner:vec3f,scale:vec3f,slack:vec3f,internal:u32,childBase:u32,triangleBase:u32,metas:vec2u,grid0:vec4u,grid1:vec4u,grid2:vec4u,}
/** A placement taken into its primitive's space: its rank, its record, the first node, the nodes and
 *  the first triangle of the record, whether the world mirrors, whether the primitive is two-sided, the object its hits
 *  are told by, the word of the table where the cells of its instance begin for the world's directory (NO_INDEX
 *  for any other), and whether its surface is masked, decided once here so that an opaque one never runs the any-hit test. */
struct StInstance{placement:u32,record:u32,firstNode:u32,nodes:u32,firstTriangle:u32,mirrored:bool,twoSided:bool,object:u32,cells:u32,masked:bool,}
/** The trace in progress: its ray, whether it is done (a hit of an any-hit ray), whether it is
 *  complete — the answer to read once stTrace has returned —, and the steps spent. */
var<private> stRay:StRay;
var<private> stDone:bool;
var<private> stComplete:bool;
var<private> stSteps:u32;
/** The nodes visited and the triangles tested in the primitives' trees by the trace in progress. */
var<private> stWork:u32;
/** Whether the trace in progress leaves out the primitive of the record flags flags: its mesh is translucent whole (ST_ALL_TRANSLUCENT),
 *  whatever the image asks, unless the ray meets translucent geometry (ST_MEET_TRANSLUCENT); or it is translucent, the ray asks it (ST_SKIP_TRANSLUCENT) and the image tests the mesh sections' visibility;
 *  or it wears a sky material (ST_SKY) and the ray does not meet it (ST_MEET_SKY, a path tracer's camera ray): the project excludes the sky (excludesSky), or the ray is a path tracer's (ST_PATH_RAY), which ignores that setting. */
fn stSkipsTranslucent(flags:u32)->bool{
 return ((flags&ST_ALL_TRANSLUCENT)!=0u&&(stRay.flags&ST_MEET_TRANSLUCENT)==0u)||((stRay.flags&ST_SKIP_TRANSLUCENT)!=0u&&stParams.skipsTranslucentSections!=0u&&(flags&ST_TRANSLUCENT)!=0u)||((flags&ST_SKY)!=0u&&(stParams.excludesSky!=0u||(stRay.flags&ST_PATH_RAY)!=0u)&&(stRay.flags&ST_MEET_SKY)==0u);
}
/** Whether the trace in progress leaves out the primitive of the record record, whose flags are flags, met through the placement placement
 *  (stSkipsTranslucent), but for a translucent surface the imprints hold, which a ray that asks it (ST_MEET_CARDED) meets (ST_MATERIAL_CARDED,
 *  \`showsInImprints\`, of the material words stMaskWord finds): a ray that reads the imprints where it stops reads the pane they hold there, not
 *  the core behind it, which no imprint holds at that depth. An actor's record that names no material is left out. A ray that does not ask
 *  reads nothing of the table. */
fn stLeavesOut(placement:u32,record:u32,flags:u32)->bool{
 if(!stSkipsTranslucent(flags)){return false;}
 if((stRay.flags&ST_MEET_CARDED)==0u){return true;}
 let word=stMaskWord(placement,record,flags);
 return word==NO_INDEX||(stTable[word+ST_MATERIAL_FLAGS_AT]&ST_MATERIAL_CARDED)==0u;
}`

/** With the `reach` variant (`sceneTraceWgsl`), where a trace stopped by its step bound had got to: the distance of the triangle that found the bound spent (the ray's tMax where none did, or the trace was whole), read once `stTrace` has returned and `stComplete` is false. */
const ST_REACHED = 'var<private> stReached:f32;'

/** The reads of a node of the file, of a child's box and of the table's floats, and the step a triangle met costs. */
const ST_NODE_READS = `/** A node of a posed mesh visited, or a triangle of it tested, whether the ray meets it or not: past ST_MOST_WORK, or the setting where
 *  it is higher, the trace is done and incomplete, so that no pose lets a ray hold the GPU. A mesh at rest counts none: its tree is
 *  the file's, whatever moves. */
fn stSpend(){
 stWork++;
 if(stWork>max(ST_MOST_WORK,stParams.maxIterations)){stComplete=false;stDone=true;}
}
/** A triangle met, a step of the trace: false, the trace done and incomplete, once the bound is spent. */
fn stStep()->bool{
 if(stSteps>=stParams.maxIterations){stComplete=false;stDone=true;return false;}
 stSteps++;
 return true;
}
/** The size of a quantum along each axis, a power of two from the three exponent bytes of word. */
fn stScale(word:u32)->vec3f{
 return vec3f(
  pow2FromExponent(max(bitcast<i32>(word<<24u)>>24u,ST_MIN_EXPONENT)),
  pow2FromExponent(max(bitcast<i32>(word<<16u)>>24u,ST_MIN_EXPONENT)),
  pow2FromExponent(max(bitcast<i32>(word<<8u)>>24u,ST_MIN_EXPONENT)));
}
/** The node of rank rank in the file, as far as its own box needs it: the first of its 80 bytes' five
 *  vec4u (the corner and the exponents with the mask); the links, the metas and the boxes' bytes
 *  (stNodeOpen) are left zero. */
fn stNodeHead(rank:u32)->StNode{return stNodeOf(stGeometry[rank*ST_NODE_VECS]);}
/** The node whose first vec4u is head. */
fn stNodeOf(head:vec4u)->StNode{
 let corner=bitcast<vec3f>(head.xyz);
 let scale=stScale(head.w);
 return StNode(corner,scale,(abs(corner)+scale*255.0)*2.4e-7,head.w>>24u,0u,0u,vec2u(0u),vec4u(0u),vec4u(0u),vec4u(0u));
}
/** The node nd of rank rank with the other four vec4u of its bytes (the links and the metas, the
 *  three groups of the boxes' bytes), laid in 16 bytes: what its children need. */
fn stNodeOpen(nd:StNode,rank:u32)->StNode{
 let at=rank*ST_NODE_VECS;
 let links=stGeometry[at+1u];
 return StNode(nd.corner,nd.scale,nd.slack,nd.internal,links.x,links.y,links.zw,stGeometry[at+2u],stGeometry[at+3u],stGeometry[at+4u]);
}
/** The grid the node's children are quantised on, its corner to 255 quanta, grown by the slack: a
 *  box that holds every child's. */
fn stNodeBox(nd:StNode)->Box{
 return Box(nd.corner-nd.slack,nd.corner+nd.scale*255.0+nd.slack);
}
/** Child slot of the node nd of an instance: its box, the quantised corners on the node's grid, grown by
 *  the slack; the rank in the file of the node it is — the record's first, the node's link and the internal children
 *  before its slot —, or of the first triangle it holds and how many it holds; none for an empty slot. */
fn stChild(nd:StNode,slot:u32,inst:StInstance)->WideChild{
 let shift=(slot&3u)*8u;
 let upper=slot>=4u;
 let code=(select(nd.metas.x,nd.metas.y,upper)>>shift)&255u;
 let low=vec3f(f32((select(nd.grid0.x,nd.grid0.y,upper)>>shift)&255u),f32((select(nd.grid0.z,nd.grid0.w,upper)>>shift)&255u),f32((select(nd.grid1.x,nd.grid1.y,upper)>>shift)&255u));
 let high=vec3f(f32((select(nd.grid1.z,nd.grid1.w,upper)>>shift)&255u),f32((select(nd.grid2.x,nd.grid2.y,upper)>>shift)&255u),f32((select(nd.grid2.z,nd.grid2.w,upper)>>shift)&255u));
 let bit=1u<<slot;
 let inner=(nd.internal&bit)!=0u;
 let node=inst.firstNode+nd.childBase+countOneBits(nd.internal&(bit-1u));
 let triangle=inst.firstTriangle+nd.triangleBase+(code&ST_LEAF_OFFSET_MASK);
 return WideChild(
  Box(nd.corner+nd.scale*low-nd.slack,nd.corner+nd.scale*high+nd.slack),
  select(triangle,node,inner),
  select(code>>ST_LEAF_COUNT_SHIFT,0u,inner),
  inner||code!=0u);
}
/** The three floats from word at of the table. */
fn stVec3(at:u32)->vec3f{return bitcast<vec3f>(vec3u(stTable[at],stTable[at+1u],stTable[at+2u]));}`

/** `stMaskWord`: where in the table begin the material words the any-hit test reads for a triangle of the record `record`, whose flags are `flags`, met through the placement `placement`: the placement's, or, for an HLOD
 *  actor's record, the actor's own — at the rank of the material its record names (`RAY_TRACING_RECORD_AT.primitive`), from `stParams.actorWord` —, since the placement an actor is walked through is the world's, which wears no
 *  surface of an actor's. `NO_INDEX` for an actor's record that names none (a file from before it did): its triangles are kept. */
export const MASK_WORD = wgslBlock(
  'MASK_WORD',
  [NO_INDEX],
  `fn stMaskWord(placement:u32,record:u32,flags:u32)->u32{
 if((flags&ST_IS_ACTOR)==0u){return stParams.materialWord+placement*ST_MATERIAL_WORDS;}
 let rank=stTable[record*ST_RECORD_WORDS+ST_RECORD_PRIMITIVE];
 return select(stParams.actorWord+rank*ST_MATERIAL_WORDS,NO_INDEX,rank==NO_INDEX);
}`,
)

/** The default any-hit test, which keeps every triangle: a program that lists the mask (`sceneMaskWgsl.ts`) replaces it. */
const ST_MASK_KEEPS_DEFAULT = wgslFn(
  'stMaskKeeps',
  [],
  'fn stMaskKeeps(placement:u32,record:u32,triangle:u32,weights:vec2f)->bool{return true;}',
  { weak: true },
)

/** The default of whether a record's surface is masked, which no program without the any-hit test needs: never. */
const ST_MASKED_DEFAULT = wgslFn(
  'stMasked',
  [],
  'fn stMasked(placement:u32,record:u32,flags:u32)->bool{return false;}',
  { weak: true },
)

/** The default of the accumulating shadow rays' pass over a translucent surface, which no program without them needs: never (the program that traces them lists its own, `litWgsl.ts`). */
const ST_ACCUMULATES_DEFAULT = wgslFn(
  'stAccumulates',
  [],
  'fn stAccumulates(placement:u32,record:u32)->bool{return false;}',
  { weak: true },
)

/** One triangle of the file against the ray, in the instance's space. */
const stTriangleWgsl = (
  reach: boolean,
) => `/** The nearer of best and the triangle ti of the file against the ray in the instance's space, made ready for the walk
 *  (triangleRay): kept when nearer
 *  than the best hit, past the ray's tMin and not a front face the ray culls; its normal is the winding's, in the
 *  placement's space; the weights of its second and third corners the test met it at are what the any-hit test
 *  reads, divided for it alone, and, for a ray that asks them (ST_BARYCENTRIC), what the hit keeps, as sides divided at the trace's end. */
fn stTriangle(inst:StInstance,ray:TriangleRay,ti:u32,best:StHit)->StHit{
 // Three vec4u: the nine floats of the corners, then the cluster, the rank and a zero word.
 let at=ti*ST_TRIANGLE_VECS;
 let v0=stGeometry[stParams.triangleBase+at];
 let v1=stGeometry[stParams.triangleBase+at+1u];
 let v2=stGeometry[stParams.triangleBase+at+2u];
 return stTriangleAt(inst,ray,ti,bitcast<vec3f>(v0.xyz),bitcast<vec3f>(vec3u(v0.w,v1.x,v1.y)),bitcast<vec3f>(vec3u(v1.z,v1.w,v2.x)),best);
}
/** stTriangle for the triangle ti whose corners are a, b and c: where the file has them, or where a pose puts them (stPosedTriangle). */
fn stTriangleAt(inst:StInstance,ray:TriangleRay,ti:u32,a:vec3f,b:vec3f,c:vec3f,best:StHit)->StHit{
 let met=rayTriangleHit(ray,a,b,c,best.distance);
 let t=met.x;
 ${reach ? 'if(t>=best.distance){return best;}\n if(!stStep()){stReached=max(t,stRay.tMin);return best;}' : 'if(t>=best.distance||!stStep()){return best;}'}
 let normal=faceNormal(a,b,c);
 // Counter-clockwise from the ray's origin: the winding against the ray, turned over by a mirroring world.
 let front=(dot(normal,ray.direction)<0.0)!=inst.mirrored;
 if((stRay.flags&ST_CULL_FRONT)!=0u&&front&&!inst.twoSided){return best;}
 if((stRay.flags&ST_CULL_BACK)!=0u&&!front&&!inst.twoSided){return best;}
 if(t<stRay.tMin){return best;}
 // A two-sided primitive's hit under its distance, a one-sided primitive's back face under its own: passed by.
 if((stRay.flags&ST_SKIP_NEAR)!=0u&&select(!front&&t<stParams.skipBackFaceDistance,t<stParams.skipTwoSidedDistance,inst.twoSided)){return best;}
 // The any-hit test of a masked surface: a triangle the material cuts away at the hit is passed by, unless the ray forces every surface opaque.
 if(inst.masked&&(stRay.flags&ST_FORCE_OPAQUE)==0u&&!stMaskKeeps(inst.placement,inst.record,ti,rayHitWeights(met))){return best;}
 // A shadow ray that accumulates (with ST_ANY_HIT) passes a translucent surface by (stAccumulates), after the any-hit test of the masks.
 if(stAccumulates(inst.placement,inst.record)){return best;}
 if((stRay.flags&ST_ANY_HIT)!=0u){stDone=true;}
 return StHit(t,inst.placement,inst.record,ti,inst.object,normal,select(vec2f(0.0),met.yz,(stRay.flags&ST_BARYCENTRIC)!=0u),met.w,front,inst.twoSided,true);
}`

/** What a walk reads its nodes by, and what it is told beside the instance: the file's, whose text no pose is named in, so that a scene that deforms
 *  nothing pays none — a compare a node cost a scene of rigid bodies 0.3 ms an image. */
const FILE_NODES = {
  params: '',
  load: 'var nd=stNodeHead(node);',
  open: 'nd=stNodeOpen(nd,node);',
}
/** The posed mesh's, `deform` (`sceneTraceDeformWgsl.ts`). */
const POSED_NODES = {
  params: ',deform:StDeform',
  load: 'var nd=stPosedHead(node-inst.firstNode,deform);',
  open: 'nd=stPosedOpen(nd,node,node-inst.firstNode,deform);',
}

/** The wide traversal of one instance's nodes, `test` the line run on each leaf entry: the nearest hit under `limit`, ended at once by an any-hit ray. */
function stInstanceWalk(name: string, test: string, visit: string, nodes = FILE_NODES) {
  return wideTraversal({
    name,
    from: 'stRay.tMin',
    params: `,inst:StInstance${nodes.params}`,
    returns: 'StHit',
    start:
      'var best=StHit(limit,NO_INDEX,NO_INDEX,NO_INDEX,NO_INDEX,vec3f(0.0),vec2f(0.0),1.0,false,false,false);',
    empty: '',
    root: 'inst.firstNode',
    steps: 'inst.nodes',
    box: 'stNodeBox(nd)',
    child: 'stChild(nd,slot,inst)',
    children: 'ST_WIDTH',
    leaf: 'ST_LEAF_TRIANGLES',
    stack: BLAS_STACK,
    load: nodes.load,
    open: nodes.open,
    visit,
    stop: 'if(stDone){break;}',
    test,
    overflow: 'stComplete=false;',
    answer: 'best',
  })
}

/** The walk of one primitive's structure, the engine's wide traversal. */
const stBlasWgsl = (visit: string) =>
  stInstanceWalk('stBlas', 'best=stTriangle(inst,rayFrame,index,best);', visit)

/** The walk of a posed mesh, over its own nodes and triangles. */
const stPosedBlasWgsl = (visit: string) =>
  stInstanceWalk(
    'stPosedBlas',
    'best=stPosedTriangle(inst,deform,rayFrame,index,best);',
    visit,
    POSED_NODES,
  )

/** The actor of an entry of the world's directory, entered as a placement is: the entry (a box where a triangle's corners are,
 *  then the actor's rank among the actors' records, a zero word and its HLOD cell) read, the cell's word asked whether the cut
 *  draws the actor, and, if it does, the actor's record entered and its structure walked. */
const ST_ACTOR = `/** The nearer of best and what the ray meets of the actor of the entry ti of the directory dir: none if the cut
 *  does not draw its cell, else its structure walked in the space of the directory's placement, whose box the walk met. */
fn stActor(dir:StInstance,origin:vec3f,direction:vec3f,ti:u32,best:StHit)->StHit{
 let tail=stGeometry[stParams.triangleBase+ti*ST_TRIANGLE_VECS+ST_TAIL_VEC];
 let cell=stTable[dir.cells+tail[ST_TAIL_CELL]];
 if((cell&ST_CELL_DRAWN)==0u){return best;}
 // The actors' records are the ones just before the directory's, in the actors' order: the entries lie in leaf order and name their actor by rank.
 let record=dir.record-stTable[dir.record*ST_RECORD_WORDS+ST_RECORD_TRIANGLES]+tail[ST_TAIL_ACTOR];
 let at=record*ST_RECORD_WORDS;
 let nodes=stTable[at+ST_RECORD_NODES];
 let flags=stTable[at+ST_RECORD_FLAGS];
 if(nodes==0u||stLeavesOut(dir.placement,record,flags)){return best;}
 // The actor's instance keeps the directory's placement, whose transform it is walked in; the any-hit test (stMaskKeeps) reads the actor's own material words, by the record's flag and the material rank it names.
 let inst=StInstance(dir.placement,record,stTable[at+ST_RECORD_FIRST_NODE],nodes,stTable[at+ST_RECORD_FIRST_TRIANGLE],dir.mirrored,(flags&ST_TWO_SIDED)!=0u,(cell&ST_OBJECT_MASK)-1u,NO_INDEX,stMasked(dir.placement,record,flags));
 let hit=stBlas(origin,direction,best.distance,inst);
 if(hit.hit&&hit.distance<best.distance){return hit;}
 return best;
}`

/** The walk of the world's directory, the same traversal over a tree of actors' boxes. */
const stDirectoryWgsl = (visit: string) =>
  stInstanceWalk('stDirectory', 'best=stActor(inst,origin,direction,index,best);', visit)

/** Where a ray meets a placement, read before anything of it is, and the placement entered and taken into its primitive's space. */
const ST_ENTER = `/** Where the ray from origin, inverse the inverse of its direction, enters the world box of placement w, past limit where it meets
 *  none, the image's culling left it out (sceneCullWgsl.ts), or it moved since the last drawn frame and the ray passes the movers by
 *  (ST_SKIP_MOVING): one word and two corners of the table, where the world's matrix alone would be sixteen doubles and an inverse. A
 *  placement the culling wrote no box of, unbounded or not culled yet, is met from the ray's start. */
fn stPlacementEntry(w:u32,origin:vec3f,inverse:vec3f,limit:f32)->f32{
 if(w>=stParams.placements){return 2.0*limit+1.0;}
 let at=stParams.cullWord+w*ST_CULL_WORDS;
 let word=stTable[at];
 let leftOut=word&ST_CULL_LEFT_OUT;
 if(leftOut==ST_UNDRAWN||(leftOut!=0u&&(stRay.flags&ST_MEET_CULLED)==0u)||((word&ST_CULL_MOVED)!=0u&&(stRay.flags&ST_SKIP_MOVING)!=0u)){return 2.0*limit+1.0;}
 let low=stVec3(at+ST_CULL_LOW);
 let high=stVec3(at+ST_CULL_HIGH);
 if(all(low==high)){return stRay.tMin;}
 return rayBoxFrom(low,high,origin,inverse,stRay.tMin,limit);
}
/** Whether the ray may meet the HLOD actors of the instance placement w carries: it is there, kept from no ray, and not passed by as a mover (ST_SKIP_MOVING). Its box and its distance are its own cell's, never the directory's. */
fn stCarries(w:u32)->bool{
 if(w>=stParams.placements){return false;}
 let at=stParams.cullWord+w*ST_CULL_WORDS;
 let word=stTable[at];
 if((word&ST_CULL_LEFT_OUT)==ST_UNDRAWN&&all(stVec3(at+ST_CULL_LOW)==stVec3(at+ST_CULL_HIGH))){return false;}
 return (word&ST_CULL_MOVED)==0u||(stRay.flags&ST_SKIP_MOVING)==0u;
}
/** The nearer of best and what the ray meets of placement w, its box met (stPlacementEntry). */
fn stEnter(w:u32,best:StHit)->StHit{
 return stEnterRecord(w,stTable[stParams.placementWord+w],NO_INDEX,best);
}
/** The nearer of best and what the ray meets of record at placement w's pose: entered and taken into its primitive's space, or, where cells names the words of an instance's HLOD cells, as the world's directory, which enters the actors the cut draws (stActor). */
fn stEnterRecord(w:u32,record:u32,cells:u32,best:StHit)->StHit{
 if(stDone||record==NO_INDEX){return best;}
 // @cut members -> best keep: if(bitcast<f32>(w)<-1e30){stDone=true;}
 let world=cells!=NO_INDEX;
 let at=record*ST_RECORD_WORDS;
 let nodes=stTable[at+ST_RECORD_NODES];
 if(nodes==0u){return best;}
 let flags=stTable[at+ST_RECORD_FLAGS];
 if(stLeavesOut(w,record,flags)){return best;}
 // A ray that meets only the translucent surfaces passes the placements whose material is not.
 if((stRay.flags&ST_ONLY_TRANSLUCENT)!=0u&&(stTable[stParams.materialWord+w*ST_MATERIAL_WORDS+ST_MATERIAL_FLAGS_AT]&ST_MATERIAL_TRANSLUCENT)==0u){return best;}
 let entry=placementEnter(w,stParams.eyeXY,stParams.eyeZ,stRay.origin,stRay.direction);
 if(!entry.found||((stRay.flags&ST_SHADOW)!=0u&&(entry.mark&ST_CASTS_NO_SHADOW)!=0u)||((stRay.flags&ST_MEET_WORLD_SPACE)==0u&&(entry.mark&ST_WORLD_SPACE_ROOT)!=0u)){return best;}
 // A deformed placement's triangles where its pose puts them, in the box of its posed mesh.
 let deform=stDeformOf(w,select(record,NO_INDEX,world));
 var bound=Box(stVec3(at+ST_RECORD_BOX_MIN),stVec3(at+ST_RECORD_BOX_MAX));
 if(deform.nodes!=NO_INDEX){bound=stPosedBox(deform,0u);}
 if(rayBoxFrom(bound.low,bound.high,entry.origin,rayInverseDirection(entry.direction),stRay.tMin,best.distance)>best.distance){return best;}
 let inst=StInstance(w,record,stTable[at+ST_RECORD_FIRST_NODE],nodes,stTable[at+ST_RECORD_FIRST_TRIANGLE],entry.mirrored,(flags&ST_TWO_SIDED)!=0u,w,cells,!world&&stMasked(w,record,flags));
 // @cut triangles -> best keep: if(bitcast<f32>(inst.firstNode^inst.firstTriangle^inst.cells)+entry.origin.x+entry.direction.y<-1e30){stDone=true;}
 var hit:StHit;
 if(world){hit=stDirectory(entry.origin,entry.direction,best.distance,inst);}
 else if(deform.nodes!=NO_INDEX){hit=stPosedBlas(entry.origin,entry.direction,best.distance,inst,deform);}
 else{hit=stBlas(entry.origin,entry.direction,best.distance,inst);}
 if(hit.hit&&hit.distance<best.distance){
  return hit;
 }
 return best;
}`

/** The trace itself: the placement tree's walk, then the normal of the nearest hit turned into the world. */
/** A box of a tree tested, the walks' `visit` in a program of short walks: the boxes a ray has left (`ST_MOST_NODES` if it asks a short walk, past any tree's otherwise), spent, end its trace, incomplete. */
const ST_SHORT_WALK_WGSL = `var<private> stBoxesLeft:u32;
fn stNode(){
 stBoxesLeft--;
 if(stBoxesLeft==0u){stComplete=false;stDone=true;}
}`

/** The boxes of the blocks of the placement tree's members, read by the walk of the `blocks` variant (`sceneTraceWgsl`). */
const ST_BLOCK_ENTRY_WGSL = `/** Where the ray enters the box of the block of members b of the placement tree, past limit where it meets none or the block holds nothing. The boxes are those of an
 *  image that joined them (the word before them, sceneCullWgsl.ts): in another one, or past those written, the ray meets the block from its start, its members are tested. */
fn stBlockEntry(b:u32,origin:vec3f,inverse:vec3f,limit:f32)->f32{
 if(b>=stParams.blocks||stTable[stParams.blockWord-1u]==0u){return stRay.tMin;}
 let at=stParams.blockWord+b*ST_BLOCK_WORDS;
 let low=stVec3(at);
 let high=stVec3(at+3u);
 if(all(low==high)){return stRay.tMin;}
 if(any(low>high)){return 2.0*limit+1.0;}
 return rayBoxFrom(low,high,origin,inverse,stRay.tMin,limit);
}`

const stTraceWgsl = (
  reach: boolean,
  shortWalk: boolean,
  blocks: boolean,
  visit: string,
) => `/** The trace of ray: see the library's comment. */
fn stTrace(ray:StRay)->StHit{
 stRay=ray;
 stDone=false;
 stComplete=true;
 stSteps=0u;
 stWork=0u;
${shortWalk ? ` stBoxesLeft=select(0xffffffffu,${ST_MOST_NODES}u,(ray.flags&ST_SHORT_WALK)!=0u);\n` : ''}${reach ? ' stReached=ray.tMax;\n' : ''} var best=StHit(ray.tMax,NO_INDEX,NO_INDEX,NO_INDEX,NO_INDEX,vec3f(0.0),vec2f(0.0),1.0,false,false,false);
${placementTreeCast({
  eyeXY: 'stParams.eyeXY',
  eyeZ: 'stParams.eyeZ',
  offset: 'ray.origin',
  direction: 'ray.direction',
  placements: 'stParams.placements',
  root: 'stParams.treeRoot',
  table: 'tree',
  enter: 'best=stEnter(w,best);',
  entry: 'stPlacementEntry(w,origin,inverse,best.distance)',
  block: blocks
    ? (slot) => `stBlockEntry(${slot}/${TREE_BLOCK}u,origin,inverse,best.distance)`
    : undefined,
  from: 'stRay.tMin',
  stop: 'if(stDone){done=true;break;}',
  visit,
  steps: `${TREE_STEPS}u`,
  cut: 'stComplete=false;',
})}
 // @cut directory -> best keep: if(best.distance<-1e30){stDone=true;}
 // The HLOD actors' placements have no record: a ray enters the world's directory once an instance, what it met already bounding it.
 for(var i=0u;i<stParams.worlds&&!stDone;i++){
  let w=stTable[stParams.worldWord+i];
  if(stCarries(w)){best=stEnterRecord(w,stParams.worldRecord,stParams.cellsWord+i*stParams.cells,best);}
 }
 if(best.hit&&(ray.flags&ST_ANY_HIT)==0u){
  // The triangle's normal in the world, the inverse transpose of the placement's linear part turning it,
  // facing the ray whichever side was met: the side the winding faced is frontFace.
  let turned=unitOrZero(inverseTranspose3(worldsLinear(best.placement),best.normal));
  best.normal=select(-turned,turned,dot(turned,ray.direction)<0.0);
 }
 // The weights of the hit kept, divided once: the walk kept its sides (stTriangle).
 if(best.hit&&(ray.flags&ST_BARYCENTRIC)!=0u){best.bary/=best.sides;}
 return best;
}`

/**
 * THE SCENE TRACE: one ray against the compiled primitives' acceleration structures
 * (`rayTracing.bin`, `rayTracingFile.ts`), placed as the cut places them — the nearest triangle it
 * meets, or, for a shadow ray (`ST_ANY_HIT`), the first. `stTrace(ray)` answers an `StHit`.
 *
 * A ray is in the eye's frame: its origin is relative to the eye `params.eye` (three doubles), its
 * direction a unit vector, `tMin` and `tMax` lengths along it in metres. A hit is the placement it
 * met (its rank in the cut's tables), its record, its triangle (the rank in the file's triangles,
 * which names its cluster beside its corners), the distance, the geometric normal in the world
 * facing the ray's side, whether the triangle's winding faced the ray (`frontFace`, as the world
 * turns it: a mirrored world flips it), and whether its primitive is two-sided. Whether the trace
 * is complete is `stComplete`, read once `stTrace` has returned: false when a bound ended it before
 * the tree was walked whole, so that a nearer triangle may have been left untested — a step count
 * spent, a stack full.
 *
 * A ray's `flags` choose what it meets: `ST_ANY_HIT` ends the trace at the first hit (a shadow ray's);
 * `ST_CULL_FRONT` ignores a triangle whose winding faces the ray, `ST_CULL_BACK` one whose winding faces
 * away, unless its primitive is two-sided (`frontFace` as the world turns it); `ST_FORCE_OPAQUE` skips the any-hit test of the masked surfaces (`stMaskKeeps`, which keeps every triangle unless the program lists the mask of `sceneMaskWgsl.ts`); `ST_ACCUMULATE` (with `ST_ANY_HIT`, and `ST_MEET_TRANSLUCENT` where a mesh all of whose primitives are translucent must be met) passes the translucent surfaces by where the program lists its own `stAccumulates` (the hit shading's, which multiplies its `stVisibility` by what each lets through, and stops at the first opaque one or where nothing is left: `hit`); `ST_SHADOW` ignores the
 * placements whose mark says they cast no shadow; `ST_SKIP_TRANSLUCENT` the primitives flagged
 * translucent, where the image tests the mesh sections' visibility (`params.skipsTranslucentSections`; else they are met as opaque ones,
 * but for those of a mesh all of whose primitives are translucent, `ST_ALL_TRANSLUCENT`, which only a ray that sets `ST_MEET_TRANSLUCENT` meets, as a path tracer's); `ST_SKIP_NEAR` passes by, past the ray's `tMin`, a hit on a two-sided primitive nearer than
 * `params.skipTwoSidedDistance` and a back face of a one-sided one nearer than `params.skipBackFaceDistance`
 * (the ray goes on to the next hit, as a retrace from past it would find); a ray that does not set `ST_MEET_WORLD_SPACE` passes by the placements whose mark says they stand, in the world, for
 * a first-person object (`WORLD_SPACE_ROOT`): only the rays that ask meet them, and a ray cast from a first-person pixel does not, for it would meet the other copy of its own mesh; `ST_SKIP_MOVING` passes by the
 * placements whose pose moved since the last drawn frame (`SCENE_CULL_MOVED` in the culling's word, read with it: no read more). An any-hit ray answers `hit`
 * alone: its normal is not turned into the world. `ST_BARYCENTRIC` adds to a hit the weights of its triangle's second and third corners (`StHit.bary`), the point's coordinates in the triangle.
 *
 * Level 1 is the cast of the ray through the placement tree (`placementTreeCast`, as the ray query
 * casts its own), front to back; a packing too small for a tree tries its placements in turn. The world's HLOD actors follow,
 * instance by instance (`stParams.worldWord`).
 * The members of a group are told apart by what the image's culling pass wrote of them once for the image
 * (`sceneCullWgsl.ts`: its word and its world box in the table, `stPlacementEntry`), in turn; a member the ray meets is
 * entered as the ray query enters its own (`placementEnter`). One the ray's line misses, one left out, or one without a record,
 * costs nothing more.
 *
 * An instance of the world's HLOD is entered at the pose of the placement of one of its actors, which carries it (`stCarries`), as the
 * file's directory of the actors, a tree over their boxes, whose nodes tell them apart at less cost than their placements: each
 * actor is a mesh of its own, as an instance of a scene is, with a structure of its own (its record), and is entered only
 * where the cut draws it this frame. The directory's entries name the actor and its HLOD cell, whose word in the
 * instance (`sceneTraceResources.ts`) says whether the cut draws the actor as its cell's (`CELL_DRAW.hlod`) — never when it
 * draws the cell as its placements, which are roots of their own — and the object a hit on it is told by. A hit names the
 * placement that carries the instance, the actor's record and the triangle in the file, whose cluster is the actor's cluster.
 *
 * Level 2 walks the primitive's (or the actor's) structure, in the placement's space (a parameter along the ray
 * there is the world distance), by the engine's one wide traversal (`wideTraversal`), nearest child
 * first: a node is its 80 bytes loaded once, the box of a child decoded from the node's corner and
 * exponents and met by the slab test, the node's own box the grid its children are quantised on.
 * Every triangle the ray meets nearer than the best hit is a step of `params.maxIterations`, before
 * the ray's `tMin` and its culling and skipping flags judge it: the bound spent, the trace stops with the hit it holds and is
 * incomplete. Every node visited and every triangle tested of a posed mesh counts too, whether the ray meets it or not: past `ST_MOST_WORK`,
 * or `params.maxIterations` where it is higher, the trace stops the same way. The walks of a ray are bounded by their structures: the tree's boxes
 * (`TREE_STEPS`) and the record's nodes, each visited once; a ray that asks a short walk (`ST_SHORT_WALK`) stops
 * the same way after `ST_MOST_NODES` boxes, whichever tree they are of. The stack of a structure's walk holds as many nodes as
 * the compiler lets any walk need (`RAY_TRACING_STACK`, `stack_need`: at a node the walk keeps the hit internal
 * children but the nearest, so the need is the sum along a path of the internal children less one, and no tree is
 * written whose need is more): a full stack is a file of another compiler, and leaves the child out and marks the trace
 * incomplete, never silently.
 *
 * `reach` adds `stReached`, read by a program that wants the distance a bound-stopped trace had got to (`ST_REACHED`); the text of the programs that do not ask is unchanged. `blocks` makes the walk test one box
 * for eight members of the placement tree, in the images that join them (`SceneTrace.joinBlocks`), member by member in the others. `shortWalk` counts the nodes for the rays of a program that ask a short walk (`ST_SHORT_WALK`), which have an answer to leave where the walk stops.
 */
export const sceneTraceWgsl = (
  group: number,
  first: number,
  reach = false,
  shortWalk = false,
  blocks = false,
) => {
  const visit = shortWalk ? 'stNode();' : ''
  return wgslBlock(
    `SCENE_TRACE_WGSL(${group},${first}${reach ? ',reach' : ''}${shortWalk ? ',short' : ''}${blocks ? ',blocks' : ''})`,
    [
      sceneTraceBindings(group, first),
      DAG_READ_TABLES_WGSL,
      worldAtEyeWgsl('worlds'),
      PLACEMENT_ENTER_WGSL,
      PLACEMENT_TREE_WALK_WGSL,
      WIDE_TRAVERSAL_WGSL,
      inverseTranspose3,
      unitOrZero,
      faceNormal,
      rayBoxFrom,
      rayInverseDirection,
      rayTriangleHit,
      rayHitWeights,
      pow2FromExponent,
      transformPoint,
      NO_INDEX,
      MASK_WORD,
      ST_MASK_KEEPS_DEFAULT,
      ST_MASKED_DEFAULT,
      ST_ACCUMULATES_DEFAULT,
    ],
    [
      ST_TYPES,
      ST_NODE_READS,
      ST_DEFORM_WGSL,
      ...(shortWalk ? [ST_SHORT_WALK_WGSL] : []),
      ...(reach ? [ST_REACHED] : []),
      stTriangleWgsl(reach),
      stBlasWgsl(visit),
      stPosedBlasWgsl(visit),
      ST_ACTOR,
      stDirectoryWgsl(visit),
      ST_ENTER,
      ...(blocks ? [ST_BLOCK_ENTRY_WGSL] : []),
      stTraceWgsl(reach, shortWalk, blocks, visit),
    ].join('\n'),
  )
}

/** `stOccluded(ray)`, listed by the programs that ask only whether a ray is stopped (the shadow rays' helper): by a hit (the first, for a shadow ray), or by a trace that did not finish, whose walk may have left a nearer triangle untested. */
export const sceneOccludedWgsl = (group: number, first: number) =>
  wgslFn(
    'stOccluded',
    [sceneTraceWgsl(group, first)],
    `fn stOccluded(ray:StRay)->bool{
 let hit=stTrace(ray);
 return hit.hit||!stComplete;
}`,
  )
