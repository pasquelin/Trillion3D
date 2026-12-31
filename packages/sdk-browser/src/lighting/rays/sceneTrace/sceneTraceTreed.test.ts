// The boxes round the blocks of members of the placement tree, joined for the mirror rays alone (`SceneTrace.joinBlocks`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { NO_INDEX } from '../../../../../math/src/constants.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { DagReadTables } from '../../../geometry/dag/shader/bindings.ts'
import { NO_GATE } from '../../deferred/gatedDevice.fixture.ts'
import { createMaskHold } from './sceneMaskHold.ts'
import { ensureSceneTrace } from './sceneTraceResources.ts'
import { CULLING, fileOf } from './sceneTraceTable.fixture.ts'

const VIEW = {
  eye: [0, 0, 0] as const,
  treeRoot: 0,
  maxIterations: 1,
  skipBackFaceDistance: 0,
  skipTwoSidedDistance: 0,
  skipsTranslucentSections: true,
  excludesSky: true,
}

// Mutants: the blocks joined for a cut that has no tree; joined before the image's boxes are written.
test('the boxes round the placement tree’s blocks are joined where the cut has a tree and the image wrote the members’', async () => {
  const gpu = fakeDevice()
  const { device } = gpu
  const trace = ensureSceneTrace(
    undefined,
    device,
    fileOf(),
    3,
    undefined,
    createMaskHold(),
  ).sceneTrace!
  const root = {}
  trace.syncPlacements([root], undefined, [root], () => undefined)
  const views = { nodes: {}, frames: {}, worlds: {}, tree: {} } as unknown as DagReadTables
  const rays = device.createBuffer({ size: 32, usage: GPUBufferUsage.INDIRECT })
  const joined = (treeRoot: number) => {
    trace.writeParams({ ...VIEW, culling: CULLING, treeRoot })
    trace.cullPlacements(device.createCommandEncoder(), views, undefined, NO_GATE)
    const pass = device.createCommandEncoder().beginComputePass()
    const said = trace.joinBlocks(pass, rays)
    pass.end()
    const ran = gpu.computePasses
      .at(-1)!
      .commands.some(([name]) => name === 'dispatchWorkgroupsIndirect')
    assert.equal(said, ran, 'what it says is what it ran')
    return ran
  }
  assert.equal(joined(0), false, 'the kernels compile')
  await new Promise((done) => setTimeout(done, 0))
  assert.equal(joined(0), true)
  assert.equal(joined(NO_INDEX), false)
})
