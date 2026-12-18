/**
 * THE COPIES BETWEEN THE ATLAS AND THE POOL (`shadowVirtualEnable` off). The pool keeps the pages from one image to the next (the page management cleared the pages to draw, and
 * initialised them from the static layer where it is cached), so it is the cache of the classic maps: a tile of the atlas is first filled from it, the casters are drawn over, and the
 * tile goes back to it.
 *
 * - IN, `pagedShadowAtlasCopyVs` / `pagedShadowAtlasCopyFs`: a triangle over a tile (a viewport and a scissor on it, the map's id the first instance) whose fragment writes the depth the pool holds at the
 *   tile's texel, through the page table; a page that is not one to draw at the tile's mip leaves the texel at the clear value. `ATLAS_STATIC` picks the pool's slice: the dynamic one or
 *   the static one.
 * - OUT, `pagedShadowAtlasCopyOut`: a row of groups a map, the threads of a group walking the tile's texels; each layer's depth joins the pool's slice by the same atomic maximum the raster uses,
 *   so what the voxel rows wrote to the pool meanwhile is kept. `ATLAS_LAYERS`: the layers an atlas has (the static one when 2); the texture holds them atlas after atlas.
 */
import { wgslFn } from '../../../../../../math/src/wgsl/decl.ts'
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { FULLSCREEN_XY } from '../../../../gpu/shader/fullscreenTriangle.ts'
import { PAGED_SHADOW_CONSTANTS_WGSL } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import {
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_PAGE_LOOKUP_WGSL,
  PAGED_SHADOW_TABLE_ORIGIN_WGSL,
} from '../../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import { PAGED_SHADOW_PROJECTION_DATA_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import {
  pagedShadowBindingsWgsl,
  type PagedShadowBindingSpec,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import { atlasTileWgsl } from './atlasTileWgsl.ts'

/** The groups of a copy: the atlas buffer at `ATLAS_COPY_ATLAS_BINDING`, the paged shadow map tables at group 0 and the depth texture (out) at group 1. */
export const ATLAS_COPY_ATLAS_BINDING = 0
/** The threads a group of the copy out has, and the groups across a map's row. */
const ATLAS_COPY_THREADS = 64
export const ATLAS_COPY_GROUPS_ACROSS = 64

/** The paged shadow map tables a copy reads (and in the out, the pool it joins to). */
export const atlasCopySpecs = (
  poolAccess: 'read' | 'atomic',
): readonly PagedShadowBindingSpec[] => [
  { resource: 'uniforms', binding: 1 },
  { resource: 'projectionData', binding: 2 },
  { resource: 'pageTable', binding: 3 },
  { resource: 'pagePool', binding: 4, access: poolAccess },
]

/** The pool texel a tile texel `rel` of map `map` is at, through the page table: none (false) past the map or on a page that is not one to draw at the tile's mip. */
const pagedShadowAtlasPoolTexel = wgslFn(
  'pagedShadowAtlasPoolTexel',
  [],
  `fn pagedShadowAtlasPoolTexel(map:u32,tile:PagedShadowAtlasTile,rel:vec2u,texel:ptr<function,vec2u>)->bool{
 let at=tile.mapCorner+rel;
 if(any(at>=vec2u(pagedShadowTexelsAtLevel(tile.mip)))){return false;}
 let entry=pagedShadowUnpackTableEntry(pagedShadowTableWord(pagedShadowTableEntryOf(pagedShadowHandleFromId(map),tile.mip,at>>vec2u(PAGED_SHADOW_LOG2_PAGE))));
 if(!entry.thisLevelDrawable){return false;}
 *texel=entry.physicalAddress*PAGED_SHADOW_PAGE_TEXELS+(at&vec2u(PAGED_SHADOW_PAGE_TEXEL_MASK));
 return true;
}`,
)

const copyDeps = (layout: PagedShadowLayout, access: 'read' | 'atomic') => [
  PAGED_SHADOW_CONSTANTS_WGSL,
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_TABLE_ORIGIN_WGSL,
  PAGED_SHADOW_PAGE_LOOKUP_WGSL,
  PAGED_SHADOW_PROJECTION_DATA_WGSL,
  pagedShadowBindingsWgsl(0, atlasCopySpecs(access), layout),
  atlasTileWgsl(0, ATLAS_COPY_ATLAS_BINDING),
  pagedShadowAtlasPoolTexel,
]

/** The copy in (entries `pagedShadowAtlasCopyVs`, `pagedShadowAtlasCopyFs`). */
export const pagedShadowAtlasCopyInWgsl = (layout: PagedShadowLayout) =>
  wgslProgram(
    /* wgsl */ `
override ATLAS_STATIC:u32=0u;
struct PagedShadowAtlasCopyOut{@builtin(position) position:vec4f,@location(0) @interpolate(flat) map:u32,}
struct PagedShadowAtlasCopyDepth{@builtin(frag_depth) depth:f32,}
@vertex fn pagedShadowAtlasCopyVs(@builtin(vertex_index) i:u32,@builtin(instance_index) map:u32)->PagedShadowAtlasCopyOut{
 var out:PagedShadowAtlasCopyOut;
 out.position=vec4f(${FULLSCREEN_XY},0.0,1.0);
 out.map=map;
 return out;
}
@fragment fn pagedShadowAtlasCopyFs(in:PagedShadowAtlasCopyOut)->PagedShadowAtlasCopyDepth{
 let tile=pagedShadowAtlasTileOf(in.map);
 var texel:vec2u;
 if(!tile.valid||!pagedShadowAtlasPoolTexel(in.map,tile,vec2u(in.position.xy)-tile.corner,&texel)){discard;}
 var out:PagedShadowAtlasCopyDepth;
 out.depth=bitcast<f32>(pagedShadowPoolLoad(texel,select(0u,pagedShadow.staticSlice,ATLAS_STATIC!=0u)));
 return out;
}`,
    copyDeps(layout, 'read'),
  )

/** The copy out (entry `pagedShadowAtlasCopyOut`). */
export const pagedShadowAtlasCopyOutWgsl = (layout: PagedShadowLayout) =>
  wgslProgram(
    /* wgsl */ `
override ATLAS_LAYERS:u32=1u;
@group(1) @binding(0) var pagedShadowAtlasDepth:texture_depth_2d_array;
@compute @workgroup_size(${ATLAS_COPY_THREADS}) fn pagedShadowAtlasCopyOut(@builtin(global_invocation_id) id:vec3u){
 let tile=pagedShadowAtlasTileOf(id.y);
 if(!tile.valid){return;}
 for(var k=id.x;k<tile.side*tile.side;k+=${ATLAS_COPY_GROUPS_ACROSS * ATLAS_COPY_THREADS}u){
  let rel=vec2u(k%tile.side,k/tile.side);
  var texel:vec2u;
  if(!pagedShadowAtlasPoolTexel(id.y,tile,rel,&texel)){continue;}
  for(var layer=0u;layer<ATLAS_LAYERS;layer++){
   let depth=textureLoad(pagedShadowAtlasDepth,vec2i(tile.corner+rel),i32(tile.page*ATLAS_LAYERS+layer),0);
   if(depth>0.0){pagedShadowPoolAtomicMax(texel,select(0u,pagedShadow.staticSlice,layer!=0u),bitcast<u32>(depth));}
  }
 }
}`,
    copyDeps(layout, 'atomic'),
  )
