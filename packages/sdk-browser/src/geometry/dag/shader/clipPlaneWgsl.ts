import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { boxBehindPlane, boxPlaneDistance } from '../../../../../math/src/wgsl/geometry.ts'
import { wgslF32 } from '../../../../../math/src/wgsl/number.ts'
import { NODE_KIND } from '../nodeLayout.ts'

/**
 * THE VIEW'S CLIP PLANE: a view that has one (`Camera.clipPlane`,
 * `../../../../../sdk-core/src/contracts/viewOptions.ts`; a planar mirror's view has its mirror's) draws only the side
 * its normal points to. The cut culls, at every level and whatever the project switch, what lies wholly behind it — in
 * a planar mirror's view (`CLIP_PLANE_RESTING`) what rests on it too, within `CLIP_PLANE_REST_METRES`; elsewhere a face
 * lying on it, a section's, is drawn —: the objects whose root box does (`outsideClipPlane`, `testRoot`), the groups
 * of the placement tree (`outsideGroupClipPlane`, `testCell`), the nodes (`testNode`) and the clusters (`dagWanted`).
 * What straddles the plane is kept: where the view's raster cuts at its plane — the project switch `cutClipPlane`, or
 * a planar mirror's view (`CLIP_PLANE_RASTER`) —, it is handed to the hardware raster, which cuts it
 * (`straddlesClipPlane`, which `needsClipping` of `visibleWgsl.ts` asks); elsewhere it is drawn whole, its part behind
 * the plane included. The two flags are the view's own word (`cutView.clipFlags`), apart from the culls turned off.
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
 * @internal Read by the plane's tests beside its kernel.
 * How far above a planar mirror's plane a box may reach and still be culled with what lies behind it: one millimetre. A slab
 * whose top IS the plane — the floor or the water body under a planar mirror — reaches exactly 0, and a hair either way
 * once its corners are rounded to single precision in the render frame (about 0.1 mm at a kilometre from the eye); its
 * underside would otherwise fill the mirrored image. What lies within a millimetre of the plane is in it: the mirror
 * shows it on itself, at no depth, never as an object of the reflection.
 */
export const CLIP_PLANE_REST_METRES = 1e-3

/** The cut's plane, one text for every view and every world: the cull of what lies wholly behind it — or rests on it
 *  within `CLIP_PLANE_REST_METRES` in a planar mirror's view (`CLIP_PLANE_RESTING`) — at every level, and what
 *  straddles the plane handed to the hardware raster, which cuts it, where the view's raster cuts at its plane
 *  (`CLIP_PLANE_RASTER`: the project switch, or a planar mirror's view, `viewClipFlags`); elsewhere what crosses the
 *  plane is drawn whole. */
export const DAG_CLIP_PLANE_WGSL = wgslBlock(
  'DAG_CLIP_PLANE_WGSL',
  [boxPlaneDistance, boxBehindPlane],
  `const CLIP_PLANE_REST:f32=${wgslF32(CLIP_PLANE_REST_METRES)};
/** Whether the view has a plane the cut tests: the host left the cull on, and the plane is none
 *  when its normal is zero. */
fn clipPlaneOn()->bool{
 if(cullOff(CULL_CLIP_PLANE_OFF)){return false;}
 return any(cutView.clipPlane.xyz!=vec3f(0.0));
}
/** Whether the box \`lo\`–\`hi\` is culled by \`plane\`: wholly behind it; in a planar mirror's view
 *  (\`CLIP_PLANE_RESTING\`), reaching no further past it than \`CLIP_PLANE_REST\` too, resting on it. A NaN never culls. */
fn restsBehindPlane(plane:vec4f,lo:vec3f,hi:vec3f)->bool{
 if((cutView.clipFlags&CLIP_PLANE_RESTING)==0u){return boxBehindPlane(plane,lo,hi);}
 return boxPlaneDistance(plane,lo,hi)<=CLIP_PLANE_REST;
}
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
/** Whether the box \`c\` ± \`e\` of placement \`w\`, in its space, reaches behind the plane of a view whose raster
 *  cuts at it: some corner lies on the wrong side, where the hardware raster has to cut it. */
fn straddlesClipPlane(w:u32,c:vec3f,e:vec3f)->bool{
 if(!clipPlaneOn()||(cutView.clipFlags&CLIP_PLANE_RASTER)==0u){return false;}
 placed(w);
 let p=placedT*cutView.clipPlane;
 return dot(p.xyz,c)-dot(abs(p.xyz),e)+p.w<0.0;
}
`,
)

/** What a descent over views that carry no plane answers (the shadow maps', the surface atlas's imprints':
 *  `noGatesWgsl.ts`): nothing behind it. A program lists this or `DAG_CLIP_PLANE_WGSL`, never both. */
export const DAG_NO_CLIP_PLANE_WGSL = wgslBlock(
  'DAG_NO_CLIP_PLANE_WGSL',
  [],
  `fn outsideClipPlane(w:u32,lo:vec3f,hi:vec3f)->bool{return false;}
fn outsideGroupClipPlane(t:u32,lo:vec3f,hi:vec3f)->bool{return false;}
fn straddlesClipPlane(w:u32,c:vec3f,e:vec3f)->bool{return false;}
`,
)
