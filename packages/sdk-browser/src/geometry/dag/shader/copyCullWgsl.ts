import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { PLACEMENT_FADE_SHIFT, PLACEMENT_INFO } from '../info/placementInfoLayout.ts'

/**
 * THE POINT A COPY IS CULLED AT: a copy of a model's instances that fades (`perInstanceFadeAmount`,
 * its fade group in its placement's record, `PlacementInfo.customDepth` from `PLACEMENT_FADE_SHIFT`)
 * is drawn within its draw distance measured to the centre of the whole copy — every mesh of it, a
 * tree's trunk and crown, at one point (`PlacementInfo.wpoCentre`, `PlacementRows.instanceData`) —,
 * the point its fade is measured to: the reference culls an instance as a whole, at its bounds'
 * centre (`FInstanceCullingContext`, the instance's `LocalBoundsCenter` against its draw distance).
 * Fade and cull share one point and one band (`instanceStartCullDistance` to `maxDrawDistance`, both
 * at the view distance's scale), so no mesh of a copy goes before another, nor before it faded.
 *
 * Listed by the programs of a session that draws copies that fade alone (`WebgpuVisState.fadesCopies`):
 * the camera's cut (`drawDistanceWgsl.ts`), the sun's casters
 * (`../../../lighting/shadows/vsm/render/renderCandidatesWgsl.ts`) and the placement tree's leaves
 * (`../../../placement/tree/treeLeavesWgsl.ts`), which bind the placements' records at `group`,
 * `binding`; a session that draws none runs their texts as they were. The leaves hold the point in
 * the leaf's box, so a group of the tree holds every point its placements are culled at, as the
 * reference's chunk holds its instances' bounds: the group's test by its farthest distance stands. The
 * scene trace reads the same words from its own table (`../../../lighting/rays/sceneTrace/sceneCullWgsl.ts`).
 */
export const copyRecordsWgsl = (group: number, binding: number) =>
  wgslBlock(
    `copyRecords(${group}, ${binding})`,
    [],
    `${PLACEMENT_INFO.wgsl}
@group(${group}) @binding(${binding}) var<storage,read> copyRecords:array<PlacementInfo>;
/** The point placement \`w\` is culled at by its draw distance when it is a copy that fades: the centre
 *  of its whole copy in its primitive's space, and a fourth component of 1; all zero for any other
 *  placement or one past the records, which is culled where it was. Its centre read only then. */
fn copyCullPoint(w:u32)->vec4f{
 if(w>=arrayLength(&copyRecords)||(copyRecords[w].customDepth>>${PLACEMENT_FADE_SHIFT}u)==0u){return vec4f(0.0);}
 return vec4f(copyRecords[w].wpoCentre,1.0);
}
/** Where placement \`w\`, at the pose \`pose\` from the eye, is culled by its draw distance: its whole
 *  copy's centre carried by the pose for a copy that fades (\`copyCullPoint\`), \`fallback\` for any
 *  other placement. */
fn copyCullCentre(w:u32,pose:mat4x4f,fallback:vec3f)->vec3f{
 let copy=copyCullPoint(w);
 return select(fallback,(pose*vec4f(copy.xyz,1.0)).xyz,copy.w!=0.0);
}`,
  )
