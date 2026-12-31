import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { DEFORMATION_HEAD_WORDS } from '../../../../../sdk-core/src/lighting/rayTracingDeformation.ts'
import { POSE_AT, POSE_PLACE, POSED_NODE_HIGH, POSED_NODE_WORDS } from './sceneTracePoseLayout.ts'

/**
 * THE TRIANGLES OF A DEFORMED MESH AS THE RAY MEETS THEM (#1867): the tree of a mesh that deforms is built over its rest pose, and a pass
 * before the rays of the image writes, for each placement a pose moves, where the pose puts each vertex and the box of each node over
 * them (`modules/deformation/tracedMeshes.ts`), in the scene trace's table (`sceneTracePoseLayout.ts`). The walk keeps the order of the
 * rest tree and reads those boxes and those vertices in the place of the file's: no box is grown by a motion, so a ray does the work it
 * does at rest whatever the pose. A placement with no pose — it draws at rest — meets the file's.
 */
export const ST_DEFORM_WGSL = `${wgslConsts({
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
/** Corner corner of the posed mesh d, counted from its record's first triangle. */
fn stPosedCorner(d:StDeform,corner:u32)->vec3f{
 var vertex=corner;
 if(d.corners!=NO_INDEX){vertex=stTable[d.corners+corner];}
 return stVec3(d.vertices+3u*vertex);
}
/** The node of rank rank of the posed mesh d, as far as its own box needs it (stNodeHead), counted (stSpend). */
fn stPosedHead(rank:u32,d:StDeform)->StNode{
 stSpend();
 return stNodeOf(stPosedVec(d.nodes+rank*ST_POSED_NODE));
}
/** That node with what its children need (stNodeOpen): the links and the metas of the file's node node, the boxes the pose gave it. */
fn stPosedOpen(nd:StNode,node:u32,rank:u32,d:StDeform)->StNode{
 let links=stGeometry[node*ST_NODE_VECS+1u];
 let own=d.nodes+rank*ST_POSED_NODE;
 return StNode(nd.corner,nd.scale,nd.slack,nd.internal,links.x,links.y,links.zw,stPosedVec(own+4u),stPosedVec(own+8u),stPosedVec(own+12u));
}
/** The nearer of best and the triangle ti of the file where the pose of d puts it (stTriangleAt), counted (stSpend). */
fn stPosedTriangle(inst:StInstance,d:StDeform,ray:TriangleRay,ti:u32,best:StHit)->StHit{
 stSpend();
 if(stDone){return best;}
 let at=stTrianglePoints(ti,inst.firstTriangle,d);
 return stTriangleAt(inst,ray,ti,at.a,at.b,at.c,best);
}
/** The three corners of a triangle, in its placement's space: a posed one's for its walk, any hit's for who reads it again (sceneHitCornersWgsl.ts). */
struct StTrianglePoints{a:vec3f,b:vec3f,c:vec3f,}
/** The corners of the triangle ti of the file, of the record whose first triangle is first, where the posed mesh d has them: the file's
 *  where d is none. */
fn stTrianglePoints(ti:u32,first:u32,d:StDeform)->StTrianglePoints{
 if(d.nodes!=NO_INDEX){
  let corner=(ti-first)*3u;
  return StTrianglePoints(stPosedCorner(d,corner),stPosedCorner(d,corner+1u),stPosedCorner(d,corner+2u));
 }
 let at=ti*ST_TRIANGLE_VECS;
 let v0=stGeometry[stParams.triangleBase+at];
 let v1=stGeometry[stParams.triangleBase+at+1u];
 let v2=stGeometry[stParams.triangleBase+at+2u];
 return StTrianglePoints(bitcast<vec3f>(v0.xyz),bitcast<vec3f>(vec3u(v0.w,v1.x,v1.y)),bitcast<vec3f>(vec3u(v1.z,v1.w,v2.x)));
}`
