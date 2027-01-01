import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { DEFORMATION_HEAD_WORDS } from '../../../../../sdk-core/src/lighting/rayTracingDeformation.ts'
import { POSE_AT, POSE_PLACE, POSED_NODE_HIGH, POSED_NODE_WORDS } from './sceneTracePoseLayout.ts'

/** The corners of the triangle `ti` where the file has them. */
const FILE_CORNERS = ` // Three vec4u: the nine floats of the corners, then the cluster, the rank and a zero word.
 let at=ti*ST_TRIANGLE_VECS;
 let v0=stGeometry[stParams.triangleBase+at];
 let v1=stGeometry[stParams.triangleBase+at+1u];
 let v2=stGeometry[stParams.triangleBase+at+2u];
 let a=bitcast<vec3f>(v0.xyz);
 let b=bitcast<vec3f>(vec3u(v0.w,v1.x,v1.y));
 let c=bitcast<vec3f>(vec3u(v1.z,v1.w,v2.x));
`

/** What the scene trace's text (`sceneTraceWgsl.ts`) is made of where it meets the file's meshes at rest: no word of a pose. */
export const AT_REST = {
  /** The instance's last field, and what an actor's and a placement's give it. */
  field: '',
  none: '',
  own: '',
  /** What a trace starts with. */
  start: '',
  /** The corners `a`, `b` and `c` of a triangle. */
  corners: FILE_CORNERS,
  /** The reads of a node of a primitive's tree, before its box and before its children. */
  load: 'var nd=stNodeHead(node);',
  open: 'nd=stNodeOpen(nd,node);',
  /** The box of a record a ray enters, and what comes before its test. */
  enter: '',
  box: 'stVec3(at+ST_RECORD_BOX_MIN),stVec3(at+ST_RECORD_BOX_MAX)',
}

/** The same where the image may have posed the mesh it meets (`ST_POSED_WGSL`). */
export const POSED: typeof AT_REST = {
  field: 'deform:StDeform,',
  none: ',stNoDeform()',
  own: ',deform',
  start: ' stWork=0u;\n',
  corners: ` if(inst.deform.nodes!=NO_INDEX){
  stSpend();
  if(stDone){return best;}
 }
 let corners=stTrianglePoints(ti,inst.firstTriangle,inst.deform);
 let a=corners.a;
 let b=corners.b;
 let c=corners.c;
`,
  load: 'var nd=stPosedHead(node,inst);',
  open: 'nd=stPosedOpen(nd,node,inst);',
  enter: ` // A deformed placement's triangles where its pose puts them, in the box of its posed mesh.
 let deform=stDeformOf(w,select(record,NO_INDEX,world));
 var bound=Box(stVec3(at+ST_RECORD_BOX_MIN),stVec3(at+ST_RECORD_BOX_MAX));
 if(deform.nodes!=NO_INDEX){bound=stPosedBox(deform,0u);}
`,
  box: 'bound.low,bound.high',
}

/** The nodes and the triangles of the posed meshes a trace may go through whatever `params.maxIterations`, which lets it more where it is higher
 *  (`stSpend`), counted together: forty times what the costliest ray of a crowd of thirty deformed bodies of 25 000 triangles takes (219), and
 *  little enough that a pose that spoils a tree never costs the device. */
const ST_MOST_WORK = 8192

/**
 * THE TRIANGLES OF A DEFORMED MESH AS THE RAY MEETS THEM (#1867): the tree of a mesh that deforms is built over its rest pose, and a pass
 * before the rays of the image writes, for each placement a pose moves, where the pose puts each vertex and the box of each node over
 * them (`modules/deformation/tracedMeshes.ts`), in the scene trace's table (`sceneTracePoseLayout.ts`). The walk keeps the order of the
 * rest tree and reads those boxes and those vertices in the place of the file's: no box is grown by a motion, so a ray does the work it
 * does at rest whatever the pose. A placement with no pose — it draws at rest — meets the file's.
 */
export const ST_POSED_WGSL = `${wgslConsts({
  ST_MOST_WORK,
  ST_DEFORM_HEAD: DEFORMATION_HEAD_WORDS,
  ST_POSE_MESH: POSE_AT.mesh,
  ST_POSE_PLACE: POSE_PLACE,
  ST_POSED_NODE: POSED_NODE_WORDS,
  ST_POSED_HIGH: POSED_NODE_HIGH,
})}
/** The posed mesh of a placement's record: the word its nodes' boxes begin at (NO_INDEX for none: the rest triangles), its vertices' (three
 *  floats each), and the words naming each corner's vertex, NO_INDEX where each corner is its own (a mesh the waves alone move). */
struct StDeform{nodes:u32,vertices:u32,corners:u32,}
/** No posed mesh: the rest triangles, in the file's boxes. */
fn stNoDeform()->StDeform{return StDeform(NO_INDEX,0u,NO_INDEX);}
/** The posed mesh of the record record met through the placement placement: none where the placement has no pose, or the record is none
 *  (NO_INDEX: the world's directory). */
fn stDeformOf(placement:u32,record:u32)->StDeform{
 var d=stNoDeform();
 if(stParams.poseWord==NO_INDEX||record==NO_INDEX||placement>=stParams.placements){return d;}
 let pose=stTable[stParams.poseWord+placement]&ST_POSE_PLACE;
 if(pose==0u){return d;}
 d.nodes=stParams.poseWord+stTable[stParams.poseWord+pose+ST_POSE_MESH];
 d.vertices=d.nodes+ST_POSED_NODE*stTable[record*ST_RECORD_WORDS+ST_RECORD_NODES];
 if(stParams.deformWord!=NO_INDEX){
  let own=stTable[stParams.deformWord+record];
  if(own!=0u){d.corners=stParams.deformWord+own+ST_DEFORM_HEAD;}
 }
 return d;
}
/** The box of node node (its rank among the record's) of the posed mesh d. */
fn stPosedBox(d:StDeform,node:u32)->Box{
 let at=d.nodes+node*ST_POSED_NODE;
 return Box(stVec3(at),stVec3(at+ST_POSED_HIGH));
}
/** Four words of a posed mesh from word at of the table. */
fn stPosedVec(at:u32)->vec4u{return vec4u(stTable[at],stTable[at+1u],stTable[at+2u],stTable[at+3u]);}
/** The nodes visited and the triangles tested in the posed meshes by the trace in progress. */
var<private> stWork:u32;
/** A node of a posed mesh visited, or a triangle of it tested, whether the ray meets it or not: past ST_MOST_WORK, or the setting where
 *  it is higher, the trace is done and incomplete, so that no pose lets a ray hold the GPU. A mesh at rest counts none: its tree is
 *  the file's, whatever moves. */
fn stSpend(){
 stWork++;
 if(stWork>max(ST_MOST_WORK,stParams.maxIterations)){stComplete=false;stDone=true;}
}
/** stNodeHead for the node of rank rank of the instance inst: the corner and the exponents its pose gave it, where it has a posed mesh. */
fn stPosedHead(rank:u32,inst:StInstance)->StNode{
 if(inst.deform.nodes==NO_INDEX){return stNodeHead(rank);}
 stSpend();
 let head=stPosedVec(inst.deform.nodes+(rank-inst.firstNode)*ST_POSED_NODE);
 let corner=bitcast<vec3f>(head.xyz);
 let scale=stScale(head.w);
 return StNode(corner,scale,(abs(corner)+scale*255.0)*2.4e-7,head.w>>24u,0u,0u,vec2u(0u),vec4u(0u),vec4u(0u),vec4u(0u));
}
/** stNodeOpen for it: the links and the metas of the file, the boxes' bytes its pose gave it, where it has a posed mesh. */
fn stPosedOpen(nd:StNode,rank:u32,inst:StInstance)->StNode{
 if(inst.deform.nodes==NO_INDEX){return stNodeOpen(nd,rank);}
 let links=stGeometry[rank*ST_NODE_VECS+1u];
 let own=inst.deform.nodes+(rank-inst.firstNode)*ST_POSED_NODE;
 return StNode(nd.corner,nd.scale,nd.slack,nd.internal,links.x,links.y,links.zw,stPosedVec(own+4u),stPosedVec(own+8u),stPosedVec(own+12u));
}
/** Corner corner of the posed mesh d, counted from its record's first triangle. */
fn stPosedCorner(d:StDeform,corner:u32)->vec3f{
 var vertex=corner;
 if(d.corners!=NO_INDEX){vertex=stTable[d.corners+corner];}
 return stVec3(d.vertices+3u*vertex);
}
/** The three corners of a triangle, in its placement's space. */
struct StTrianglePoints{a:vec3f,b:vec3f,c:vec3f,}
/** The corners of the triangle ti of the file, of the record whose first triangle is first, where the posed mesh d has them: the file's
 *  where d is none. */
fn stTrianglePoints(ti:u32,first:u32,d:StDeform)->StTrianglePoints{
 if(d.nodes!=NO_INDEX){
  let corner=(ti-first)*3u;
  return StTrianglePoints(stPosedCorner(d,corner),stPosedCorner(d,corner+1u),stPosedCorner(d,corner+2u));
 }
${FILE_CORNERS} return StTrianglePoints(a,b,c);
}`
