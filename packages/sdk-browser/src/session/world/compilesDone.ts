import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'

/**
 * Settles once no compile is in flight on `device` — none of its sessions', those asked after their
 * first image included (`pipelinesSettled`) —, waiting again for those asked while it waited; at once
 * without a device. What the hardware benchmark of a world waits for after its first image
 * (`worldDrawing`): a measure taken beside the world's own compiles reads a slower machine than it
 * is, and the levels it keeps for the adapter — `smooth`, no shadow at all — would hold on that
 * machine for good.
 */
export async function compilesDone(device: GPUDevice | undefined) {
  for (let settling = pipelinesSettled(device); settling; settling = pipelinesSettled(device))
    await settling
}
