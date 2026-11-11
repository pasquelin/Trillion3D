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
 * Listed by the programs of a session that draws copies alone (`WebgpuVisState.drawsCopies`): the
 * camera's cut (`drawDistanceWgsl.ts`) and the sun's casters
 * (`../../../lighting/shadows/vsm/render/renderCandidatesWgsl.ts`), which bind the placements' records
 * at `group`, `binding`; a session that draws none runs their texts as they were. The scene trace
 * reads the same words from its own table (`../../../lighting/rays/sceneTrace/sceneCullWgsl.ts`).
 */
export const copyRecordsWgsl = (group: number, binding: number) =>
  wgslBlock(
    `copyRecords(${group}, ${binding})`,
    [],
    `${PLACEMENT_INFO.wgsl}
@group(${group}) @binding(${binding}) var<storage,read> copyRecords:array<PlacementInfo>;
/** The point placement \`w\` is culled at by its draw distance when it is a copy that fades: the centre
 *  of its whole copy in its primitive's space, and a fourth component of 1; all zero for any other
 *  placement or one past the records, which is culled where it was. */
fn copyCullPoint(w:u32)->vec4f{
 if(w>=arrayLength(&copyRecords)){return vec4f(0.0);}
 let record=copyRecords[w];
 return select(vec4f(0.0),vec4f(record.wpoCentre,1.0),(record.customDepth>>${PLACEMENT_FADE_SHIFT}u)!=0u);
}`,
  )
