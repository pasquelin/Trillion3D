import { sizedBuffer } from '../gpu/core/sizedBuffer.ts'
import { resized } from '../../../math/src/sequence/resized.ts'
import { ROW_WORDS } from '../visibility/types.ts'
import { PAGE_INFO } from '../visibility/pageInfo.ts'
import { BLEND_ITEM_WORDS, ITEM_FLAG_BITS, ITEM_FLAGS_WORD } from '../blend/items.ts'
import type { WebgpuBlendState } from '../blend/state.ts'
import type { SessionDeformation } from './session.ts'

/** The rows of the transparent clusters' results, as the stage reads them, and the words they
 *  were written from; `frame` the image they were last deformed for. */
export type DeformedEntries = {
  buffer?: GPUBuffer
  words: Uint32Array<ArrayBuffer>
  count: number
  frame: number
}

export const createDeformedEntries = (): DeformedEntries => ({
  words: new Uint32Array(new ArrayBuffer(0)),
  count: 0,
  frame: -1,
})

/**
 * THE TRANSPARENT CLUSTERS' RESULTS. A blended cluster claims no row of the visible list, so no
 * decode lists it (`../visibility/decode/decodeWgsl.ts`); its vertex stage reads its results all the
 * same (`../blend/vertexWgsl.ts`). These rows are what the stage needs of it, the words the vertex
 * stage builds its page from: one row an entry of `held` whose span names results of its own — a
 * float-pool block is deformed by its own rows, `pooledRows.ts`, and its span counts no vertex — in
 * the order of the items. Returns false while the items' records are not written.
 */
export function writeDeformedEntries(
  held: DeformedEntries,
  { table, blendGpu, itemInts }: Pick<WebgpuBlendState, 'table' | 'blendGpu' | 'itemInts'>,
  session: Pick<SessionDeformation, 'wordOfWorld'>,
) {
  if (!table || !itemInts) return false
  const { spans, pageOfEntry, itemRanges } = table
  const at = PAGE_INFO.at
  held.count = 0
  blendGpu.forEach((item, rank) => {
    if (item.pagedIndex === undefined) return
    const first = itemRanges[item.pagedIndex * 2],
      end = first + itemRanges[item.pagedIndex * 2 + 1],
      flags = itemInts[rank * BLEND_ITEM_WORDS + ITEM_FLAGS_WORD] & ITEM_FLAG_BITS,
      deform = session.wordOfWorld(item.matrix)
    for (let entry = first; entry < end; entry++) {
      const span = entry * 4
      if (!spans[span + 1] || !spans[span + 2] || !spans[span + 3]) continue
      held.words = resized(held.words, (held.count + 1) * ROW_WORDS)
      const row = held.count++ * ROW_WORDS
      held.words.fill(0, row, row + ROW_WORDS)
      held.words[row + at.flags] = flags
      held.words[row + at.pageOffset] = spans[span]
      held.words[row + at.indexCount] = spans[span + 1]
      held.words[row + at.vertexBase] = item.vertexBase ?? 0
      held.words[row + at.selectionIndex] = pageOfEntry[entry]
      held.words[row + at.deform] = deform
      held.words[row + at.deformCount] = spans[span + 3]
      held.words[row + at.deformOutput] = spans[span + 2]
    }
  })
  return true
}

/** The words of `held` sent, its buffer made again when they outgrew it. */
export function sendDeformedEntries(device: GPUDevice, held: DeformedEntries) {
  if (!held.count) return
  held.buffer = sizedBuffer(
    device,
    held.buffer,
    held.count * ROW_WORDS * 4,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    'Trillion3D transparent deformation rows',
  )
  device.queue.writeBuffer(held.buffer, 0, held.words, 0, held.count * ROW_WORDS)
}
