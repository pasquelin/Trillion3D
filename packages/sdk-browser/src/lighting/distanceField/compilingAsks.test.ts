// While the global field's passes compile, an image asks the builds of the meshes its cut holds made at run time
// (`MeshFieldScene.ask`) and places nothing: a build runs beside the compile, where it began once they landed — on the lead's chart
// cold load, the first image at 1596 ms, the builds asked with the scene's first update at 1658 ms, their fields in from 2600 to
// 2768 ms (#1599).
// Mutant: `meshes.ask(frame.roots, frame.epoch)` deleted from `scene.ts`, red.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { GlobalDistanceFieldSettings } from '../../../../sdk-core/src/contracts/globalDistanceFieldOptions.ts'
import { globalPipelinesOf } from './globalPipelines.ts'
import type { TrackedRoot } from './objectTracker.ts'
import { createDistanceFieldScene, type DistanceFieldFrame } from './scene.ts'

test('an image drawn while the passes compile starts the run-time builds of its cut and places nothing', (t) => {
  const { device } = fakeDevice()
  const asked: TrackedRoot[] = []
  const gate = { resourcesChanged: () => undefined }
  const scene = createDistanceFieldScene(device, [], gate, (root) => void asked.push(root))
  t.after(() => scene.dispose())
  const root: TrackedRoot = { runtime: true, world: { elements: new Float64Array(16) } }
  const frame = { roots: [root], epoch: 1 } as unknown as DistanceFieldFrame
  const settings = {} as GlobalDistanceFieldSettings
  assert.equal(globalPipelinesOf(device).ready, false, 'the passes compile')
  assert.equal(scene.update(device.createCommandEncoder(), frame, settings), false)
  assert.deepEqual(asked, [root], 'its build asked')
  assert.equal(scene.meshes.count, 0, 'nothing placed')
})
