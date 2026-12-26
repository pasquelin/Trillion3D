import assert from 'node:assert/strict'
import test from 'node:test'
import type { MeasuredWorld } from '../../../packages/sdk-browser/src/session/explorer.ts'
import { poseAt } from '../trajectory/poses.ts'
import { calmPose } from './measurePage.ts'

// Mutant: `besideAwaited` not read, red: measured before the light a view beside waits for.
test('a pose is calm on the first held image with no view beside awaited', async () => {
  let renders = 0
  const explorer = {
    render: () => ({ frameHeld: true, besideAwaited: ++renders < 4 }),
    flush: async () => {},
    awaitPages: async () => {},
  } as unknown as MeasuredWorld
  const pose = poseAt({ min: { x: 0, y: 0, z: 0 }, max: { x: 10, y: 10, z: 10 } }, 0)
  assert.equal(await calmPose(explorer, pose), 2)
})
