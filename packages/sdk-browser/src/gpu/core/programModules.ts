// The modules alive on each device that hold a material's program (`GRAPH_VALUES_DECL`), counted
// as a session's handle makes them and counted down as each is collected: what an edit's proof
// reads — every site that compiles a material's program lets an edit's go with it, so the count
// stays flat over edits once the collector ran.
import { GRAPH_VALUES_DECL } from '../../materials/graph/valuesStruct.ts'

const counts = new WeakMap<GPUDevice, { live: number }>()
const collected = new FinalizationRegistry<{ live: number }>((count) => void count.live--)

/** `module`, of `code`, was made on `device`: counted while it lives where it holds a material's
 *  program. */
export function noteProgramModule(device: GPUDevice, module: object, code: string) {
  if (!code.includes(GRAPH_VALUES_DECL)) return
  let count = counts.get(device)
  if (!count) counts.set(device, (count = { live: 0 }))
  count.live++
  collected.register(module, count)
}

/** How many modules that hold a material's program `device` has alive (`noteProgramModule`).
 *  @internal */
export const programModulesLive = (device: GPUDevice) => counts.get(device)?.live ?? 0
