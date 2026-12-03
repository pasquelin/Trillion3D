/**
 * THE RASTER'S VIEWS, LISTED ON THE GPU (`renderEncode.ts`, each view pass): a thread a light, which
 * lists its maps' mip views where a layer's stale rect is not empty (`pagedShadowRenderMapMips`), in the order
 * of the maps then their mips, a map's contiguous. A map with a view is a group, in the first
 * `params.viewCount` places of `views`: its run's start and length, its id, the stale layers of its views together
 * (`PAGED_SHADOW_RENDER_VIEW_LAYERS_MASK`) and its light's channels (`PAGED_SHADOW_RENDER_VIEW_CHANNELS_SHIFT`). The runs lie after the groups, a view four words: the map, the mip,
 * its stale layers (bit 0 the dynamic layer's, bit 1 the static's), the bits of its level of detail's
 * scale. The counters' `PAGED_SHADOW_RENDER_COUNT_VIEWS` and `_RUNS` words count the groups and the views.
 *
 * Group 0: `PAGED_SHADOW_RENDER_VIEWS_SPECS`; group 1: 0 params (uniform, dynamic), 1 views (rw),
 * 2 counters (rw atomic), 3 lights (read).
 */
import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../../../math/src/wgsl/decl.ts'
import { FLAT_INDEX_WGSL, WORKGROUP_THREADS_WGSL } from '../../../../gpu/dispatch/grid.ts'
import {
  PAGED_SHADOW_CONSTANTS_WGSL,
  PAGED_SHADOW_STALE_RECT_INDEX_WGSL,
} from '../../../../lighting/shadows/pagedShadow/constants.ts'
import {
  type PagedShadowBindingSpec,
  pagedShadowBindingsWgsl,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import { PAGED_SHADOW_VIEW_LENS_WGSL } from '../invalidation/boxCullWgsl.ts'
import { PAGED_SHADOW_RENDER_PARAMS_WGSL } from './renderParamsWgsl.ts'

/** Group 0 of `pagedShadowRenderViews`: the frame's uniforms, stale rects and records. */
export const PAGED_SHADOW_RENDER_VIEWS_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 0 },
  { resource: 'staleRects', binding: 1 },
  { resource: 'projectionData', binding: 2 },
]

/** The mips the raster draws of a map and the stale rects that say which have a page to draw: the
 *  views' kernel's (\`pagedShadowRenderViews\`) and the shadow views' descent's (\`pagedShadowRenderMapMips\`,
 *  \`../traversal/traversalWgsl.ts\`). */
export const PAGED_SHADOW_RENDER_MAP_VIEW_WGSL = wgslBlock(
  'PAGED_SHADOW_RENDER_MAP_VIEW_WGSL',
  [PAGED_SHADOW_CONSTANTS_WGSL, PAGED_SHADOW_STALE_RECT_INDEX_WGSL],
  `/** The layers of map \`id\`'s mip \`m\` that have a page to draw, a bit each (0 the dynamic layer's, 1 the
 *  static layer's): the layer's stale rect is not empty. */
fn pagedShadowRenderMipLayers(id:u32,m:u32)->u32{
 let dynamicRect=pagedShadowStaleRects[pagedShadowStaleRectIndex(id,m,false)];
 let staticRect=pagedShadowStaleRects[pagedShadowStaleRectIndex(id,m,true)];
 return select(0u,1u,all(dynamicRect.xy<=dynamicRect.zw))|select(0u,2u,all(staticRect.xy<=staticRect.zw));
}
/** The mips the raster draws of map \`id\` (\`pagedShadowMapViewMips\`): one for a clipmap level, every mip from
 *  its finest for a local map. */
fn pagedShadowRenderMapMipsEnd(id:u32)->u32{
 return select(PAGED_SHADOW_MIPS,1u,pagedShadowProjectionData[id].lightKind==LIGHT_KIND_DIRECTIONAL);
}
/** The mips of map \`id\` with a page to draw in a layer at least, a bit each (bit \`m\`): the views the
 *  shadow views' descent lists of it. */
fn pagedShadowRenderMapMips(id:u32)->u32{
 var bits=0u;
 for(var m=pagedShadowProjectionData[id].finestMip;m<pagedShadowRenderMapMipsEnd(id);m++){
  if(pagedShadowRenderMipLayers(id,m)!=0u){bits|=1u<<m;}
 }
 return bits;
}
`,
)

export const pagedShadowRenderViewsWgsl = (layout: PagedShadowLayout) =>
  wgslProgram(
    /* wgsl */ `
@group(1) @binding(0) var<uniform> params:PagedShadowRenderParams;
@group(1) @binding(1) var<storage,read_write> views:array<vec4u>;
@group(1) @binding(2) var<storage,read_write> counts:array<atomic<u32>>;
@group(1) @binding(3) var<storage,read> lights:array<vec4u>;
@compute @workgroup_size(WORKGROUP_THREADS) fn pagedShadowRenderViews(@builtin(workgroup_id) wid:vec3u,@builtin(num_workgroups) nwg:vec3u,@builtin(local_invocation_index) lane:u32){
 let rank=flatIndex(wid,nwg,1u)*WORKGROUP_THREADS+lane;
 if(rank>=params.lightCount){return;}
 let light=lights[rank];
 if(light.x<params.viewFirst||light.x>=params.viewFirst+params.viewCount){return;}
 let end=min(light.x+light.y,pagedShadow.mapCount);
 var listed=0u;
 for(var id=light.x;id<end;id++){listed+=countOneBits(pagedShadowRenderMapMips(id));}
 if(listed==0u){return;}
 var at=atomicAdd(&counts[PAGED_SHADOW_RENDER_COUNT_RUNS],listed);
 for(var id=light.x;id<end;id++){
  var mips=pagedShadowRenderMapMips(id);
  if(mips==0u){continue;}
  let group=atomicAdd(&counts[PAGED_SHADOW_RENDER_COUNT_VIEWS],1u);
  let start=at;
  var layersOfMap=0u;
  while(mips!=0u){
   let m=firstTrailingBit(mips);
   mips&=mips-1u;
   let focal=pagedShadowViewLens(pagedShadowProjectionData[id].lightViewToClip,m).focal;
   let layers=pagedShadowRenderMipLayers(id,m);
   layersOfMap|=layers;
   views[params.viewCount+at]=vec4u(id,m,layers,bitcast<u32>(focal));
   at++;
  }
  views[group]=vec4u(start,at-start,id,layersOfMap|(light.z<<PAGED_SHADOW_RENDER_VIEW_CHANNELS_SHIFT));
 }
}
`,
    [
      PAGED_SHADOW_RENDER_MAP_VIEW_WGSL,
      PAGED_SHADOW_VIEW_LENS_WGSL,
      pagedShadowBindingsWgsl(0, PAGED_SHADOW_RENDER_VIEWS_SPECS, layout),
      PAGED_SHADOW_RENDER_PARAMS_WGSL,
      FLAT_INDEX_WGSL,
      WORKGROUP_THREADS_WGSL,
    ],
  )
