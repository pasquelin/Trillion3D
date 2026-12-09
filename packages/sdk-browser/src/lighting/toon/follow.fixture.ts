// Shared by the follow tests: a device that records its writes and buffers, and a runtime's run record.
import { TOON_ROWS_AT } from '../../../../sdk-core/src/lighting/toonProfile/rows.ts'
import { madeBuffers } from '../../../../../tests/kit/fakeDevice/fakeStandIns.ts'

;(globalThis as { GPUBufferUsage?: unknown }).GPUBufferUsage ??= { STORAGE: 128, COPY_DST: 8 }

/** A runtime's run record: its own image counter (`run.frame`), advanced by each of its renders whichever driver draws them, and
 *  its frame gate, which hears nothing here. */
export const run = { frame: 0, gate: { resourcesChanged() {} } }

/** A device that records the writes to its buffers and the buffers it made. */
export function recorder() {
  const writes: { offset: number; words: Uint32Array }[] = []
  const { device, made } = madeBuffers((_, offset, words) => void writes.push({ offset, words }))
  return { device, writes, made, rows: () => writes.filter((w) => w.offset === TOON_ROWS_AT * 4) }
}
