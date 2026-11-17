/**
 * THE RASTER'S LISTS (`renderPass.ts`): their growth — the engine's one rule (`sizedBuffer`). Their
 * sizes for a frame and the bytes their growth asks of the device ledger are read where they take no
 * pass (`../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts`).
 */
import { sizedBuffer } from '../../../../gpu/core/sizedBuffer.ts'
import { PAGED_SHADOW_RENDER_RECORD_BYTES } from '../../../../lighting/shadows/pagedShadow/constants.ts'
import {
  LIST_FLOOR,
  type PagedShadowListName,
  type PagedShadowListSizes,
} from '../../../../lighting/shadows/pagedShadow/bytes/renderBytes.ts'
import type { PagedShadowRenderContext } from './renderPipes.ts'

/** The records the held list of `ctx` holds: what a frame keeps when the room refuses its growth. */
export const heldRecords = (ctx: Pick<PagedShadowRenderContext, 'buffers'>) =>
  Math.floor((ctx.buffers.records?.size ?? 0) / PAGED_SHADOW_RENDER_RECORD_BYTES)

/** Usage of the lists the kernels fill: the counters are copied out. */
export const STORAGE = () =>
  GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
const STORAGE_LISTS: readonly PagedShadowListName[] = [
  'views',
  'lights',
  'candidates',
  'counts',
  'records',
  'sorted',
]

/** The lists of `ctx` under `label`, grown to `sizes`: the context's own buffers, every one made,
 *  returned. A frame allocates nothing past them. */
export function pagedShadowEnsureLists(
  ctx: PagedShadowRenderContext,
  label: string,
  sizes: PagedShadowListSizes,
) {
  ensureList(ctx, label, sizes, 'params', GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
  for (let k = 0; k < STORAGE_LISTS.length; k++)
    ensureList(ctx, label, sizes, STORAGE_LISTS[k]!, STORAGE())
  ensureList(ctx, label, sizes, 'args', STORAGE() | GPUBufferUsage.INDIRECT)
  return ctx.buffers as Record<PagedShadowListName, GPUBuffer>
}

/** List `name` of `ctx` grown to its size in `sizes` (`sizedBuffer`): its label made only for a
 *  buffer made anew. */
function ensureList(
  ctx: PagedShadowRenderContext,
  label: string,
  sizes: PagedShadowListSizes,
  name: PagedShadowListName,
  usage: GPUBufferUsageFlags,
) {
  const bytes = Math.max(sizes[name], LIST_FLOOR),
    held = ctx.buffers[name]
  if (held && held.size >= bytes) return
  ctx.buffers[name] = sizedBuffer(ctx.device, held, bytes, usage, `${label}.${name}`)
}
