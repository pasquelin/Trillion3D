import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import {
  DRAW_DISTANCE_MARK,
  PARENT_WORD,
  ROOT_PARENT_MARK,
  STAND_IN_FREE,
  STAND_IN_WORD,
} from '../frameTable.ts'
import { NO_INDEX } from '../../../../../math/src/wgsl/constants.ts'
import { ASK_WORDS, FRAME_COUNTERS } from './floorWgsl.ts'
import { STAND_IN_ROWS } from '../standIns.ts'
import {
  PARENT_ERROR,
  PARENT_SPHERE,
  TREE_PARENT_ERROR,
  TREE_PARENT_SPHERE,
} from '../nodeLayout.ts'

/**
 * THE PARENT OF AN INSTANCE OF AN ASSEMBLY: the levels above the instances' roots are the clusters of
 * the assembly's own primitive (`compiler/source/assembly.rs`, `dag/assembly.rs`), each instance's root
 * a child of one of their groups. An instance stands as its own placement — its part's pages, written
 * once —, and names the error and the ball of the group that replaces its root
 * (`DagRoot.rootParent`, in the space of its part): the node of the node table that holds them, its
 * frame word `PARENT_WORD` (`../pack/packParents.ts`, `NODE_PARENT`), shared by every placement that
 * reads the same group.
 *
 * The camera's cut tests a placement with it first of its root's tests (`levelWgsl.ts`, `testRoot`),
 * by its mark word's bit (`ROOT_PARENT_MARK`) before it reads a word: while the group's error shows
 * at the ball's distance — too coarse to draw — the instance opens as any placement; once it does
 * not, nothing of the instance is visited and the group's own clusters, in the assembly's primitive,
 * draw in its stead: the same comparison, on the same ball, as the cut rule's on those clusters
 * (`clusterRule`, `error.ts`), so that once the pages are in one or the other draws. The verdict reads
 * no page residency: while the assembly's own
 * pages stream in, the merged cluster stands in beside the open instances, a transient only an assembly with triangles of its own has. A placement that is
 * no instance of an assembly costs no load.
 *
 * A group of the placement tree holds the world ball its instances' groups are tested at, and the
 * greatest error they name, fitted with its box (`../tree/treeRefitWgsl.ts`; `TREE_PARENT_ERROR`,
 * `TREE_PARENT_SPHERE`): `outsideGroupRootParent` is the same comparison on a ball that holds every
 * member's, at an error none exceeds, so a group it rejects holds no instance that would open — the
 * cut of the placements alone, a far facade's windows costing nothing. A group with a placement
 * that names no parent, and a cell, name none.
 *
 * A GROUP GIVEN WAY TO IS DRAWN, PROVEN IN THE SAME CUT (#1618). An instance of a run-time assembly
 * gives way to the mesh its cell was merged into (`STAND_IN_WORD`, `../standIns.ts`), not to the
 * claim that it draws: the cut proves it drawn — held by the cut, not parked, at a world of some
 * scale, drawn by the view and within its distances (`standInDrawn`) — in the very test, else the
 * instance opens as any placement; doubt draws. An instance of an assembly compiled into the scene
 * (`STAND_IN_FREE`) needs no proof: its group's clusters lie in the assembly's own primitive. A
 * group of the tree culls its instances whole only in a cut where every stand-in the cut names was
 * proven drawn: the prepare tests each (`noteStandIns`), one thread a stand-in, and stamps the cut's
 * serial into a word of `work` for one that is not — no word reset, no race —, which
 * `outsideGroupRootParent` reads. Cost: an instance whose mark names a group and whose group's error
 * does not show reads its stand-in word, then of its stand-in its root and mark words and its world
 * (`preparedPose`), its filter bit when the view filters, and its root node only when it names a
 * distance; the prepare a thread a stand-in named — none in a scene with no run-time assembly.
 */
export const DAG_ROOT_PARENT_WGSL = wgslBlock(
  'DAG_ROOT_PARENT_WGSL',
  [NO_INDEX],
  `/** Whether placement \`w\`, its mark word \`mark\`, is an instance of an assembly whose group above its root
 *  does not show at the threshold: its error, at its ball's edge scale, is under it. None for a placement
 *  whose mark says it is not one. */
fn outsideRootParent(w:u32,mark:u32)->bool{
 if((mark&${ROOT_PARENT_MARK}u)==0u){return false;}
 let record=framesWord(w,${PARENT_WORD}u);
 let sphere=bitcast<vec4f>(nodesNode(record,${PARENT_SPHERE >> 2}u));
 if(errorShows(sphereEdges(sphere,viewWorld(w)).x,bitcast<f32>(nodesWord(record,${PARENT_ERROR}u)))){return false;}
 return standInDrawn(framesWord(w,${STAND_IN_WORD}u));
}
/** Whether the stand-in \`word\` names (\`STAND_IN_WORD\`) is drawn by this cut: none needed for a
 *  compiled assembly's; a run-time one's rank, held by the cut, not parked, at a world of some
 *  scale, drawn by the view and within its distances. One no rank reads is not. */
fn standInDrawn(word:u32)->bool{
 if(word==${STAND_IN_FREE}u){return true;}
 let s=word-1u;
 if(s>=cutView.worldCount){return false;}
 let root=rootOf(s);
 if(root==NO_INDEX){return false;}
 placed(s);
 if(!(placedScale>0.0)||filteredOut(s)){return false;}
 let mark=markOf(s);
 return !((mark&${DRAW_DISTANCE_MARK}u)!=0u&&outsideDrawDistance(s,mark,nodeAt(root)));
}
/** The word of \`work\` the stand-ins the cut names start at: the serial of the last cut one was
 *  not proven drawn in, then their list (\`../floorWgsl.ts\`, \`dagWorkLayout\`). */
fn standInBase()->u32{return counterBase()+${FRAME_COUNTERS + ASK_WORDS}u;}
/** Prepare thread \`i\`'s stand-in proven drawn, or the cut's serial stamped: a list longer than
 *  its room is stamped by the first thread. */
fn noteStandIns(i:u32){
 let count=cutView.standInCount;
 if(i==0u&&count>${STAND_IN_ROWS}u){atomicMax(&work[standInBase()],cutView.serial);}
 if(i>=min(count,${STAND_IN_ROWS}u)){return;}
 if(!standInDrawn(atomicLoad(&work[standInBase()+1u+i]))){atomicMax(&work[standInBase()],cutView.serial);}
}
/** Whether node \`t\` of the placement tree, a group, holds no instance of an assembly whose parent
 *  group's error shows: the ball fitted over its placements' (\`TREE_PARENT_SPHERE\`, a world
 *  ball, the eye taken off it) at the greatest error they name (\`TREE_PARENT_ERROR\`) does not
 *  show it. None for a node that names none (an error under zero, or not a number), or in a cut
 *  made in one pass: the placements' own tests cull, as for the distances. */
fn outsideGroupRootParent(t:u32)->bool{
 if((cutView.occlusion&OCCLUSION_TWO_PASS)==0u){return false;}
 // A stand-in this cut did not prove drawn: its instances are tested one by one.
 if(atomicLoad(&work[standInBase()])==cutView.serial){return false;}
 let error=bitcast<f32>(treeWord(t,${TREE_PARENT_ERROR}u));
 if(!(error>=0.0)){return false;}
 let centre=bitcast<vec3f>(vec3u(treeWord(t,${TREE_PARENT_SPHERE}u),treeWord(t,${TREE_PARENT_SPHERE + 1}u),treeWord(t,${TREE_PARENT_SPHERE + 2}u)))-cutView.cameraWorld;
 let radius=bitcast<f32>(treeWord(t,${TREE_PARENT_SPHERE + 3}u));
 let edge=edgeScales(transformPoint(cutView.view,centre),radius).x;
 return !(error>0.0&&edge*cutView.pixelError<=viewPixels()*error);
}
`,
)
