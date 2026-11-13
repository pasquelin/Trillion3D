// The modules alive on each device that hold a material's program (`GRAPH_VALUES_DECL`), counted
// as a session's handle makes them and counted down as each is collected: what an edit's proof
// reads — every site that compiles a material's program lets an edit's go with it, so the count
// stays flat over edits once the collector ran.
import { GRAPH_VALUES_DECL } from '../../materials/graph/valuesStruct.ts'

const counts = new WeakMap<GPUDevice, { live: number }>()
const collected = new FinalizationRegistry<{ live: number }>((count) => void count.live--)

/** `made`, of `descriptor`, was made by `name` on `device`: a module counted while it lives where it
 *  holds a material's program. */
export function noteProgramModule(
  device: GPUDevice,
  name: string,
  descriptor: unknown,
  made: unknown,
) {
  if (name !== 'createShaderModule' || typeof made !== 'object' || !made) return
  if (!(descriptor as GPUShaderModuleDescriptor).code.includes(GRAPH_VALUES_DECL)) return
  let count = counts.get(device)
  if (!count) counts.set(device, (count = { live: 0 }))
  count.live++
  collected.register(made, count)
}

/** How many modules that hold a material's program `device` has alive (`noteProgramModule`).
 *  @internal */
export const programModulesLive = (device: GPUDevice) => counts.get(device)?.live ?? 0
