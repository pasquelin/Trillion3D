// The group a compute pass set for a pipeline, read from the pass's recorded commands: what the
// strands' group tests (`voxelGroups.test.ts`, `forward/forwardGroups.test.ts`) compare; and what
// a pass gives once the pipelines it asks compiled (`compiledThen`), as those tests and the marked
// depth's and the voxels' (`markedDepthGroup.test.ts`, `voxelEncoded.test.ts`) wait for it.
import assert from 'node:assert/strict'
import type { PassCommands } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { turns } from '../../../../../tests/kit/turns.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'

/** What `attempt` gives once the pipelines it asks of `device` compiled: tried `tries` times at
 *  most, the compiles settled and a turn of the event loop let go before each try but the first;
 *  a failure saying `what` never compiled where no try gave anything. */
export async function compiledThen<T>(
  device: GPUDevice,
  what: string,
  tries: number,
  attempt: () => T | undefined,
) {
  for (let round = 0; round < tries; round++) {
    if (round > 0) {
      await pipelinesSettled(device)
      await turns(1)
    }
    const got = attempt()
    if (got) return got
  }
  return assert.fail(`${what} never compiled`)
}

/** The resources the group set for the pipeline of `entryPoint` in a compute pass's `commands`
 *  names, in the order of its entries. */
export function boundFor(commands: PassCommands, entryPoint: string) {
  let current: string | undefined
  for (const [name, args] of commands)
    if (name === 'setPipeline') current = (args[0] as { entryPoint?: string }).entryPoint
    else if (name === 'setBindGroup' && current === entryPoint)
      return [...(args[1] as GPUBindGroupDescriptor).entries].map((entry) => entry.resource)
  return assert.fail(`no group set for ${entryPoint}`)
}
