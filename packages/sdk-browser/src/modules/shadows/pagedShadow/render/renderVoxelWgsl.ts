import { PAGED_SHADOW_CASTER_PROJECTION_WGSL } from './renderCasterWgsl.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { PAGE_BINDING, PAGE_INFO_WGSL } from '../../../../visibility/shader/pageWgsl.ts'
import { VIS_BINDINGS } from '../../../../gpu/bind/bindLayout.ts'
import { VOXEL_HIT_WGSL } from '../../../../visibility/shader/voxelHitWgsl.ts'
import { VOXEL_BRICK_CORNERS } from '../../../../../../sdk-core/src/page/voxelPage.ts'
import { DRAW_BIAS_WGSL } from '../../classic/atlas/atlasTileWgsl.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import { PAGED_SHADOW_PROJECTION_DATA_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import { pagedShadowBindingsWgsl } from '../../../../lighting/shadows/pagedShadow/resources.ts'
import {
  PAGED_SHADOW_RENDER_JOIN_WGSL,
  PAGED_SHADOW_RENDER_OUT_WGSL,
  pagedShadowRenderCountWgsl,
  pagedShadowRenderFragmentSpecs,
  PAGED_SHADOW_RENDER_RASTER_SHARED_SPECS,
  PAGED_SHADOW_RENDER_RASTER_VERTEX_SPECS,
} from './renderRasterWgsl.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { NO_WPO, type WpoSet } from '../../../../materials/graph/wpoProgram.ts'
import { materialTableWgsl } from '../../../../materials/table/materialWgsl.ts'
import { wpoGraphWgsl } from '../../../../visibility/shader/wpoGraphWgsl.ts'

const voxelVertex = (wpo: WpoSet) => /* wgsl */ `${PAGE_BINDING.indices}
${PAGE_BINDING.positions}
${PAGE_BINDING.pages}
@group(0) @binding(${VIS_BINDINGS.uv}) var<storage, read> uvs:array<f32>;
@group(1) @binding(0) var<storage,read> pagedShadowRenderRecords:array<vec4u>;
/** The corners a record of this pipeline's voxel tier draws (\`pagedShadowRenderTierCorners\`). */
override PAGED_SHADOW_RENDER_CORNERS:u32=768u;
struct PagedShadowVoxelOut{
 @builtin(position) position:vec4f,
 /** The window (\`pagedShadowRenderWindowOf\`). */
 @location(0) @interpolate(flat) window:vec3u,
 /** The light's ray through the box point (\`voxelRay\`). */
 @location(1) start:vec3f,
 @location(2) dir:vec3f,
 @location(3) depth:vec4f,
 @location(4) @interpolate(flat) cells:vec3u,
 /** The depth bias of the box's face, times the depth the map spans per unit of distance (pagedShadowDrawDepthPerDistance): zero where the map has none. */
 @location(5) @interpolate(flat) bias:f32,
}
@vertex fn pagedShadowRenderVs(@builtin(vertex_index) vertexIndex:u32)->PagedShadowVoxelOut{
 let record=pagedShadowRenderRecords[vertexIndex/PAGED_SHADOW_RENDER_CORNERS];
 let recordCorner=vertexIndex%PAGED_SHADOW_RENDER_CORNERS;
 var out:PagedShadowVoxelOut;
 out.window=pagedShadowRenderWindowOf(record);
 let page=pages[record.x];
 if(recordCorner>=page.indexCount){out.position=pagedShadowRenderNan();return out;}
 let raw=pagedShadowProjectionData[pagedShadowRecordMap(record)];
${wpo.programs.length ? ' wpoThreshold=raw.wpoThreshold;\n' : ''} var corner=recordCorner%3u;
 if(corner!=0u&&pagedShadowRecordSwapped(record)){corner=3u-corner;}
 let v=voxelBoxVertex(recordCorner-recordCorner%3u+corner);let brick=v/${VOXEL_BRICK_CORNERS}u;
 let mask=voxelBrickMask(page.pageOffset,brick);let box=voxelMaskBox(mask);
 let o=voxelBoxPoint(box,v);
 let shift=raw.originShiftHigh+raw.originShiftLow;
 let toShifted=mat4x4f(1.0,0.0,0.0,0.0,0.0,1.0,0.0,0.0,0.0,0.0,1.0,0.0,shift.x,shift.y,shift.z,1.0);
 let cells=page.world*voxelCarry(page,brick)*voxelCells(page,brick);
 // The slope term takes the normal of the box face this triangle lies on: an axis of the cells, taken to the world by the cofactor of their matrix.
 let bias=pagedShadowDrawBiasOf(pagedShadowRecordMap(record));
 if(bias.x>0.0){
  let first=recordCorner-recordCorner%3u;
  let p0=voxelBoxPoint(box,voxelBoxVertex(first));
  let face=normalize(cross(voxelBoxPoint(box,voxelBoxVertex(first+1u))-p0,voxelBoxPoint(box,voxelBoxVertex(first+2u))-p0));
  let normal=pagedShadowDrawNormal(cells[0].xyz,cells[1].xyz,cells[2].xyz,face);
  out.bias=pagedShadowDrawDepthPerDistance(raw.lightViewToClip)*pagedShadowDrawLift(bias,normal,raw.lightDirection);
 }
 let shifted=pagedShadowRenderShifted(raw,(cells*vec4f(o,1.0)).xyz);
 let clip=pagedShadowRenderClip(raw,shifted);
 let r=voxelRay(mask,box,o,raw.shiftedToMapUv*toShifted*cells);
 out.start=r.start;out.dir=r.dir;out.depth=r.depth;out.cells=r.cells;
 // Placed on the record's window, as the raster places every corner.
 out.position=pagedShadowRenderRasterPosition(clip,record);
 return out;
}`

const voxelFragment = () => /* wgsl */ `
/** The depth fragment: the first voxel's depth on the light's ray, an atomic max into the pool. */
@fragment fn pagedShadowRenderFs(in:PagedShadowVoxelOut){
 var texel:vec2u;
 if(!pagedShadowRenderPoolTexel(in.window,in.position.xy,&texel)){discard;}
 pagedShadowRenderCount(texel);
 let hit=voxelPixel(in.start,in.dir,in.cells);
 if(!hit.found){discard;}
 // The bias lowers the depth by its per-distance term over the square of the clip w at the hit (as the casters' vertices are lowered, pagedShadowAtlasBiasedClip).
 let w=in.depth.y+hit.t*in.depth.w;
 pagedShadowRenderJoin(in.window,texel,pagedShadowRenderDepth(voxelDepth(in.depth,hit.t)-in.bias/(w*w)));
}`

/**
 * The shadow raster's voxel tiers (`PAGED_SHADOW_RENDER_FAMILY.voxel`), a module of their own beside the
 * raster (`renderRasterWgsl.ts`), whose text the other tiers compile as they did before voxels: the
 * same records, groups and pool, a voxel row's records alone, made the first time a table holds a
 * voxel row (`renderPipes.ts`). Its vertex draws a corner of a brick's box, carried by its joint, on
 * the record's window as the raster places every corner, and hands its pixels
 * the light's ray through it (`voxelRay`, the camera's one sequence); its fragment traces it
 * (`voxelPixel`) and joins the first voxel's depth to the pool, which clamps it to [0,1], or nothing; in a classic frame the depth is lowered by the map's draw bias, the slope
 * term taken from the normal of the box face drawn (`DRAW_BIAS_WGSL`);
 * a sun level's boxes are given the rasterizer at z = w / 2, as the raster's corners are. A
 * voxel row draws one side of its boxes, no cutout, and reads no page in its fragment. With `wpo`, a
 * brick whose surface wires a `worldPositionOffset` is carried by it where the map's level shows the
 * motion (`wpoThreshold`), as the raster moves a vertex.
 */
export const pagedShadowRenderVoxelWgsl = (layout: PagedShadowLayout, wpo: WpoSet = NO_WPO) =>
  wgslProgram(
    /* wgsl */ `
${voxelVertex(wpo)}${voxelFragment()}
`,
    [
      PAGED_SHADOW_RENDER_OUT_WGSL,
      PAGED_SHADOW_RENDER_JOIN_WGSL,
      PAGE_INFO_WGSL,
      PAGED_SHADOW_CASTER_PROJECTION_WGSL,
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_PROJECTION_DATA_WGSL,
      DRAW_BIAS_WGSL,
      pagedShadowBindingsWgsl(1, PAGED_SHADOW_RENDER_RASTER_VERTEX_SPECS, layout),
      pagedShadowRenderCountWgsl(layout),
      pagedShadowBindingsWgsl(1, pagedShadowRenderFragmentSpecs(layout), layout),
      pagedShadowBindingsWgsl(1, PAGED_SHADOW_RENDER_RASTER_SHARED_SPECS, layout),
      VOXEL_HIT_WGSL,
      ...(wpo.programs.length ? [materialTableWgsl(VIS_BINDINGS.material), wpoGraphWgsl(wpo)] : []),
    ],
  )
