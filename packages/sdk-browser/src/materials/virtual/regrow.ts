import { MAX_LEVELS, type TileLayout } from '../texture/tiles.ts'
import {
  createWebgpuTilePageTable,
  PAGE_SLOT_WORDS,
  SIBLING_CAP,
  siblingsAt,
  slotHeader,
  type WebgpuTilePageTable,
} from './page/pageTable.ts'
import { retire } from '../../gpu/core/frameRetire.ts'

/**
 * An atlas's page table laid out again for `layouts` at `feedbackOffset`: a texture was
 * appended to it, or the atlas before it grew. Each texture it held keeps its header words — residency bias, tail
 * place, sampling, transform — and its siblings and its entries — the tiles resident, the ancestors serving the
 * others —; only the head and the absolute level addresses move. The table's buffer is made at its
 * new size and sent whole at its first read (`lazy`): the textures a burst appends before an image
 * reads it make one, never one each (#1677). The old one is retired — commands of this image not yet
 * submitted may name it, so it is destroyed after the frame's submit (`frameRetire.ts`) —: every
 * group naming it is rebuilt.
 */
export function regrownPageTable(
  device: GPUDevice,
  old: WebgpuTilePageTable,
  layouts: TileLayout[],
  options: { kind: 'color' | 'data'; feedbackOffset: number },
  replaced = -1,
) {
  const table = createWebgpuTilePageTable(device, layouts, { ...options, lazy: true }),
    held = old.words
  for (let slot = 0; slot < Math.min(held[1], layouts.length); slot++) {
    if (slot === replaced) continue
    const header = slotHeader(slot)
    table.words.set(held.subarray(header, header + PAGE_SLOT_WORDS), header)
    const listed = siblingsAt(held, slot)
    table.words.set(held.subarray(listed, listed + SIBLING_CAP), siblingsAt(table.words, slot))
    const count = layouts[slot].entries
    if (!count) continue
    const oldStart = held[held[3] + slot * MAX_LEVELS]
    const newStart = table.words[table.words[3] + slot * MAX_LEVELS]
    table.words.set(held.subarray(oldStart, oldStart + count), newStart)
  }
  retire(device, old)
  return table
}
