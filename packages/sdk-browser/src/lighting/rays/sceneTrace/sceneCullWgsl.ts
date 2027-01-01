import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import { wgslFn } from '../../../../../math/src/wgsl/decl.ts'
import { SCENE_COPY_AT_WGSL } from './sceneCopyWgsl.ts'
import { NO_INDEX } from '../../../../../math/src/wgsl/constants.ts'
import { transformHalfExtent } from '../../../../../math/src/wgsl/geometry.ts'
import { computeBufferEntry, computeUniformEntry } from '../../../gpu/core/computeBindings.ts'
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../../gpu/dispatch/grid.ts'
import { markReachWgsl, reachUnboundedWgsl } from '../../../geometry/dag/placement/rootReach.ts'
import {
  DRAW_SPHERE_RADIUS_WGSL,
  OUTSIDE_DRAW_DISTANCES_WGSL,
} from '../../../geometry/dag/shader/drawDistanceWgsl.ts'
import {
  DRAW_DISTANCE_MARK,
  DRAW_FAR_WORD,
  DRAW_INSTANCE_MARK,
  DRAW_NEAR_WORD,
  MARK_WORD,
  ROOT_WORD,
} from '../../../geometry/dag/frameTable.ts'
import {
  DAG_BINDING,
  DAG_READ_TABLES_WGSL,
  dagReadLayoutEntries,
} from '../../../geometry/dag/shader/bindings.ts'
import { worldAtEyeWgsl } from '../../../geometry/dag/shader/worldPoseWgsl.ts'
import { worldTableWgsl } from '../../../geometry/dag/worlds/worldTable.ts'
import { sceneHitVelocityEntry } from './sceneHitVelocityWgsl.ts'
import { POSE_AT, POSE_MOVED, POSE_PLACE, POSED_NODE_HIGH } from './sceneTracePoseLayout.ts'
import { MARGIN } from '../../../geometry/dag/placement/placementTree.ts'
import { eyeAsSingle, TREE_BLOCK } from '../../../geometry/dag/tree/treeWalkWgsl.ts'
import { doubleAsSingle } from '../../../../../math/src/wgsl/f32.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { NO_RAY_TRACING_ROOT } from '../../../visibility/shader/castingMark.ts'
import {
  SCENE_CULL_HIGH,
  SCENE_CULL_LEFT_OUT,
  SCENE_CULL_LOW,
  SCENE_CULL_MOVED,
  SCENE_CULL_UNDRAWN,
  SCENE_CULL_WORDS,
  SCENE_BLOCK_WORDS,
  sceneTraceParamsWgsl,
} from './sceneTraceWgsl.ts'

/** The culling modes (`atlasTraceCulling`): none, the objects behind the camera by distance and solid angle, all objects
 *  by distance and solid angle, all objects by distance or solid angle. */
export const SCENE_CULL_MODE = {
  disabled: 0,
  behindCameraByDistanceAndSolidAngle: 1,
  distanceAndSolidAngle: 2,
  distanceOrSolidAngle: 3,
} as const

/** The bits of the parameters' `cullFlags`: the distance to an object taken to its box rather than its sphere
 *  (`atlasTraceCullingBoxDistance`), the least draw distance of a primitive tested
 *  (`atlasTraceCullingNearDrawDistance`), and the draw distances of the instances of an instanced mesh tested, as the
 *  cut tests them while the host's switch is on (`cutDrawDistanceCulling`). */
export const SCENE_CULL_FLAGS = {
  distanceToBox: 1,
  minDrawDistance: 2,
  instanceDrawDistance: 4,
} as const

/** The pass's own group: the scene trace's parameters, and the table whose words at `stParams.cullWord` it writes. */
const SCENE_CULL_GROUP = 1
export const SCENE_CULL_BINDING = { params: 0, culled: 1 } as const

/** The layout entries of the pass's group 0: the cut's tables at the culling's bindings (`dagReadLayoutEntries`) and the poses the previous image
 *  drew beside them (`DAG_BINDING.previous`), which the moved bit is read against. */
export const sceneCullTablesLayoutEntries = (): GPUBindGroupLayoutEntry[] => [
  ...dagReadLayoutEntries(),
  sceneHitVelocityEntry(),
]

/** The layout entries of the pass's own group (`SCENE_CULL_GROUP`); the cut's tables are group 0 (`sceneCullTablesLayoutEntries`). */
export const sceneCullLayoutEntries = (): GPUBindGroupLayoutEntry[] => [
  computeUniformEntry(SCENE_CULL_BINDING.params),
  computeBufferEntry(SCENE_CULL_BINDING.culled, 'storage'),
]

/** The entry point of the pass. */
export const SCENE_CULL_ENTRY = 'cullPlacements'
/** The entry of the kernel that joins the boxes just written by blocks of the placement tree's members (`TREE_BLOCK`). */
export const SCENE_BLOCK_ENTRY = 'joinBlocks'

/** The culling's constants: the table's words it reads, the switches and modes of `stParams`, the words it writes. */
const SC_CONSTS_TEXT = wgslConsts({
  SC_ROOT_WORD: ROOT_WORD,
  SC_MARK_WORD: MARK_WORD,
  SC_NEAR_WORD: DRAW_NEAR_WORD,
  SC_FAR_WORD: DRAW_FAR_WORD,
  SC_DRAW_DISTANCE: DRAW_DISTANCE_MARK,
  SC_DRAW_INSTANCE: DRAW_INSTANCE_MARK,
  SC_NO_RAY_TRACING: NO_RAY_TRACING_ROOT,
  SC_BOX_DISTANCE: SCENE_CULL_FLAGS.distanceToBox,
  SC_MIN_DRAW: SCENE_CULL_FLAGS.minDrawDistance,
  SC_INSTANCE_DRAW: SCENE_CULL_FLAGS.instanceDrawDistance,
  SC_MODE_DISABLED: SCENE_CULL_MODE.disabled,
  SC_MODE_DISTANCE_AND_ANGLE: SCENE_CULL_MODE.distanceAndSolidAngle,
  SC_MODE_DISTANCE_OR_ANGLE: SCENE_CULL_MODE.distanceOrSolidAngle,
  SC_UNDRAWN_WORD: SCENE_CULL_UNDRAWN,
  SC_MOVED: SCENE_CULL_MOVED,
  SC_POSE_MOVED: POSE_MOVED,
  SC_POSE_PLACE: POSE_PLACE,
  SC_POSE_MESH: POSE_AT.mesh,
  SC_POSED_HIGH: POSED_NODE_HIGH,
  SC_WORDS: SCENE_CULL_WORDS,
  SC_BLOCK_WORDS: SCENE_BLOCK_WORDS,
  SC_BLOCK: TREE_BLOCK,
  SC_LEFT_OUT: SCENE_CULL_LEFT_OUT,
  SC_LOW: SCENE_CULL_LOW,
  SC_HIGH: SCENE_CULL_HIGH,
})

/** The table the pass writes and the test of a primitive's bounds (`scCullBounds`). */
const SC_BOUNDS_TEXT = `@group(${SCENE_CULL_GROUP}) @binding(${SCENE_CULL_BINDING.culled}) var<storage,read_write> stCulled:array<u32>;
/** The squared distance from the eye, the origin, to the box of centre \`centre\` and half extents \`extent\`. */
fn scBoxDistanceSq(centre:vec3f,extent:vec3f)->f32{
 let gap=max(abs(centre)-extent,vec3f(0.0));
 return dot(gap,gap);
}
/** Whether a primitive whose centre lies \`lengthSq\` squared from the eye stands nearer than its least draw distance \`near\`, where the switch is on. */
fn scNearerThanDrawn(lengthSq:f32,near:f32)->bool{return (stParams.cullFlags&SC_MIN_DRAW)!=0u&&lengthSq<near*near;}
/** Whether a primitive of bounds \`centre\`, \`extent\` (the box) and \`radius\` (the sphere), its least draw distance
 *  \`minDrawDistance\`, is culled by the mode of \`stParams\`: always so when it is nearer than that distance (where the
 *  switch is on), far (mode 3) or far and small (modes 1 and 2), small (mode 3). A mode 1 considers the objects behind
 *  the camera, or nearer than their least draw distance, alone. */
fn scCullBounds(centre:vec3f,extent:vec3f,radius:f32,minDrawDistance:f32)->bool{
 let mode=stParams.cullMode;
 if(mode==SC_MODE_DISABLED){return false;}
 let lengthSq=dot(centre,centre);
 let tooNear=scNearerThanDrawn(lengthSq,minDrawDistance);
 if(mode<SC_MODE_DISTANCE_AND_ANGLE&&!(dot(stParams.viewDirection,centre)< -radius||tooNear)){return false;}
 let distanceToSphere=max(sqrt(lengthSq)-radius,0.0);
 let distanceSq=select(distanceToSphere*distanceToSphere,scBoxDistanceSq(centre,extent),(stParams.cullFlags&SC_BOX_DISTANCE)!=0u);
 let farEnough=distanceSq>stParams.cullRadius*stParams.cullRadius;
 let small=radius*radius/lengthSq<stParams.culledTanAngleSq;
 let orMode=mode==SC_MODE_DISTANCE_OR_ANGLE;
 if(tooNear){return true;}
 if(orMode&&farEnough){return true;}
 if(orMode&&small){return true;}
 return farEnough&&small;
}`

/** The test of an instance (`scCullInstance`): the point its draw distances are measured from, `drawn` where the session
 *  draws copies (`copies`). */
const scCullInstanceText = (
  copies: boolean,
) => `/** Whether an instance of world \`world\`, its box of centre \`centre\` and half extents \`extent\` in the world, \`half\`
 *  in its own space, is culled: by the modes 2 (far and small) and 3 (far or small) alone, the sphere of the box's half
 *  diagonal at the world's scale along each axis; seen so, outside the draw distances \`drawDistances\` (nearest, farthest,
 *  0 for none) from its centre. */
fn scCullInstance(world:mat4x4f,centre:vec3f,half:vec3f,extent:vec3f,drawDistances:vec2f${copies ? ',drawn:f32' : ''})->bool{
 let mode=stParams.cullMode;
 if(mode<SC_MODE_DISTANCE_AND_ANGLE){return false;}
 let radius=length(half*vec3f(length(world[0].xyz),length(world[1].xyz),length(world[2].xyz)));
 let lengthSq=dot(centre,centre);
 let distance=sqrt(lengthSq);
 let distanceToSphere=max(distance-radius,0.0);
 let distanceSq=select(distanceToSphere*distanceToSphere,scBoxDistanceSq(centre,extent),(stParams.cullFlags&SC_BOX_DISTANCE)!=0u);
 let visibleDistance=distanceSq<=stParams.cullRadius*stParams.cullRadius;
 let visibleAngle=radius*radius/lengthSq>=stParams.culledTanAngleSq;
 let visible=select(visibleDistance||visibleAngle,visibleDistance&&visibleAngle,mode==SC_MODE_DISTANCE_OR_ANGLE);
 return !visible||outsideDrawDistances(${copies ? 'drawn' : 'distance'},0.0,drawDistances.x,drawDistances.y,stParams.viewDistanceScale);
}`

/** The box a placement is kept by (`scWorldBox`) and whether it moved (`scMoved`). */
const SC_PLACED_TEXT = `/** What the image keeps of a placement: its word and its world box's corners, both zero where its bounds are not known. */
struct ScPlaced{word:u32,low:vec3f,high:vec3f,}
/** The placement kept of box of centre \`centre\` and half extents \`extent\`, both from the eye, as the placement tree holds a box: in the world in single precision, grown
 *  past its rounding by a margin of the farthest coordinate, the eye's among them. A ray's walk meets it from its origin rounded so. */
fn scWorldBox(centre:vec3f,extent:vec3f)->ScPlaced{
 let eye=${eyeAsSingle('stParams.eyeXY', 'stParams.eyeZ')};
 let placed=eye+centre;
 let far=max(abs(eye),abs(placed)+extent);
 let grown=extent+vec3f(max(max(far.x,far.y),far.z)*${wgslF32(MARGIN)});
 return ScPlaced(0u,placed-grown,placed+grown);
}
/** \`SC_MOVED\` where placement \`w\`, its world at the eye \`world\`, moved since the last drawn frame: the previous image drew it at another
 *  (the test of \`placementMotionAtEye\`, at the trace's eye), or the pose that deforms it is another than the last image's (\`SC_POSE_MOVED\`);
 *  none where it stands as it was drawn. */
fn scMoved(w:u32,world:mat4x4f)->u32{
 if(stParams.poseWord!=NO_INDEX&&(stCulled[stParams.poseWord+w]&SC_POSE_MOVED)!=0u){return SC_MOVED;}
 let before=previousWorldAtEye(w,stParams.eyeXY,stEyeZ());
 return select(0u,SC_MOVED,any(world[0]!=before[0])||any(world[1]!=before[1])||any(world[2]!=before[2])||any(world[3]!=before[3]));
}`

/** The world box of a placement whose mesh the image posed (`scPosedBox`). */
const SC_POSED_TEXT = `/** The world box of the posed mesh of a placement, where it has one (\`known\`). */
struct ScPosed{known:bool,low:vec3f,high:vec3f,}
/** The world box of placement \`w\`'s mesh as this image posed it, its world at the eye \`world\`: the box of the root of its posed tree, written
 *  before this pass, holds the pose alone, where its mark's reach grows the rest on every side by the most any vertex could move, and had a
 *  ray open the placements it passes beside. The culling still judges by the reach, as the cut does. */
fn scPosedBox(w:u32,world:mat4x4f)->ScPosed{
 if(stParams.poseWord==NO_INDEX){return ScPosed(false,vec3f(0.0),vec3f(0.0));}
 let pose=stCulled[stParams.poseWord+w]&SC_POSE_PLACE;
 if(pose==0u){return ScPosed(false,vec3f(0.0),vec3f(0.0));}
 let at=stParams.poseWord+stCulled[stParams.poseWord+pose+SC_POSE_MESH];
 let low=bitcast<vec3f>(vec3u(stCulled[at],stCulled[at+1u],stCulled[at+2u]));
 let high=bitcast<vec3f>(vec3u(stCulled[at+SC_POSED_HIGH],stCulled[at+SC_POSED_HIGH+1u],stCulled[at+SC_POSED_HIGH+2u]));
 let box=scWorldBox((world*vec4f((low+high)*0.5,1.0)).xyz,transformHalfExtent(world,(high-low)*0.5));
 return ScPosed(true,box.low,box.high);
}`

/** What the image keeps of a placement (`scCulled`), the copy that fades measured where the session draws copies (`copies`). */
const scCulledText = (
  copies: boolean,
) => `/** What the image keeps of placement \`w\`: its box, and its word: 0 kept; left out, as an object
 *  no traced ray meets, as a primitive then as an instance, \`SC_UNDRAWN_WORD\` where no ray meets
 *  it or it stands outside its draw distances, else 1; with \`SC_MOVED\` beside, where a ray may meet it, if it moved (\`scMoved\`).
 *  A parked placement (its root none) holds nothing a ray meets (\`placementEnter\`): \`SC_UNDRAWN_WORD\`, its box unknown, so that a
 *  ray passes it by on its word alone, never meeting its zeros as a box not known from its start. */
fn scCulled(w:u32)->ScPlaced{
 var placed=ScPlaced(0u,vec3f(0.0),vec3f(0.0));
 let root=framesWord(w,SC_ROOT_WORD);
 if(root==NO_INDEX){placed.word=SC_UNDRAWN_WORD;return placed;}
 let mark=framesWord(w,SC_MARK_WORD);
 if((mark&SC_NO_RAY_TRACING)!=0u){placed.word=SC_UNDRAWN_WORD;return placed;}
 let world=worldsWorldAtEye(w,stParams.eyeXY,stEyeZ());
 let moved=scMoved(w,world);
 placed.word=moved;
 let posed=scPosedBox(w,world);
 if(reachUnbounded(mark)){
  if(posed.known){placed.low=posed.low;placed.high=posed.high;}
  return placed;
 }
 let reach=vec3f(markReach(mark));
 let low=nodesLow(root)-reach;
 let high=nodesHigh(root)+reach;
 let half=(high-low)*0.5;
 let centre=(world*vec4f((low+high)*0.5,1.0)).xyz;
 let extent=transformHalfExtent(world,half);
 placed=scWorldBox(centre,extent);
 if(posed.known){placed.low=posed.low;placed.high=posed.high;}
 placed.word=moved;
 // The draw distances a placement names: the least of a primitive's, both of an instance of an instanced mesh's.
 // A placement that names none reads no word of them.
 let instance=(mark&SC_DRAW_INSTANCE)!=0u;
 var near=0.0;
 var drawDistances=vec2f(0.0);
 if((mark&SC_DRAW_DISTANCE)!=0u){
  if(!instance){near=bitcast<f32>(framesWord(w,SC_NEAR_WORD));}
  else if((stParams.cullFlags&SC_INSTANCE_DRAW)!=0u){drawDistances=vec2f(bitcast<f32>(framesWord(w,SC_NEAR_WORD)),bitcast<f32>(framesWord(w,SC_FAR_WORD)));}
 }
${copies ? COPY_DISTANCE : ''} if(!scCullBounds(centre,extent,drawSphereRadius(world,half),near)&&!scCullInstance(world,centre,half,extent,drawDistances${copies ? ',drawn' : ''})){return placed;}
 let undrawn=scNearerThanDrawn(dot(centre,centre),near)||outsideDrawDistances(${copies ? 'drawn' : 'length(centre)'},0.0,drawDistances.x,drawDistances.y,stParams.viewDistanceScale);
 placed.word=select(1u,SC_UNDRAWN_WORD,undrawn)|moved;
 return placed;
}`

/** The kernel: one thread a placement, its word and its box written. */
const SC_KERNEL_TEXT = `@compute @workgroup_size(WORKGROUP_THREADS) fn ${SCENE_CULL_ENTRY}(@builtin(global_invocation_id) g:vec3u,@builtin(num_workgroups) n:vec3u){
 let w=flatIndex(g,n,WORKGROUP_THREADS);
 // The blocks' boxes are the last image's until this one joins them.
 if(w==0u){stCulled[stParams.blockWord-1u]=0u;}
 if(w>=stParams.placements){return;}
 let at=stParams.cullWord+w*SC_WORDS;
 let placed=scCulled(w);
 stCulled[at]=placed.word;
 stCulled[at+SC_LOW]=bitcast<u32>(placed.low.x);
 stCulled[at+SC_LOW+1u]=bitcast<u32>(placed.low.y);
 stCulled[at+SC_LOW+2u]=bitcast<u32>(placed.low.z);
 stCulled[at+SC_HIGH]=bitcast<u32>(placed.high.x);
 stCulled[at+SC_HIGH+1u]=bitcast<u32>(placed.high.y);
 stCulled[at+SC_HIGH+2u]=bitcast<u32>(placed.high.z);
}`

/** The kernel of the boxes round the blocks of members of the placement tree (`SCENE_BLOCK_ENTRY`). */
const SC_BLOCK_TEXT = `/** A corner of placement w's box, from the word at of the culling's words. */
fn scCorner(at:u32)->vec3f{return bitcast<vec3f>(vec3u(stCulled[at],stCulled[at+1u],stCulled[at+2u]));}
/** The box round the members of block b of the placement tree a ray may meet, as wide as they are far apart: no box, its low corner past its high one, where it holds none; both corners
 *  zero where one of them has no box known, which every ray then meets. One left out of the image's rays is held all the same: a ray that asks it meets it (ST_MEET_CULLED). */
fn scJoin(b:u32){
 var low=vec3f(3.4e38);
 var high=vec3f(-3.4e38);
 for(var k=0u;k<SC_BLOCK;k++){
  let w=treeMember(b*SC_BLOCK+k);
  if(w>=stParams.placements){continue;}
  let at=stParams.cullWord+w*SC_WORDS;
  if((stCulled[at]&SC_LEFT_OUT)==SC_UNDRAWN_WORD){continue;}
  let least=scCorner(at+SC_LOW);
  let most=scCorner(at+SC_HIGH);
  if(all(least==most)){low=vec3f(0.0);high=low;break;}
  low=min(low,least);
  high=max(high,most);
 }
 let at=stParams.blockWord+b*SC_BLOCK_WORDS;
 let words=array<u32,6>(bitcast<u32>(low.x),bitcast<u32>(low.y),bitcast<u32>(low.z),bitcast<u32>(high.x),bitcast<u32>(high.y),bitcast<u32>(high.z));
 for(var i=0u;i<SC_BLOCK_WORDS;i++){stCulled[at+i]=words[i];}
}
/** The blocks shared between the lanes of a dispatch as wide as the list of the rays that read them, whatever its width. */
@compute @workgroup_size(WORKGROUP_THREADS) fn ${SCENE_BLOCK_ENTRY}(@builtin(global_invocation_id) g:vec3u,@builtin(num_workgroups) n:vec3u){
 let first=flatIndex(g,n,WORKGROUP_THREADS);
 if(first==0u){stCulled[stParams.blockWord-1u]=1u;}
 for(var b=first;b<stParams.blocks;b+=n.x*n.y*n.z*WORKGROUP_THREADS){scJoin(b);}
}`

/** The pieces the culling reads, the copy's distance where the session draws copies (`copies`). */
const sceneCullPieces = (copies: boolean) => [
  sceneTraceParamsWgsl(SCENE_CULL_GROUP, SCENE_CULL_BINDING.params, true),
  DAG_READ_TABLES_WGSL,
  worldAtEyeWgsl('worlds'),
  worldTableWgsl('previous', { group: 0, binding: DAG_BINDING.previous, access: 'read' }),
  worldAtEyeWgsl('previous'),
  FLAT_INDEX_WGSL,
  WORKGROUP_THREADS_WGSL,
  doubleAsSingle,
  transformHalfExtent,
  markReachWgsl,
  reachUnboundedWgsl,
  DRAW_SPHERE_RADIUS_WGSL,
  OUTSIDE_DRAW_DISTANCES_WGSL,
  NO_INDEX,
  ...(copies ? [SCENE_COPY_CULL_WGSL] : []),
]

/**
 * THE SCENE TRACE'S CULLING OF THE PLACEMENTS, one thread a placement, once an image: the placements the rays can meet
 * are chosen on the GPU for the image, as the instances of a ray tracing scene are, so that no ray tests it, and each one's
 * world box is kept beside its word (`SCENE_CULL_WORDS`, `scWorldBox`), which a ray's walk tells the members of a group apart by. A placement
 * is left out (a nonzero word at `stParams.cullWord` + `SCENE_CULL_WORDS` times its rank in the table, which `stPlacementEntry` reads: `SCENE_CULL_UNDRAWN` for one outside its draw distances, which no
 * ray meets, 1 for any other, which a ray that sets `ST_MEET_CULLED` meets all the same) when it is culled, in this order:
 *  - as an object no traced ray meets (`NO_RAY_TRACING_ROOT`, `visibleInRayTracing` `false`):
 *    `SCENE_CULL_UNDRAWN` whatever the mode, its box left unknown, by a bit of the mark it reads;
 *  - as a primitive (`scCullBounds`, the test of a primitive's bounds): its bounds are the box of its root, grown by the
 *    deformation's reach, carried to the world — the box's centre and half extents, its sphere the box's half diagonal at
 *    the world's greatest axis scale, held to the half diagonal of the box the world makes of it;
 *  - as an instance (`scCullInstance`, the test of the instance buffer's build): the sphere of the box's half diagonal at
 *    the world's scale along each axis, by the modes 2 and 3 alone; and, where it is still seen, an instance of an
 *    instanced mesh that names its draw distances outside them from its centre, both scaled by the view's
 *    `viewDistanceScale`, as the cut tests them (`outsideDrawDistance`): a far distance of 0 names no end, and the switch
 *    \`SCENE_CULL_FLAGS.instanceDrawDistance\` off tests none.
 * A mode 0 culls nothing, a mode 1 only what lies behind the camera by the first test, a mode 2 what is both far and small
 * and a mode 3 what is far or small (`SCENE_CULL_MODE`). An object is far when its distance to the eye (to its box, or to
 * its sphere, by `SCENE_CULL_FLAGS.distanceToBox`) exceeds `cullRadius`, and small when the square of its sphere's radius
 * over the square of the distance to its centre is under `culledTanAngleSq`. A placement of unbounded reach or without a
 * record is culled by neither: its bounds are not known. A parked one (its root none), which no ray meets, is
 * `SCENE_CULL_UNDRAWN`, its bounds not known either.
 *
 * The eye is the origin of the placements' worlds (`worldsWorldAtEye`); the view's direction is `stParams.viewDirection`.
 *
 * Beside whether it is left out, the word of a placement a ray can meet holds whether its pose moved since the last drawn frame
 * (`SCENE_CULL_MOVED`): its world at the eye is not the one the previous image drew it at (`previousWorldAtEye`, the poses the last
 * drawn frame drew, `../../../geometry/dag/previousPoses.ts`) — the test the motion of a placement makes (`placementMotionAtEye`), at the
 * trace's eye, so a placement a ray finds with a speed (`stHitVelocity`) is one the word says moved, and a still one is the same words —, or
 * its joints or morph targets moved in place (`POSE_MOVED`, `sceneTracePoses.ts`; its waves alone do not: water stays where it lies).
 * A ray that asks it passes the movers by (`ST_SKIP_MOVING`). An object no traced ray meets, or one parked, has no motion told:
 * its word is `SCENE_CULL_UNDRAWN` alone.
 *
 * The text as a session that draws no copy of a model's instances runs it, or (`copies`) one that draws some, its table holding
 * the copies' words (`SCENE_COPY_WORDS`): there, a copy that fades is measured to its whole copy's centre for its draw distances
 * (`stCopyCullDistance`), as the camera's cut measures it (`DAG_DRAW_DISTANCE_COPIES_WGSL`); every other test the same in both.
 */
export const sceneCullWgsl = (copies: boolean) =>
  wgslProgram(
    `${SC_CONSTS_TEXT}\n${SC_BOUNDS_TEXT}\n${scCullInstanceText(copies)}\n${SC_PLACED_TEXT}\n${SC_POSED_TEXT}\n${scCulledText(copies)}\n${SC_KERNEL_TEXT}\n${SC_BLOCK_TEXT}`,
    sceneCullPieces(copies),
  )

/** The draw distances' point of a copy that fades in the culling of a session that draws copies:
 *  how far from the eye its whole copy's centre stands (`stCopyCullDistance`). */
const COPY_DISTANCE = ` let drawn=stCopyCullDistance(w,world,centre);
`

/** How far from the eye placement `placement`, its world `world` at the eye and its box's centre
 *  `centre` there, is culled by its draw distances: its whole copy's centre for a copy that fades,
 *  read from its copy words in the table the culling writes (`stCopyAt`), its box's for any other. */
const SCENE_COPY_CULL_WGSL = wgslFn(
  'stCopyCullDistance',
  [SCENE_COPY_AT_WGSL],
  `fn stCopyCullDistance(placement:u32,world:mat4x4f,centre:vec3f)->f32{
 let at=stCopyAt(placement);
 if(stCulled[at+1u]==0u){return length(centre);}
 let local=bitcast<vec3f>(vec3u(stCulled[at+2u],stCulled[at+3u],stCulled[at+4u]));
 return length((world*vec4f(local,1.0)).xyz);
}`,
)

/** The culling of a session that draws no copy (`sceneCullWgsl`). */
export const SCENE_CULL_WGSL = sceneCullWgsl(false)
