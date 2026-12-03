import { OUT_COUNT, stagedOutputBytes } from '../dag/layout.ts'
import { countWord, priorityWord, SELECTION_HEADER_WORDS } from '../dag/readoutWords.ts'

/** A descent's readout of `ranks` ranks on a fake device, as `out`: one request of `count` pages from `page`, at priority word 7. */
export function askingReadout(device: GPUDevice, ranks: number, page: number, count: number) {
  const out = device.createBuffer({
    label: 'out',
    size: stagedOutputBytes(ranks),
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC,
  })
  const words = new Uint32Array((out as unknown as { data: Uint8Array }).data.buffer)
  words[OUT_COUNT] = 1
  words[SELECTION_HEADER_WORDS] = page
  words[priorityWord(ranks)] = 7
  words[countWord(ranks)] = count
  return out
}
