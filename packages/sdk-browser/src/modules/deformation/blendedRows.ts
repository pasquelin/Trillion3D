import { sizedBuffer } from '../../gpu/core/sizedBuffer.ts'
import { resized } from '../../../../math/src/sequence/resized.ts'
import { ROW_WORDS } from '../../visibility/types.ts'
import { PAGE_INFO } from '../../visibility/pageInfo.ts'
import { ITEM_FLAG_BITS, ITEM_FLAGS_WORD } from '../../blend/items.ts'
import type { WebgpuBlendState } from '../../blend/state.ts'
import type { TransparentTable } from '../../blend/transparent/table.ts'
import type { SessionDeformation } from './session.ts'

/** The rows of the transparent clusters' results, as the stage reads them, and the words they
 *  were written from; `frame` the image they were last deformed for, `stale` whether a span moved
 *  since they were written. */
export type DeformedEntries = {
  table?: GPUBuffer
  words: Uint32Array<ArrayBuffer>
  count: number
  frame: number
  stale: boolean
}

export const createDeformedEntries = (): DeformedEntries => ({
  words: new Uint32Array(new ArrayBuffer(0)),
  count: 0,
  frame: -1,
  stale: true,
})

/**
 * THE TRANSPARENT CLUSTERS' RESULTS. A blended cluster claims no row of the visible list, so no
 * decode lists it (`../../visibility/decode/decodeWgsl.ts`); its vertex stage reads its results all
 * the same (`../../blend/vertexWgsl.ts`). These rows are what the stage needs of it, the words the
 * vertex stage builds its page from: one row an entry of `table` whose span counts vertices of its
 * own — a float-pool block is deformed by its own rows, `pooledRows.ts`, and its span counts none —
 * in the order of the items — none of an item a class move retired, which no pass draws (written
 * again at each park and move back, `stale`).
 */
export function writeDeformedEntries(
  held: DeformedEntries,
  table: TransparentTable,
  { blendGpu, itemInts, itemWords }: Pick<WebgpuBlendState, 'blendGpu' | 'itemInts' | 'itemWords'>,
  session: Pick<SessionDeformation, 'wordOfWorld'>,
) {
  const { spans, pageOfEntry, itemRanges } = table
  const at = PAGE_INFO.at
  held.count = 0
  for (let rank = 0; rank < blendGpu.length; rank++) {
    const item = blendGpu[rank]
    if (item.pagedIndex === undefined || item.retired) continue
    const first = itemRanges[item.pagedIndex * 2],
      entries = itemRanges[item.pagedIndex * 2 + 1],
      flags = itemInts[rank * itemWords + ITEM_FLAGS_WORD] & ITEM_FLAG_BITS
    let deform = -1
    const words = (held.words = resized(held.words, (held.count + entries) * ROW_WORDS))
    for (let entry = first; entry < first + entries; entry++) {
      const span = entry * 4
      if (!spans[span + 3]) continue
      if (deform < 0) deform = session.wordOfWorld(item.matrix)
      const row = held.count++ * ROW_WORDS
      words[row + at.flags] = flags
      words[row + at.pageOffset] = spans[span]
      words[row + at.indexCount] = spans[span + 1]
      words[row + at.vertexBase] = item.vertexBase ?? 0
      words[row + at.selectionIndex] = pageOfEntry[entry]
      words[row + at.deform] = deform
      words[row + at.deformCount] = spans[span + 3]
      words[row + at.deformOutput] = spans[span + 2]
    }
  }
}

/** The words of `held` sent, its buffer made again when they outgrew it. */
export function sendDeformedEntries(device: GPUDevice, held: DeformedEntries) {
  if (!held.count) return
  held.table = sizedBuffer(
    device,
    held.table,
    held.count * ROW_WORDS * 4,
    GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    'Trillion3D transparent deformation rows',
  )
  device.queue.writeBuffer(held.table, 0, held.words, 0, held.count * ROW_WORDS)
}
