import { wgslConsts } from '../../../../../math/src/wgsl/consts.ts'
import { PALETTE_FLOATS } from '../../../../../sdk-core/src/world/animation/engine.ts'
import {
  DEFORMATION_HEAD_AT,
  DEFORMATION_HEAD_WORDS,
  DEFORMATION_MOVE_WORDS,
  DEFORMATION_VERTEX,
} from '../../../../../sdk-core/src/lighting/rayTracingDeformation.ts'
import {
  paletteJointFn,
  skinBlendFn,
  type PaletteSource,
} from '../../../geometry/cluster/skinBlendWgsl.ts'
import { POSE_AT, POSE_PLACE, POSE_WORLD_FLOATS } from './sceneTracePoseLayout.ts'
import { WAVE_FLOATS } from '../../../../../sdk-core/src/fluids/waves.ts'
import { waveOffsetOf } from '../../../geometry/cluster/waveTermsWgsl.ts'

/** The poses' reads: the floats of the scene trace's table. */
const POSE_SOURCE: PaletteSource = {
  prefix: 'stPose',
  float: (at) => `bitcast<f32>(stTable[${at}])`,
}

/**
 * THE TRIANGLES OF A DEFORMED MESH AS THE RAY MEETS THEM (#1867): the tree of a mesh that deforms is built over its rest pose
 * (`RayTracingTree.deformation`), and the trace moves each triangle it tests to where the placement's pose puts it this frame, as the
 * deformation stage moves the vertices the rasters draw (`modules/deformation/deformWgsl.ts`, `deformVertex`): the morph targets move
 * the rest corner, then the joints carry the result, the palette's linear blend shared with the stage (`skinBlendWgsl.ts`). The corner's
 * joints, weights and displacements are the record's part of the deformation table (`stParams.deformWord`), the palette and weights
 * the placement's pose (`stParams.poseWord`, `sceneTracePoses.ts`); a placement whose record does not deform, or which has no pose — it
 * draws at rest —, meets the rest triangles. Each box of the tree is grown by how far the pose can move the triangles under it
 * (`stNodeReach`), the record's box by how far it moves the whole mesh (`StDeform.reach`), as the cut grows a deformed placement's
 * bounds: a deformed triangle never leaves the boxes the walk tests, and a node far from what moves is not grown by it.
 */
export const ST_DEFORM_WGSL = `${wgslConsts({
  ST_DEFORM_HEAD: DEFORMATION_HEAD_WORDS,
  ST_DEFORM_INFLUENCES: DEFORMATION_HEAD_AT.influences,
  ST_DEFORM_TARGETS: DEFORMATION_HEAD_AT.targets,
  ST_DEFORM_VERTICES: DEFORMATION_HEAD_AT.verticesAt,
  ST_DEFORM_MOVES: DEFORMATION_HEAD_AT.movesAt,
  ST_DEFORM_NODES: DEFORMATION_HEAD_AT.nodesAt,
  ST_MOVE_WORDS: DEFORMATION_MOVE_WORDS,
  ST_POSE_JOINTS: POSE_AT.joints,
  ST_POSE_TARGETS: POSE_AT.targets,
  ST_POSE_REACH: POSE_AT.reach,
  ST_POSE_PALETTE: POSE_AT.palette,
  ST_POSE_WAVES: POSE_AT.waves,
  ST_POSE_WAVE_REACH: POSE_AT.waveReach,
  ST_POSE_SETS: POSE_AT.sets,
  ST_POSE_PLACE: POSE_PLACE,
  ST_POSE_WORLD: POSE_WORLD_FLOATS,
  ST_PALETTE_FLOATS: PALETTE_FLOATS,
  ST_WAVE_FLOATS: WAVE_FLOATS,
})}
/** How the triangles of a placement's record move: the record's part of the deformation table, the placement's pose (NO_INDEX for
 *  none: the rest triangles), how far the pose moves a vertex, which the tree's boxes are grown by, and the words where the ranks of
 *  the nodes' sets and the reaches of the sets begin, of a record that deforms (stNodeReach). */
struct StDeform{part:u32,pose:u32,reach:f32,nodes:u32,sets:u32,}
/** No deformation: the rest triangles, the boxes not grown. */
fn stNoDeform()->StDeform{return StDeform(NO_INDEX,NO_INDEX,0.0,0u,0u);}
/** The deformation of the record record met through the placement placement: none where the placement has no pose, or the record
 *  is none (NO_INDEX: the world's directory); a record whose tree does not deform (part NO_INDEX) moved by its pose's waves alone,
 *  none where it has none. */
fn stDeformOf(placement:u32,record:u32)->StDeform{
 if(stParams.poseWord==NO_INDEX||record==NO_INDEX||placement>=stParams.placements){return stNoDeform();}
 let pose=stTable[stParams.poseWord+placement]&ST_POSE_PLACE;
 if(pose==0u){return stNoDeform();}
 let at=stParams.poseWord+pose;
 var part=NO_INDEX;
 if(stParams.deformWord!=NO_INDEX){
  let own=stTable[stParams.deformWord+record];
  if(own!=0u){part=stParams.deformWord+own;}
 }
 let reach=bitcast<f32>(stTable[at+ST_POSE_REACH]);
 if(part!=NO_INDEX){return StDeform(part,at,reach,part+ST_DEFORM_HEAD+stTable[part+ST_DEFORM_NODES],at+stTable[at+ST_POSE_SETS]);}
 if(stTable[at+ST_POSE_WAVES]==0u){return stNoDeform();}
 return StDeform(part,at,reach,0u,0u);
}
/** The 4×4 matrix at word at of the table, column by column. */
fn stPoseMatrix(at:u32)->mat4x4f{
 return mat4x4f(${Array.from({ length: 16 }, (_, k) => `bitcast<f32>(stTable[at+${k}u])`).join(',')});
}
/** How far the count waves from word at carry the world point p (the stage's deformWaves, its displacement alone: no normal). */
fn stPoseWaves(at:u32,count:u32,p:vec3f)->vec3f{
 var d=vec3f(0.0);
 for(var i=0u;i<count;i++){
  let b=at+i*ST_WAVE_FLOATS;
  ${waveOffsetOf((at) => `bitcast<f32>(stTable[${at}])`)}
 }
 return d;
}
/** The words of a vertex of a record's part (deformationVertexWords, the one rule): its joints and weights, then its moves' range
 *  where the record has targets. */
fn stVertexWords(influences:u32,targets:u32)->u32{
 return ${DEFORMATION_VERTEX.perInfluence}u*influences+select(0u,${DEFORMATION_VERTEX.moves}u,targets>0u);
}
${paletteJointFn(POSE_SOURCE)}
${skinBlendFn(POSE_SOURCE, {
  name: 'stPoseSkin',
  params: 'corner:u32,influences:u32',
  influences: 'influences',
  weight: 'bitcast<f32>(stTable[corner+influences+k])',
  joint: 'stTable[corner+k]',
})}
/** The world point of p carried by the count waves from word at, back in the placement's space: m the world, inverse its inverse. */
fn stWavedPoint(m:mat4x4f,inverse:mat4x4f,at:u32,count:u32,p:vec3f)->vec3f{
 let world=transformPoint(m,p);
 return transformPoint(inverse,world+stPoseWaves(at,count,world));
}
/** Corner corner at rest point rest, moved by its targets then carried by its joints (stTrianglePoints). */
fn stSkinnedPoint(d:StDeform,corner:u32,rest:vec3f)->vec3f{
 let influences=stTable[d.part+ST_DEFORM_INFLUENCES];
 let targets=stTable[d.part+ST_DEFORM_TARGETS];
 let words=d.part+ST_DEFORM_HEAD;
 let vertex=stTable[words+corner];
 let at=words+stTable[d.part+ST_DEFORM_VERTICES]+vertex*stVertexWords(influences,targets);
 let joints=stTable[d.pose+ST_POSE_JOINTS];
 let weights=d.pose+ST_POSE_PALETTE+joints*ST_PALETTE_FLOATS;
 var p=rest;
 if(targets>0u){
  let posed=stTable[d.pose+ST_POSE_TARGETS];
  let first=words+stTable[d.part+ST_DEFORM_MOVES]+stTable[at+2u*influences]*ST_MOVE_WORDS;
  for(var k=0u;k<stTable[at+2u*influences+1u];k++){
   let shift=first+k*ST_MOVE_WORDS;
   let shape=stTable[shift];
   if(shape>=posed){continue;}
   let weight=bitcast<f32>(stTable[weights+shape]);
   if(weight!=0.0){p+=weight*stVec3(shift+1u);}
  }
 }
 if(influences>0u&&joints>0u){p=stPoseSkin(at,influences,d.pose+ST_POSE_PALETTE,joints,vec4f(p,1.0));}
 return p;
}
/** How far the pose d can move the triangles under node node of the record (its rank among the record's nodes): the reach of the
 *  node's set, measured once a pose on the CPU (sceneTraceReaches.ts), a float a set from the pose's word ST_POSE_SETS; a record whose tree does not deform, by its
 *  waves alone, no farther than the whole pose. None at rest. */
fn stNodeReach(d:StDeform,node:u32)->f32{
 if(d.pose==NO_INDEX){return 0.0;}
 if(d.part==NO_INDEX){return min(bitcast<f32>(stTable[d.pose+ST_POSE_WAVE_REACH]),d.reach);}
 return bitcast<f32>(stTable[d.sets+stTable[d.nodes+node]]);
}
/** The three corners of a triangle, in its placement's space. */
struct StTrianglePoints{a:vec3f,b:vec3f,c:vec3f,}
/** The corners of the triangle ti of the file, of the record whose first triangle is first, where the deformation d puts them, in the
 *  stage's order (deformVertex): its vertices' moves weighed by the pose's weights, then the palette's blend of their joints — of a
 *  record whose tree deforms —, then the waves, which carry their world points, the world and its inverse read once a triangle. As the
 *  file holds them where d is none. */
fn stTrianglePoints(ti:u32,first:u32,d:StDeform)->StTrianglePoints{
 let at=ti*ST_TRIANGLE_VECS;
 let v0=stGeometry[stParams.triangleBase+at];
 let v1=stGeometry[stParams.triangleBase+at+1u];
 let v2=stGeometry[stParams.triangleBase+at+2u];
 let a=bitcast<vec3f>(v0.xyz);
 let b=bitcast<vec3f>(vec3u(v0.w,v1.x,v1.y));
 let c=bitcast<vec3f>(vec3u(v1.z,v1.w,v2.x));
 if(d.pose==NO_INDEX){return StTrianglePoints(a,b,c);}
 let corner=(ti-first)*3u;
 var points=StTrianglePoints(a,b,c);
 if(d.part!=NO_INDEX){
  points=StTrianglePoints(stSkinnedPoint(d,corner,a),stSkinnedPoint(d,corner+1u,b),stSkinnedPoint(d,corner+2u,c));
 }
 let waves=stTable[d.pose+ST_POSE_WAVES];
 if(waves>0u){
  let at=d.pose+ST_POSE_PALETTE+stTable[d.pose+ST_POSE_JOINTS]*ST_PALETTE_FLOATS+stTable[d.pose+ST_POSE_TARGETS];
  let m=stPoseMatrix(at);
  let inverse=stPoseMatrix(at+16u);
  let terms=at+ST_POSE_WORLD;
  points=StTrianglePoints(stWavedPoint(m,inverse,terms,waves,points.a),stWavedPoint(m,inverse,terms,waves,points.b),stWavedPoint(m,inverse,terms,waves,points.c));
 }
 return points;
}`
