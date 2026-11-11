// The refit pass reads and writes the tree in its record table, bound once as a storage texture
// read and written in place (`treeTable.ts`), and reads the frame words in theirs (`../frameTable.ts`)
// — the pass is never skipped, no group is left open for want of a binding, whatever the world.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementField } from '../placement/placementTree.fixture.ts'
import { packDagSelection } from '../pack/pack.ts'
import { createTreeRefit, treeRefitKernel } from './treeRefit.ts'
import { createTreeTable } from './treeTable.ts'
import { createRecordTexture } from '../../../gpu/core/recordTexture.ts'
import { pipelinesSettled } from '../../../lighting/deferred/compileLedger.ts'
import { FRAME_TABLE } from '../frameTable.ts'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'

test('the refit binds the tree’s and the frame words’ record tables, then its own tables', async () => {
  installGpuGlobals()
  const packed = packDagSelection(placementField(40, 6)),
    tree = packed.placementTree!,
    { device, passes, commands } = fakeDevice({ ...BACKEND, packed })
  const groups: { layout?: unknown; entries: { binding: number; resource: unknown }[] }[] = []
  const make = device.createBindGroup.bind(device)
  device.createBindGroup = (descriptor) => (groups.push(descriptor as never), make(descriptor))
  const table = createTreeTable(device, tree),
    frames = createRecordTexture(
      device,
      FRAME_TABLE,
      packed.worldCount,
      GPUTextureUsage.TEXTURE_BINDING,
    )
  const refit = createTreeRefit(device, packed, tree, { tree: table.view, frames: frames.view })
  // Its kernel, started by the frame entries (`startTreeKernels`), never at the refit's making.
  treeRefitKernel(device, refit.parented).start()
  await pipelinesSettled(device)
  const encoder = device.createCommandEncoder()
  refit.run(encoder, [0, 1])
  device.queue.submit([encoder.finish()])
  assert.deepEqual(
    groups[0].entries.map(({ binding, resource }) => [binding, resource]),
    [
      [0, table.view],
      [1, frames.view],
    ],
    'the tree’s table and the frame words, no node or cold part',
  )
  assert.deepEqual(
    groups[1].entries.map(({ binding }) => binding),
    [0, 1, 2],
    'the pass’s own: parameters, ids, leaves',
  )
  assert.equal(passes.length + commands.length > 0, true)
  assert.ok(
    commands.some((c) => c.includes('placement tree refit')),
    'the pass is encoded',
  )
})
