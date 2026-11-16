/**
 * THE PAGE MARKS FROM THE FROXELS (`pagedShadowMarkPagesFromFroxels`), in place of the marks from the pixels
 * (`../../../../lighting/shadows/pagedShadow/markingWgsl.ts`) where the view asks them (`shadowMarkPagesUseFroxels`): a thread a froxel of the
 * list the build made (`froxelBuildWgsl.ts`), 64 a group, over the indirect arguments the count sized.
 * It marks, as the reference's froxel marking does:
 * - in each sun's clipmap, the level its centre's distance asks (the level of the pixel marks, the depth of
 *   field's bias added), every page the froxel's box overlaps there: the box carried to the map's
 *   clip space (`pagedShadowBoxInView`, as an instance is invalidated) and its rect of pixels (`pagedShadowRectPixels`)
 *   taken to pages; a map that uses the receiver cover has the cells of the rect marked in it;
 * - in each local light's map of the cell of the light grid it lies in (at the tile's middle pixel and the
 *   centre's depth), the lights it reaches (the light's radius, its cone, a rectangle's front), at the
 *   mip its centre asks (the depth of field's bias added) — the face of a point or rectangle light its
 *   centre lies in —, the pages the box overlaps there. A distant light (a map of one page) is left to the
 *   coarse marking.
 * It culls no pixel that faces away from a light, takes no page dilation, and marks no page for the
 * translucent front layer: the reference's froxel marking replaces the pixel marks of the deferred
 * buffers whole. The froxels of the thin water's surface (the pixels the water drew over,
 * `froxelBuildWgsl.ts`) are marked by the same kernel over a grid of their own, after the scene's, in
 * the suns' clipmaps alone (`PagedShadowFroxelGrid.markLocalLights` off): the water takes no shadow from a
 * local light.
 *
 * Group 0: the paged shadow map tables, as the pixel pass's (`PAGED_SHADOW_PIXELS_SPECS`). Group 1: 0 the grid (uniform), 1
 * the list of froxels (its held count at word 1), 3 the deferred `View`, 4 the lights, 5 the light grid,
 * 6 each light's paged shadow map id, 7 the suns' map ids, 8 the marking parameters.
 */
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { ceilDivWgsl } from '../../../../../../math/src/wgsl/integer.ts'
import { FLAT_INDEX_WGSL } from '../../../../gpu/dispatch/grid.ts'
import { VIEW_WGSL } from '../../../../lighting/deferred/worldAtWgsl.ts'
import { DIRECT_LIGHT_WGSL } from '../../../../lighting/direct/lightWgsl.ts'
import { localLightReaches } from '../../../../lighting/direct/lightReachWgsl.ts'
import { TILE_SLICE_WGSL, pixelCellWgsl } from '../../../../lighting/direct/lightingWgsl.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_HANDLE_WGSL } from '../../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import {
  PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
  PAGED_SHADOW_PROJECTION_DATA_WGSL,
} from '../../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import { pagedShadowBindingsWgsl } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import {
  markedPageFlagsText,
  PAGED_SHADOW_PIXELS_SPECS,
  PAGED_SHADOW_MARKING_PARAMS_WGSL,
  pagedShadowPageMarkingBlock,
} from '../../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import { NO_MIN_LEVEL } from '../../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import { SHADOW_SLICE_WGSL } from '../../../../lighting/direct/shadowSlice.ts'
import { PAGED_SHADOW_BOX_VIEW_WGSL } from '../invalidation/boxCullWgsl.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { FROXEL_LIST_HEADER_WORDS, FROXEL_MARK_GROUP, PAGED_SHADOW_FROXEL_GRID_WGSL } from './froxelGrid.ts'

export const FROXEL_MARK_ENTRY = 'pagedShadowMarkPagesFromFroxels'

const froxelMarkDeclarationsText = /* wgsl */ `@group(1) @binding(0) var<uniform> froxelGrid:PagedShadowFroxelGrid;
@group(1) @binding(1) var<storage,read> froxelList:array<u32>;
@group(1) @binding(3) var<uniform> view:View;
@group(1) @binding(4) var<storage,read> directLights:DirectLights;
// The light grid the marking pruned (\`pagedShadowPruneLightGrid\`), read as the engine's.
@group(1) @binding(5) var<storage,read> tileLights:array<u32>;
@group(1) @binding(6) var<storage,read> pagedShadowLightIds:array<i32>;
@group(1) @binding(7) var<storage,read> pagedShadowDirectionalLightIds:array<u32>;
@group(1) @binding(8) var<uniform> pagedShadowMarking:PagedShadowMarkingParams;
/** The cells of a 4 x 4 sub-mask from \`lo\` to \`hi\` (inclusive), one bit each, row after row. */
fn pagedShadowMakeMask4x4(lo:vec2u,hi:vec2u)->u32{
 let xMask=((1u<<(hi.x-lo.x+1u))-1u)<<lo.x;
 let yMask=((1u<<(hi.y*4u-lo.y*4u+4u))-1u)<<(lo.y*4u);
 return xMask*(0x1111u&yMask);
}
/** The receiver cover of the pages of a rect of pixels (\`pixels\`, inclusive) of map \`handle\`'s mip. */
fn pagedShadowMarkCoverRect(handle:PagedShadowHandle,mip:u32,pixels:vec4u){
 // The rect in the cover's cells (8 x 8 a page) and in its sub-masks (4 x 4 cells, 2 x 2 a page).
 let cells=pixels>>vec4u(PAGED_SHADOW_LOG2_PAGE-PAGED_SHADOW_LOG2_COVER_CELLS);
 let subs=pixels>>vec4u(PAGED_SHADOW_LOG2_PAGE-1u);
 for(var y=subs.y;y<=subs.w;y++){
  for(var x=subs.x;x<=subs.z;x++){
   let sub=vec2u(x,y);
   let lo=clamp(vec2i(cells.xy)-vec2i(sub*4u),vec2i(0),vec2i(3));
   let hi=clamp(vec2i(cells.zw)-vec2i(sub*4u),vec2i(0),vec2i(3));
   let mask=pagedShadowMakeMask4x4(vec2u(lo),vec2u(hi));
   if(mask!=0u){
    let t=pagedShadowTableEntryOf(handle,mip,sub>>vec2u(1u)).tableXY*2u+(sub&vec2u(1u));
    if(pagedShadowCoverInBounds(t,0u)){_=pagedShadowReceiverCoverOr(pagedShadowCoverIndex(t,0u),mask);}
   }
  }
 }
}`

const froxelMarkBoxText = (prefiltered: boolean) => /* wgsl */ `
/** Marks every page of map \`handle\`'s mip that the froxel box (\`box\`, in the view's space) overlaps. */
fn pagedShadowMarkFroxel(handle:PagedShadowHandle,mip:u32,box:PagedShadowFroxelBox,directional:bool){
 let pd=pagedShadowProjectionOf(handle);
 let nearClip=!directional;
 let toClip=pagedShadowShiftedToClip(pd.shiftedToMapUv);
 let toMapShift=pagedShadowSubtractHighLow(pd.originShiftHigh,pd.originShiftLow,pagedShadowMarking.originShiftHigh,pagedShadowMarking.originShiftLow);
 let m=froxelGrid.viewToShifted;
 let centre=(box.hi+box.lo)*0.5;
 let extent=(box.hi-box.lo)*0.5;
 // The box's axes (the view's) and the point it is culled from, in the map's shifted space.
 let axisX=m[0].xyz;let axisY=m[1].xyz;let axisZ=m[2].xyz;
 let point=pagedShadowBoxCullPoint(centre,extent,directional,nearClip);
 let at=vec4f(axisX*point.x+axisY*point.y+axisZ*point.z+m[3].xyz+toMapShift,1.0);
 let cull=pagedShadowBoxInView(toClip*at,toClip*vec4f(axisX,0.0),toClip*vec4f(axisY,0.0),toClip*vec4f(axisZ,0.0),extent,pd.lightViewToClip,directional,nearClip);
 if(!cull.inMapView){return;}
 let dim=i32(PAGED_SHADOW_LEVEL0_TEXELS>>mip);
 let pixels=vec4u(pagedShadowRectPixels(vec4i(0,0,dim,dim),cull));
 let pages=pixels>>vec4u(PAGED_SHADOW_LOG2_PAGE);
 // A page marked from the depth is fine, as one marked from a pixel.
 let flags=${markedPageFlagsText(prefiltered)};
 for(var y=pages.y;y<=pages.w;y++){
  for(var x=pages.x;x<=pages.z;x++){
   pagedShadowRequestPage(pagedShadowTableEntryOf(handle,mip,vec2u(x,y)),flags);
  }
 }
 if(pd.useCover){pagedShadowMarkCoverRect(handle,mip,pixels);}
}
/** A sun's clipmap: the level the froxel's centre asks, the pages its box overlaps there. */
fn pagedShadowMarkClipmapFroxel(handle:PagedShadowHandle,centreShifted:vec3f,box:PagedShadowFroxelBox,extraBias:f32){
 let pd=pagedShadowProjectionOf(handle);
 let mapLevel=max(pd.mapLevel,max(${NO_MIN_LEVEL},pagedShadowMarkedLevel(pd,centreShifted,extraBias)));
 let levelIndex=mapLevel-pd.mapLevel;
 if(levelIndex<pd.levelsLeft){pagedShadowMarkFroxel(pagedShadowHandleOffset(pd.handle,levelIndex),0u,box,true);}
}`

const froxelMarkKernelText = () => /* wgsl */ `
@compute @workgroup_size(${FROXEL_MARK_GROUP})
fn ${FROXEL_MARK_ENTRY}(@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) nwg:vec3u,@builtin(local_invocation_index) lane:u32){
 let index=flatIndex(wid,nwg,1u)*${FROXEL_MARK_GROUP}u+lane;
 if(index>=froxelList[1]){return;}
 let froxel=PagedShadowFroxel(froxelList[${FROXEL_LIST_HEADER_WORDS}u+2u*index],bitcast<i32>(froxelList[${FROXEL_LIST_HEADER_WORDS}u+2u*index+1u]));
 let centre=pagedShadowFroxelCentre(froxel);
 let box=pagedShadowFroxelBounds(froxel);
 let centreShifted=(froxelGrid.viewToShifted*vec4f(centre,1.0)).xyz;
 // Where the depth of field blurs the image the maps are asked at a lower resolution.
 let extraBias=pagedShadowDofResolutionBias(centre.z);
 // Directional lights.
 for(var index=0u;index<pagedShadowMarking.sunMapCount;index++){
  pagedShadowMarkClipmapFroxel(pagedShadowHandleFromId(pagedShadowDirectionalLightIds[index]),centreShifted,box,extraBias);
 }
 // Local lights, but for the water's froxels, over the cell of the light grid the froxel lies in: that of the tile's middle pixel at its depth.
 if(froxelGrid.markLocalLights==0u){return;}
 let middle=vec2f(pagedShadowFroxelTile(froxel)*${8}u+vec2u(${4}u));
 let slice=cellSlice(pixelCell(middle,pagedShadowFroxelDeviceZ(centre.z)));
 for(var k=0u;k<slice.y;k++){
  let lightIndex=listedLight(slice,k);
  // The simple lights follow the scene's in rank and hold no shadow map: none is marked, and a walk of every light ends at the first.
  if(lightIndex>=directLights.count){if(slice.x==TILE_NO_SLICE){break;}continue;}
  let light=directLights.items[lightIndex];
  // The pruned list holds the shadowed lights, those with a map of one page last, and the coarse marking marks their page; a cell without a grid walks every light.
  if(shadowSliceDistant(i32(light.params.y))){if(slice.x==TILE_NO_SLICE){continue;}break;}
  var handle=pagedShadowHandleFromId(bitcast<u32>(pagedShadowLightIds[lightIndex]));
  if(!pagedShadowHandleIsValid(handle)){continue;}
  if(isSun(light)){continue;}
  let lightShifted=(light.positionRange.xyz+pagedShadowMarking.originShiftHigh)+pagedShadowMarking.originShiftLow;
  let d=lightShifted-centreShifted;
  let rect=isRect(light);
  if(!localLightReaches(d,light.positionRange.w,light.directionCone.w,light.directionCone.xyz,rect)){continue;}
  // A point or rectangle light: the face the centre lies in.
  if(!isSpot(light)){handle=pagedShadowHandleOffset(handle,i32(pagedShadowCubeFace(-d)));}
  let pd=pagedShadowProjectionOf(handle);
  pagedShadowMarkFroxel(handle,pagedShadowMarkLocalMipLevel(pd,centreShifted,centre.z,extraBias),box,false);
 }
}`

export const pagedShadowFroxelPageMarkingWgsl = (layout: PagedShadowLayout, throttled = false) =>
  wgslProgram(
    /* wgsl */ `
${froxelMarkDeclarationsText}${froxelMarkBoxText(layout.prefilteredDistant)}${froxelMarkKernelText()}
`,
    [
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_WGSL,
      PAGED_SHADOW_MARKING_PARAMS_WGSL,
      PAGED_SHADOW_FROXEL_GRID_WGSL,
      VIEW_WGSL,
      pagedShadowBindingsWgsl(0, PAGED_SHADOW_PIXELS_SPECS, layout),
      DIRECT_LIGHT_WGSL,
      localLightReaches,
      TILE_SLICE_WGSL,
      pixelCellWgsl(),
      SHADOW_SLICE_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
      pagedShadowPageMarkingBlock(throttled, layout.prefilteredDistant),
      PAGED_SHADOW_BOX_VIEW_WGSL,
      FLAT_INDEX_WGSL,
      ceilDivWgsl,
    ],
  )
