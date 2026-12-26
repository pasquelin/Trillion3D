import { wgslConsts } from '../../../../math/src/wgsl/consts.ts'
import { markReachWgsl, UNBOUNDED_EXTENT_WGSL } from '../../geometry/dag/placement/rootReach.ts'
import { SPRITE_UNCULLED } from '../../visibility/shader/spriteWgsl.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'
import { placementRay } from '../../geometry/dag/placement/placementRayWgsl.ts'
import { matrixWindingCw, worldMatrix3 } from '../../../../math/src/wgsl/matrix.ts'
import { NO_INDEX } from '../../../../math/src/wgsl/constants.ts'
import { WIDE_TRAVERSAL_WGSL, wideTraversal } from './wideTraversalWgsl.ts'
import { DAG_READ_TABLES_WGSL } from '../../geometry/dag/shader/bindings.ts'
import {
  NODE_CHILD_COUNT,
  NODE_FIRST_CHILD,
  NODE_FIRST_PAGE,
  NODE_PAGE_COUNT,
} from '../../geometry/dag/nodeLayout.ts'
import { worldAtEyeWgsl } from '../../geometry/dag/shader/worldPoseWgsl.ts'
import {
  MARK_WORD,
  PAGE_BASE_WORD,
  INFO_SHIFT_WORD,
  ROOT_WORD,
} from '../../geometry/dag/frameTable.ts'
import { RAY_PAGE_WGSL } from './rayPageWgsl.ts'
import {
  PLACEMENT_INFO_STRUCT_WGSL,
  PLACEMENT_LAYER_WGSL,
} from '../../geometry/dag/info/placementInfoLayout.ts'
import { DEPTH_LAYER_BIAS_UNITS, MAX_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
import { FILTER_INCLUDE } from './rayRecord.ts'
import { rayQueryBindingsWgsl } from './deformIndexWgsl.ts'
import { WORLD_ROOT_MARK } from '../../geometry/dag/worlds/worldLinks.ts'

/** Visits a placement's hierarchy may make, and the nodes its stack holds: a balanced hierarchy of
 *  any width stacks a few of each level it descends. */
const DAG_STEPS = 4096,
  DAG_STACK = 64

/**
 * The bindings of the ray query. Group 0 binds the cut's record tables where the culling reads
 * them, at its bindings and under its names (`../../geometry/dag/shader/bindings.ts`,
 * `DAG_READ_TABLES_WGSL`): its nodes, every placement's frame words and world, and the placement
 * tree, its nodes and its member order. Group 1 binds the query's uniform and buffer
 * (`rayQueryBindingsWgsl`), the geometry pool's words, the float pool and the placements' records:
 * four storage buffers and four sampled textures, whatever the world's size — one dispatch a batch.
 *
 * A hit's distance is taken down by `rqLift` as the rasters lift its depth: its cluster's own
 * coplanar layer — a line's over the faces it lies on, the compiler's stacked surfaces — in the
 * depth units its record carries (`RECORD_DEPTH_SHIFT`), its placement's layer (`placementLayer` of
 * its switches, `../../placement/coplanar/`) added, the sum capped at the deepest layer as the
 * decode caps it (`page.depthBias`); a unit is 2⁻²³ of the distance as it is a last bit of the
 * depth. Two surfaces of one plane are met at one distance to rounding, and the one the image shows
 * is the one a ray names. The walks compare hits and pass boxes by one measure: a hit's lifted
 * distance over the lowest lift any hit of the batch takes (`rqLowest`), never under its distance —
 * a box entered past the best hit's measure holds no hit that beats it, however lifted, and where
 * nothing is lifted the measure is the distance itself. The hit keeps that factor, and the answer
 * gives its own distance (`rqAnswer`).
 */
const RAY_TABLES_WGSL = wgslBlock(
  'RAY_TABLES_WGSL',
  [
    DAG_READ_TABLES_WGSL,
    rayQueryBindingsWgsl(1, false),
    PLACEMENT_INFO_STRUCT_WGSL,
    PLACEMENT_LAYER_WGSL,
  ],
  `@group(1) @binding(2) var<storage,read> indices:array<u32>;
@group(1) @binding(3) var<storage,read> positions:array<f32>;
@group(1) @binding(4) var<storage,read> rqPlacements:array<PlacementInfo>;
/** The lowest a coplanar lift takes a hit's distance down to in this batch: that of the most depth
 *  units any of its hits is lifted by (\`params.liftUnits\`) — 1 where none is. */
fn rqLowest()->f32{return 1.0-f32(params.liftUnits)*${2 ** -23};}
/** What a hit of placement \`w\` on a cluster its own layer lifts by \`units\` multiplies its distance by,
 *  the measure the walks compare and prune by: its lift — the placement's layer added, the sum capped at
 *  the deepest layer, as the decode sums them — over the batch's lowest (\`rqLowest\`), 1 or more. */
fn rqLift(w:u32,units:u32)->f32{
 var layer=0u;
 if(w<arrayLength(&rqPlacements)){layer=placementLayer(rqPlacements[w].switches);}
 return (1.0-f32(min(units+layer*${DEPTH_LAYER_BIAS_UNITS}u,${MAX_DEPTH_LAYER * DEPTH_LAYER_BIAS_UNITS}u))*${2 ** -23})/rqLowest();
}`,
)

/** The boxes and children of a placement's hierarchy's nodes, each box grown by its deformation's
 *  reach as the cut grows it, its corners read by the nodes table's own reader (`nodesLow`,
 *  `nodesHigh`). */
const RAY_NODES_WGSL = wgslBlock(
  'RAY_NODES_WGSL',
  [DAG_READ_TABLES_WGSL, WIDE_TRAVERSAL_WGSL],
  `${wgslConsts({
    RQ_FIRST_CHILD: NODE_FIRST_CHILD,
    RQ_CHILD_COUNT: NODE_CHILD_COUNT,
    RQ_FIRST_PAGE: NODE_FIRST_PAGE,
    RQ_PAGE_COUNT: NODE_PAGE_COUNT,
  })}
/** How far the box \`low\`, \`high\` is grown: by \`reach\`, and by \`cone.w\` more a unit from \`cone.xyz\` to its
 *  farthest corner — what a ray from there meets of it within the cone a pointer's pixels open. A placement's nodes
 *  (\`rqBox\`) and the placement tree's cells (\`../rayQueryWgsl.ts\`) are grown by it. */
fn rqGrowth(low:vec3f,high:vec3f,reach:f32,cone:vec4f)->f32{
 return reach+cone.w*length(max(abs(low-cone.xyz),abs(high-cone.xyz)));
}
/** Node \`n\`'s box grown by \`rqGrowth\`. */
fn rqBox(n:u32,reach:f32,cone:vec4f)->Box{
 let low=nodesLow(n);
 let high=nodesHigh(n);
 let grow=rqGrowth(low,high,reach,cone);
 return Box(low-vec3f(grow),high+vec3f(grow));
}
/** Child \`slot\` of node \`n\`: a node with children of its own is entered, one without them is a
 *  leaf whose pages — counted from the placement's first, \`pageBase\` — are tested, as the cut
 *  deposits them (\`../../gpu/dag/shader/levelWgsl.ts\`); a leaf with no page holds nothing. */
fn rqChild(n:u32,slot:u32,reach:f32,cone:vec4f,pageBase:u32)->WideChild{
 let c=nodesWord(n,RQ_FIRST_CHILD)+slot;
 let leaf=nodesWord(c,RQ_CHILD_COUNT)==0u;
 let pageCount=nodesWord(c,RQ_PAGE_COUNT);
 return WideChild(rqBox(c,reach,cone),select(c,pageBase+nodesWord(c,RQ_FIRST_PAGE),leaf),select(0u,pageCount,leaf),!leaf||pageCount>0u);
}`,
)

/**
 * THE RAY ENTERING A PLACEMENT, for every ray that walks the placement tree (`placementEnter`): the
 * placement `w`'s root and mark words, its world at the eye `eyeXY`, `eyeZ` (three doubles, as a
 * ray holds its origin), and the ray taken into its space by the inverse of that world
 * (`placementRay`) — `offset` the ray's origin from the eye, `direction` its direction. The entry
 * says the ray there, the root, the mark word, whether the world mirrors (`matrixWindingCw`), that
 * world (`world`, what a sprite's quad is turned in), and whether there is
 * anything to enter (`found`): a placement parked or hidden (its root none) or a singular world
 * holds nothing a ray meets, and the first is turned back before its world is read.
 */
export const PLACEMENT_ENTER_WGSL = wgslBlock(
  'PLACEMENT_ENTER_WGSL',
  [
    DAG_READ_TABLES_WGSL,
    worldAtEyeWgsl('worlds'),
    placementRay,
    worldMatrix3,
    matrixWindingCw,
    NO_INDEX,
  ],
  `${wgslConsts({
    PE_ROOT_WORD: ROOT_WORD,
    PE_MARK_WORD: MARK_WORD,
  })}
struct PlacementEntry{origin:vec3f,direction:vec3f,root:u32,mark:u32,mirrored:bool,found:bool,world:mat4x4f,}
fn placementEnter(w:u32,eyeXY:vec4u,eyeZ:vec2u,offset:vec3f,direction:vec3f)->PlacementEntry{
 let root=framesWord(w,PE_ROOT_WORD);
 let mark=framesWord(w,PE_MARK_WORD);
 var entry=PlacementEntry(vec3f(0.0),vec3f(0.0),root,mark,false,false,mat4x4f());
 if(root==NO_INDEX){return entry;}
 let m=worldsWorldAtEye(w,eyeXY,vec4u(eyeZ,0u,0u));
 entry.world=m;
 let placed=placementRay(worldMatrix3(m),offset-m[3].xyz,direction);
 entry.origin=placed.origin;
 entry.direction=placed.direction;
 entry.mirrored=matrixWindingCw(m);
 entry.found=placed.regular;
 return entry;
}`,
)

/**
 * THE RAY AGAINST ONE PLACEMENT: its hierarchy walked by the engine's one wide traversal
 * (`wideTraversal`), nearest child first, in the placement's own space — the ray taken there by the
 * inverse of its world at the ray's origin, as every ray walking the placement tree takes it
 * (`placementRay`, `../../geometry/dag/placement/placementRayWgsl.ts`) — each leaf's pages tested as the rasters
 * draw them (`rqPage`), each box grown by how near a line the ray meets it (`lineReach`, taken to
 * the placement's space by the length its direction takes there, and `lineSlope` more a unit of
 * the way to its farthest corner). A placement the ray's filter
 * passes by, an HLOD actor's, one parked or hidden (its root none) or a singular world holds
 * nothing a ray meets. A stack or a walk past its bound marks the ray cut short (`rqCut`).
 */
export const RAY_PLACEMENT_WGSL = wgslBlock(
  'RAY_PLACEMENT_WGSL',
  [
    markReachWgsl,
    UNBOUNDED_EXTENT_WGSL,
    RAY_TABLES_WGSL,
    worldAtEyeWgsl('worlds'),
    RAY_NODES_WGSL,
    RAY_PAGE_WGSL,
    PLACEMENT_ENTER_WGSL,
  ],
  `${wgslConsts({
    RQ_SHIFT_WORD: INFO_SHIFT_WORD,
    RQ_WORLD_ROOT: WORLD_ROOT_MARK,
    RQ_PAGE_BASE_WORD: PAGE_BASE_WORD,
    RQ_FILTER_INCLUDE: FILTER_INCLUDE,
    RQ_FILTER_COUNT: FILTER_INCLUDE - 1,
    RQ_DAG_STEPS: DAG_STEPS,
  })}
/** Whether the walk of a ray was cut short by a bound. */
var<private> rqCut:bool;
struct RqRay{eyeXY:vec4u,eyeZ:vec2u,filterFirst:u32,filterWord:u32,direction:vec3f,reach:f32,lineReach:f32,lineSlope:f32,facing:mat4x4f,}
${wideTraversal({
  name: 'rqDag',
  params: ',root:u32,pageBase:u32,shift:u32,reach:f32,lineReach:f32,lineSlope:f32,w:u32',
  returns: 'RqHit',
  start: 'var best=RqHit(limit,1.0,0u,0u,0u,vec3f(0.0),false);',
  empty: '',
  root: 'root',
  steps: 'RQ_DAG_STEPS',
  box: 'rqBox(node,reach+lineReach,vec4f(origin,lineSlope))',
  child: 'rqChild(node,slot,reach+lineReach,vec4f(origin,lineSlope),pageBase)',
  children: 'nodesWord(node,RQ_CHILD_COUNT)',
  leaf: 'child.count',
  stack: DAG_STACK,
  visit: '',
  stop: '',
  test: 'best=rqPage(rayFrame,lineReach,lineSlope,index,index+shift,w,best);',
  overflow: 'rqCut=true;',
  answer: 'best',
})}
/** Whether the ray's filter lets placement \`w\` be met: listed in its sorted ranks, or not, as its
 *  include bit asks. */
fn rqAdmits(w:u32,first:u32,word:u32)->bool{
 let count=word&RQ_FILTER_COUNT;
 var low=0u;
 var high=count;
 for(var step=0u;step<32u&&low<high;step++){
  let middle=(low+high)/2u;
  if(query[params.filterWord+first+middle]<w){low=middle+1u;}else{high=middle;}
 }
 let listed=low<count&&query[params.filterWord+first+low]==w;
 return listed==((word&RQ_FILTER_INCLUDE)!=0u);
}
/** The nearer of \`best\` and what the ray meets of placement \`w\`: none of an HLOD actor's
 *  (\`WORLD_ROOT_MARK\`), whose objects their own placements hold. */
fn rqEnter(w:u32,ray:RqRay,best:RqHit)->RqHit{
 if((framesWord(w,PE_MARK_WORD)&RQ_WORLD_ROOT)!=0u||!rqAdmits(w,ray.filterFirst,ray.filterWord)){return best;}
 // The origin is the eye: at zero, the placement at its translation from it.
 let entry=placementEnter(w,ray.eyeXY,ray.eyeZ,vec3f(0.0),ray.direction);
 if(!entry.found){return best;}
 // A sprite's quad is turned in the world at the ray's origin (\`rqSprite\`).
 rqPlace=entry.world;
 // A world length in the placement's space: the unit world direction's length there.
 let lineReach=ray.lineReach*length(entry.direction);
 let pageBase=framesWord(w,RQ_PAGE_BASE_WORD);
 let shift=framesWord(w,RQ_SHIFT_WORD);
 var hit=RqHit(best.distance,1.0,0u,0u,0u,vec3f(0.0),false);
 // A sprite kept on screen grows with its distance: no box bounds it, its boxes grown past all.
 let reach=select(markReach(entry.mark),UNBOUNDED_EXTENT,(entry.mark&${SPRITE_UNCULLED}u)!=0u);
 if(nodesWord(entry.root,RQ_CHILD_COUNT)!=0u){hit=rqDag(entry.origin,entry.direction,best.distance,entry.root,pageBase,shift,reach,lineReach,ray.lineSlope,w);}
 else{
  let first=pageBase+nodesWord(entry.root,RQ_FIRST_PAGE);
  let rayFrame=triangleRay(entry.origin,entry.direction);
  for(var k=0u;k<nodesWord(entry.root,RQ_PAGE_COUNT);k++){hit=rqPage(rayFrame,lineReach,ray.lineSlope,first+k,first+k+shift,w,hit);}
 }
 if(hit.found&&hit.distance<best.distance){return hit;}
 return best;
}`,
)
