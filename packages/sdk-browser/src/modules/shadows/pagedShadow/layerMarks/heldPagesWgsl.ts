import { wgslProgram } from '../../../../../../math/src/wgsl/assemble.ts'
import {
  PAGED_SHADOW_CONSTANTS_WGSL,
  PAGED_SHADOW_GROUP_WIDTH,
} from '../../../../lighting/shadows/pagedShadow/constants.ts'
import type { PagedShadowLayout } from '../../../../lighting/shadows/pagedShadow/layout.ts'
import {
  markedPageFlagsText,
  PAGED_SHADOW_FILL_COVER_WGSL,
  PAGED_SHADOW_MARK_PAGE_ADDRESS_WGSL,
} from '../../../../lighting/shadows/pagedShadow/markingWgsl.ts'
import { PAGED_SHADOW_LAYER_PAGE_WGSL } from '../../../../lighting/shadows/pagedShadow/layerPageWgsl.ts'
import {
  PAGED_SHADOW_HANDLE_WGSL,
  PAGED_SHADOW_PAGE_ADDRESS_WGSL,
  PAGED_SHADOW_TABLE_ORIGIN_WGSL,
} from '../../../../lighting/shadows/pagedShadow/pageTableWgsl.ts'
import { prefilteredDeps } from '../../../../lighting/shadows/pagedShadow/prefilteredWgsl.ts'
import { PAGED_SHADOW_PROJECTION_DATA_READ_WGSL } from '../../../../lighting/shadows/pagedShadow/projection/projectionDataWgsl.ts'
import {
  type PagedShadowComputePipe,
  pagedShadowComputePipe,
} from '../../../../lighting/shadows/pagedShadow/passKit.ts'
import {
  type PagedShadowBindingSpec,
  pagedShadowBindGroupLayoutEntries,
  pagedShadowBindingsWgsl,
} from '../../../../lighting/shadows/pagedShadow/resources.ts'

/** What the hold binds: the pool's pages, read, and the tables it asks them in. */
export const HELD_PAGES_SPECS: readonly PagedShadowBindingSpec[] = [
  { resource: 'uniforms', binding: 0 },
  { resource: 'projectionData', binding: 1 },
  { resource: 'pageRequests', binding: 2, access: 'read_write' },
  { resource: 'receiverCover', binding: 3, access: 'read_write' },
  { resource: 'poolPageInfo', binding: 4 },
]
export const HELD_PAGES_LABEL = 'pagedShadow.holdLayerPages'
/** @internal */
export const HELD_PAGES_ENTRY = 'pagedShadowHoldLayerPages'

/**
 * @internal THE LAYERS' PAGES HELD, a thread a pool page: a page the layers asked in the last image that drew their marks
 * (`PAGED_SHADOW_PAGE_LAYER`, which the keep rule leaves on it) is asked again, at the place the carry gave it in this image's tables. Whole
 * receiver cover: which cells of it the layers stand on is not kept. A page the pool lost is asked by the next marks.
 */
export const pagedShadowHeldPagesWgsl = (layout: PagedShadowLayout) =>
  wgslProgram(
    `@compute @workgroup_size(${PAGED_SHADOW_GROUP_WIDTH}) fn ${HELD_PAGES_ENTRY}(@builtin(global_invocation_id) index:vec3u){
 if(index.x>=pagedShadow.poolPages){return;}
 let info=pagedShadowPoolPageInfo[index.x];
 if((info.flags&PAGED_SHADOW_PAGE_LAYER)==0u){return;}
 let handle=pagedShadowHandleFromId(info.mapId);
 let pd=pagedShadowProjectionOf(handle);
 if(pd.lightUnseen){return;}
 let entryCell=pagedShadowTableEntryOf(handle,info.mipLevel,info.pageAddress);
 pagedShadowRequestPage(entryCell,${markedPageFlagsText(layout.prefilteredDistant)}|PAGED_SHADOW_PAGE_LAYER);
 if(pd.useCover){pagedShadowFillCover(entryCell);}
}`,
    [
      ...prefilteredDeps(layout.prefilteredDistant),
      PAGED_SHADOW_CONSTANTS_WGSL,
      PAGED_SHADOW_LAYER_PAGE_WGSL,
      PAGED_SHADOW_HANDLE_WGSL,
      PAGED_SHADOW_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_TABLE_ORIGIN_WGSL,
      pagedShadowBindingsWgsl(0, HELD_PAGES_SPECS, layout),
      PAGED_SHADOW_PROJECTION_DATA_READ_WGSL,
      PAGED_SHADOW_MARK_PAGE_ADDRESS_WGSL,
      PAGED_SHADOW_FILL_COVER_WGSL,
    ],
  )

const pipes = new WeakMap<GPUDevice, WeakMap<PagedShadowLayout, PagedShadowComputePipe>>()

/** The hold's pipe over the tables of `layout`, made once: compiled with the layers' mark (`layerMarksCompiles`), so that no image asks it. */
export function heldPagesPipe(device: GPUDevice, layout: PagedShadowLayout) {
  let made = pipes.get(device)
  if (!made) pipes.set(device, (made = new WeakMap()))
  let pipe = made.get(layout)
  if (!pipe)
    made.set(
      layout,
      (pipe = pagedShadowComputePipe(
        device,
        HELD_PAGES_LABEL,
        pagedShadowHeldPagesWgsl(layout),
        HELD_PAGES_ENTRY,
        [pagedShadowBindGroupLayoutEntries(HELD_PAGES_SPECS, GPUShaderStage.COMPUTE)],
      )),
    )
  return pipe
}
