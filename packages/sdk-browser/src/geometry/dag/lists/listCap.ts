import { OUT_COUNT, selectionListCap, stagedOutputBytes } from '../layout.ts'
import { listWords } from '../readoutWords.ts'
import { makeDagBuffer, readoutRow } from '../bufferTable.ts'
import { type Limits, deviceListCap } from '../deviceListCap.ts'

/** The readout's cap for a cut asking `size` ranks (`requestSize.ts`, `selectionListCap`,
 *  `../layout.ts`), within the device: a cut that lists more is read by its head
 *  (`../../cut/adoption/adoption.ts`), its mask drawn whole. */
export const listCapFor = (limits: Limits, pageCount: number, size: number) =>
  Math.min(selectionListCap(pageCount, size), deviceListCap(limits))

/** Ranks the cut asked of its readout, kept or not: the camera requests' counter, and the drawn
 *  list's behind them, both counted past the cap (`../shader/snapshotWgsl.ts`, `../shader/finishWgsl.ts`),
 *  read in the readback's words `ints`, which hold the drawn list's header (`../readbackSlot.ts`). */
export function listDemand(ints: Uint32Array, drawnWordOffset: number) {
  return Math.max(ints[OUT_COUNT], drawnWordOffset ? ints[drawnWordOffset] : 0)
}

/** The readout of a cut whose list holds `listCap` ranks: the buffer the kernels write, and the
 *  bytes a frame copies of it into its readback ring (`resources.readbacks`, sized at each take),
 *  made by `own` (`../resources.ts`). */
export function createDagList(
  own: (descriptor: GPUBufferDescriptor) => GPUBuffer,
  listCap: number,
) {
  const outputBytes = listWords(listCap) * 4,
    // The requests, the drawn list and the requests' priorities and page counts
    // (`../readoutWords.ts`).
    readbackBytes = stagedOutputBytes(listCap)
  const output = makeDagBuffer(own, readoutRow(listCap))
  return { listCap, outputBytes, readbackBytes, output }
}
