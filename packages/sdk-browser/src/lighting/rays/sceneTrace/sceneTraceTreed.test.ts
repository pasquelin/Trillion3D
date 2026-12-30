// The boxes round the blocks of members of the placement tree, made at each image for the rays that walk it (`SceneTrace.cullPlacements`).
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

// Mutant: the boxes round the blocks of the placement tree made for a cut that has no tree.
test('the boxes round the placement tree’s blocks are made where the cut has a tree alone', async () => {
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
  const dispatches = (treeRoot: number) => {
    trace.writeParams({ ...VIEW, culling: CULLING, treeRoot })
    if (!trace.cullPlacements(device.createCommandEncoder(), views, undefined, NO_GATE)) return 0
    return gpu.computePasses.at(-1)!.commands.filter(([name]) => name === 'dispatchWorkgroups')
      .length
  }
  dispatches(0)
  await new Promise((done) => setTimeout(done, 0))
  assert.equal(dispatches(0), 2)
  assert.equal(dispatches(NO_INDEX), 1)
})
