import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { boxPlaneDistance } from '../../../../../math/src/wgsl/geometry.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { NODE_KIND } from '../nodeLayout.ts'

/**
 * THE VIEW'S CLIP PLANE: a view that has one (`Camera.clipPlane`,
 * `../../../../../sdk-core/src/contracts/viewOptions.ts`; a planar mirror's view has its mirror's) draws only the side
 * its normal points to. The cut culls, at every level and whatever the project switch, what lies wholly behind it or
 * rests on it (`CLIP_PLANE_REST_METRES`): the objects whose root box does (`outsideClipPlane`, `testRoot`), the groups
 * of the placement tree (`outsideGroupClipPlane`, `testCell`), the nodes (`testNode`) and the clusters (`dagWanted`).
 * What straddles the plane is kept: with the project switch `cutClipPlane` on, it is handed to the hardware raster,
 * which cuts it (`straddlesClipPlane`, which `needsClipping` of `visibleWgsl.ts` asks, `DAG_CLIP_PLANE_WGSL`); without
 * it, the raster cuts nothing and it is drawn whole, its part behind the plane included (`DAG_CULL_PLANE_WGSL`).
 *
 * The plane is in the render frame, `dot(xyz, p) + w` at least 0 drawn, as the frustum's planes
 * are (`cutView.clipPlane`); a box is tested in the space of its placement, the plane brought
 * into it as a frustum plane is (`placedPlane`, `primitiveWgsl.ts`), so the scale of the placement
 * enters once, in the plane, and a distance to it is in metres. A view that has no plane — all zero, or the host
 * turned the cull off (`CULL_CLIP_PLANE_OFF`, `cutClipPlaneCulling`) — is one branch on the block.
 *
 * Where it is tested, and not: a placement's root in every pass but the post pass (what the post
 * pass holds passed it in the main pass), a group of the placement tree in the main pass of a cut in
 * two passes alone — a cell above the groups, and a cut in one pass, test none —, a node and a
 * cluster wherever the cut tests them. A placement no camera culls (`unculledOf`) is never culled,
 * as it is by the frustum: its box bounds none of what it draws.
 */
/**
 * How far above a view's plane a box may reach and still be culled with what lies behind it: one millimetre. A slab
 * whose top IS the plane — the floor or the water body under a planar mirror — reaches exactly 0, and a hair either way
 * once its corners are rounded to single precision in the render frame (about 0.1 mm at a kilometre from the eye); its
 * underside would otherwise fill the mirrored image. What lies within a millimetre of the plane is in it: the mirror
 * shows it on itself, at no depth, never as an object of the reflection.
 */
export const CLIP_PLANE_REST_METRES = 1e-3

/** The cut's cull by the view's plane: what lies wholly behind it, or rests on it within `CLIP_PLANE_REST_METRES`, at
 *  every level (`DAG_CLIP_PLANE_WGSL`). Held by the cut whatever the project switch: a view with no plane is one branch. */
const DAG_CLIP_PLANE_CULL_WGSL = wgslBlock(
  'DAG_CLIP_PLANE_CULL_WGSL',
  [boxPlaneDistance],
  `const CLIP_PLANE_REST:f32=${wgslF32(CLIP_PLANE_REST_METRES)};
/** Whether the view has a plane the cut tests: the host left the cull on, and the plane is none
 *  when its normal is zero. */
fn clipPlaneOn()->bool{
 if(cullOff(CULL_CLIP_PLANE_OFF)){return false;}
 return any(cutView.clipPlane.xyz!=vec3f(0.0));
}
/** Whether the box \`lo\`–\`hi\` reaches no further past \`plane\` than \`CLIP_PLANE_REST\`: behind it, or resting on it; a NaN
 *  never culls. */
fn restsBehindPlane(plane:vec4f,lo:vec3f,hi:vec3f)->bool{return boxPlaneDistance(plane,lo,hi)<=CLIP_PLANE_REST;}
/** Whether the box \`lo\`–\`hi\` of placement \`w\`, in its space, lies behind the plane or rests on it. */
fn outsideClipPlane(w:u32,lo:vec3f,hi:vec3f)->bool{
 return clipPlaneOn()&&restsBehindPlane(placedPlane(w,cutView.clipPlane),lo,hi);
}
/** Whether node \`t\` of the placement tree, a group, its world box \`lo\`–\`hi\` in the render frame,
 *  lies behind the plane or rests on it: the main pass of a cut in two passes alone. */
fn outsideGroupClipPlane(t:u32,lo:vec3f,hi:vec3f)->bool{
 if(!clipPlaneOn()||(cutView.occlusion&OCCLUSION_TWO_PASS)==0u){return false;}
 if(treeWord(t,${NODE_KIND}u)!=TREE_GROUP){return false;}
 return restsBehindPlane(cutView.clipPlane,lo,hi);
}
`,
)

/** The cut of a session whose raster clips (the project switch `cutClipPlane`): the cull, and what straddles the plane
 *  handed to the hardware raster, which cuts it. */
export const DAG_CLIP_PLANE_WGSL = wgslBlock(
  'DAG_CLIP_PLANE_WGSL',
  [DAG_CLIP_PLANE_CULL_WGSL],
  `/** Whether the box \`c\` ± \`e\` of placement \`w\`, in its space, reaches behind the plane: some
 *  corner lies on the wrong side, where the hardware raster has to cut it. */
fn straddlesClipPlane(w:u32,c:vec3f,e:vec3f)->bool{
 if(!clipPlaneOn()){return false;}
 placed(w);
 let p=placedT*cutView.clipPlane;
 return dot(p.xyz,c)-dot(abs(p.xyz),e)+p.w<0.0;
}
`,
)

/** The cut of a session whose raster does not clip: the same cull, nothing handed to the hardware raster for the plane —
 *  it would cut nothing there —, so what crosses the plane is drawn whole, its part behind it included. */
export const DAG_CULL_PLANE_WGSL = wgslBlock(
  'DAG_CULL_PLANE_WGSL',
  [DAG_CLIP_PLANE_CULL_WGSL],
  `fn straddlesClipPlane(w:u32,c:vec3f,e:vec3f)->bool{return false;}
`,
)

/** What a descent over views that carry no plane answers (the shadow maps', the surface atlas's imprints':
 *  `noGatesWgsl.ts`): nothing behind it. A program lists one of this, `DAG_CLIP_PLANE_WGSL` and `DAG_CULL_PLANE_WGSL`. */
export const DAG_NO_CLIP_PLANE_WGSL = wgslBlock(
  'DAG_NO_CLIP_PLANE_WGSL',
  [],
  `fn outsideClipPlane(w:u32,lo:vec3f,hi:vec3f)->bool{return false;}
fn outsideGroupClipPlane(t:u32,lo:vec3f,hi:vec3f)->bool{return false;}
fn straddlesClipPlane(w:u32,c:vec3f,e:vec3f)->bool{return false;}
`,
)
