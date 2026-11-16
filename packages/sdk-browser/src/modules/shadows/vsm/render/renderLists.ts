/**
 * THE RASTER'S LISTS (`renderPass.ts`): their growth — the engine's one rule (`sizedBuffer`). Their
 * sizes for a frame and the bytes their growth asks of the device ledger are read where they take no
 * pass (`../../../../lighting/shadows/vsm/bytes/renderBytes.ts`).
 */
import { sizedBuffer } from '../../../../gpu/core/sizedBuffer.ts'
import { VSM_RENDER_RECORD_BYTES } from '../../../../lighting/shadows/vsm/constants.ts'
import {
  LIST_FLOOR,
  type VsmListName,
  type VsmListSizes,
} from '../../../../lighting/shadows/vsm/bytes/renderBytes.ts'
import type { VsmRenderContext } from './renderPipes.ts'

/** The records the held list of `ctx` holds: what a frame keeps when the room refuses its growth. */
export const heldRecords = (ctx: Pick<VsmRenderContext, 'buffers'>) =>
  Math.floor((ctx.buffers.records?.size ?? 0) / VSM_RENDER_RECORD_BYTES)

/** Usage of the lists the kernels fill: the counters are copied out. */
export const STORAGE = () =>
  GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
const STORAGE_LISTS: readonly VsmListName[] = [
  'views',
  'lights',
  'candidates',
  'counts',
  'records',
  'sorted',
]

/** The lists of `ctx` under `label`, grown to `sizes`: the context's own buffers, every one made,
 *  returned. A frame allocates nothing past them. */
export function vsmEnsureLists(ctx: VsmRenderContext, label: string, sizes: VsmListSizes) {
  ensureList(ctx, label, sizes, 'params', GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST)
  for (let k = 0; k < STORAGE_LISTS.length; k++)
    ensureList(ctx, label, sizes, STORAGE_LISTS[k]!, STORAGE())
  ensureList(ctx, label, sizes, 'args', STORAGE() | GPUBufferUsage.INDIRECT)
  return ctx.buffers as Record<VsmListName, GPUBuffer>
}

/** List `name` of `ctx` grown to its size in `sizes` (`sizedBuffer`): its label made only for a
 *  buffer made anew. */
function ensureList(
  ctx: VsmRenderContext,
  label: string,
  sizes: VsmListSizes,
  name: VsmListName,
  usage: GPUBufferUsageFlags,
) {
  const bytes = Math.max(sizes[name], LIST_FLOOR),
    held = ctx.buffers[name]
  if (held && held.size >= bytes) return
  ctx.buffers[name] = sizedBuffer(ctx.device, held, bytes, usage, `${label}.${name}`)
}
