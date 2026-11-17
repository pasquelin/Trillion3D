// Shared by the follow tests: a device that records its writes and buffers, and a runtime's run record.
import { TOON_ROWS_AT } from '../../../../sdk-core/src/lighting/toonProfile/rows.ts'

;(globalThis as { GPUBufferUsage?: unknown }).GPUBufferUsage ??= { STORAGE: 128, COPY_DST: 8 }

/** A runtime's run record: its own image counter (`run.frame`), advanced by each of its renders whichever driver draws them, and
 *  its frame gate, which hears nothing here. */
export const run = { frame: 0, gate: { resourcesChanged() {} } }

/** A device that records the writes to its buffers and the buffers it made. */
export function recorder() {
  const writes: { offset: number; words: Uint32Array }[] = []
  const made: { size: number; destroyed: boolean }[] = []
  const device = {
    createBuffer: ({ size }: { size: number }) => {
      const buffer = {
        size,
        destroyed: false,
        destroy() {
          this.destroyed = true
        },
      }
      made.push(buffer)
      return buffer
    },
    queue: {
      writeBuffer: (_: unknown, offset: number, data: Uint32Array) =>
        writes.push({ offset, words: data }),
    },
  } as unknown as GPUDevice
  return { device, writes, made, rows: () => writes.filter((w) => w.offset === TOON_ROWS_AT * 4) }
}
