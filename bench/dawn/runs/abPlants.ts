// The bench's own test switch of an A/B in one play (`--ab benchPlantCost=off,<pass>`): a known GPU
// cost — one copy of the calibration's bytes (`../machine/calibration.ts`) — encoded at the start of
// every compute pass whose label holds the value, inside the pass's timestamps. It proves the A/B finds
// a cost in the pass it lies in and in the frame; it lives in the bench, never in the engine.
import { hookAfter, type Proto } from '../page/hook.ts'
import type { BenchGpu } from '../machine/device.ts'

/** Whether a switch's value plants nothing: `off`, `false`, `null`, zero or empty. */
const isOff = (value: unknown) =>
  value === 'off' || value === false || value === null || value === 0 || value === ''

/** Hooks every compute pass begun from now on (after the bench's own timer, `installGpu`); returns
 *  the switch: `plant(value)` sets the label planted into, `off` none. */
export function installCostPlant(
  gpu: BenchGpu,
  calibration: { encode(pass: GPUComputePassEncoder): void },
) {
  let label: string | null = null
  const encoder = (globalThis as unknown as Record<string, { prototype: Proto }>).GPUCommandEncoder
  hookAfter(encoder.prototype, 'beginComputePass', (self, args, pass) => {
    if (!label) return
    const begun =
      (args[0] as GPUComputePassDescriptor | undefined)?.label || (self as GPUCommandEncoder).label
    // At the pass's start: the engine sets its own pipeline and bindings after, as a new pass must.
    if (begun?.includes(label)) gpu.quiet(() => calibration.encode(pass as GPUComputePassEncoder))
  })
  return {
    plant(value: unknown) {
      label = isOff(value) ? null : String(value)
    },
  }
}
