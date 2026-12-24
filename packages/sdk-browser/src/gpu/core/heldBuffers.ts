import { retire } from './frameRetire.ts'
import { oncePerDevice } from './oncePerDevice.ts'
import { sizedBuffer } from './sizedBuffer.ts'
import { holdIdle } from '../../frame/scheduling.ts'
import { gpuDeviceLedgerOf } from './deviceLedger.ts'

/** `buffer` declared to the device's ledger as held by design while it sits in a hold (`held`),
 *  its taker's once taken out. */
export function declared(device: GPUDevice, buffer: GPUBuffer, held = true) {
  gpuDeviceLedgerOf(device)?.declareHeld(buffer, held)
  return buffer
}

/**
 * Buffers a device holds between the uses that take them, one a slot, so a burst of uses
 * allocates once instead of a buffer made and destroyed each. Each holder keeps its own slots per
 * device (`oncePerDevice`), mutated in place:
 * - `take` lends the held buffer when it fits — out of the hold: two uses in flight never share
 *   one —, else makes one; `give` puts it back, the one it replaces destroyed (under `larger`, the
 *   larger of the two kept). With `idleMs`, everything held is destroyed once nothing was given
 *   back for that long: a scene at rest holds no byte of it.
 * - `grow` keeps a buffer that rewrites itself in queue order and is never lent, grown by the
 *   engine's one rule for a buffer the CPU grows (`sizedBuffer.ts`): twice its size at least — a
 *   stream of slightly larger asks reallocates rarely —, the new one made first — refused, the
 *   held one stays —, the outgrown one retired, destroyed after the frame's submit, which may name
 *   it (`frameRetire.ts`).
 * - `drop` destroys what a slot holds once its holder is gone.
 * Every buffer a hold keeps is declared to the device's ledger as held by design while it sits
 * there (`GpuDeviceLedger.declareHeld`): a session's close sweeps it as what it is there for, never
 * as what its teardown forgot (`../../frame/io/sessionSweep.ts`). A buffer taken out — lent or
 * newly made — is its taker's: one never given back is named forgotten by the sweep.
 */
export function heldBuffers(idleMs?: number) {
  const holdOf = oncePerDevice(() => ({
    held: new Map<string, GPUBuffer>(),
    idle: holdIdle(idleMs),
  }))
  /** Restarts the hold's idle time: everything it holds is destroyed once it runs out. */
  const rest = (hold: ReturnType<typeof holdOf>) => {
    if (idleMs === undefined) return
    hold.idle.restart(() => {
      for (const buffer of hold.held.values()) buffer.destroy()
      hold.held.clear()
    })
  }
  return {
    /** The buffer held under `slot` when it holds `size` bytes (exactly `size` under `exact`),
     *  taken out of the hold; else a new one, named `label` (the slot's name by default). */
    take(
      device: GPUDevice,
      slot: string,
      size: number,
      usage: number,
      { exact = false, label = slot }: { exact?: boolean; label?: string } = {},
    ) {
      const { held } = holdOf(device),
        kept = held.get(slot)
      if (kept && (exact ? kept.size === size : kept.size >= size)) {
        held.delete(slot)
        return declared(device, kept, false)
      }
      return device.createBuffer({ label, size, usage })
    },
    /** Gives `buffer` back under `slot`, unmapped: held for the next use, the one it replaces
     *  destroyed — or, under `larger`, the smaller of the two. */
    give(device: GPUDevice, slot: string, buffer: GPUBuffer, larger = false) {
      const hold = holdOf(device),
        kept = hold.held.get(slot)
      if (larger && kept && kept.size >= buffer.size) retire(device, buffer)
      else {
        if (kept && kept !== buffer) retire(device, kept)
        hold.held.set(slot, declared(device, buffer))
      }
      rest(hold)
    },
    /** The buffer kept under `label`, of `size` bytes at least: made, or grown, when it is not. */
    grow(device: GPUDevice, label: string, size: number, usage: number) {
      const { held } = holdOf(device),
        buffer = declared(device, sizedBuffer(device, held.get(label), size, usage, label))
      held.set(label, buffer)
      return buffer
    },
    /** Destroys the buffer held under `slot`, if any, and forgets it: its holder is disposed. */
    drop(device: GPUDevice, slot: string) {
      const { held } = holdOf(device)
      held.get(slot)?.destroy()
      held.delete(slot)
    },
  }
}
