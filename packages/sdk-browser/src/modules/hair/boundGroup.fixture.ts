// The group a compute pass set for a pipeline, read from the pass's recorded commands: what the
// strands' group tests (`voxelGroups.test.ts`, `forward/forwardGroups.test.ts`) compare.
import assert from 'node:assert/strict'
import type { PassCommands } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'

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
