import test from 'node:test'
import assert from 'node:assert/strict'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { createFrameGateCore } from './gateCore.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { POSES_PARENT, creeRig, poseRig } from '../../../../../tests/kit/device/cameraRig.ts'

type Pose = (typeof POSES_PARENT)[number]
const VIEWPORT: [number, number] = [800, 600]

// The frame entry counts the images the camera moved at (`ViewHold.moves`), which a still camera's
// stand reads (`followStanding`): a pose that moves counts, a view the engine replaced (a mirror drawn
// beside it, the sky meshes) moves the view revision and counts none.
test('the frame entry counts the camera moves alone, not a view the engine replaced', () => {
  const gate = createFrameGateCore(1)
  const source = new Object3D()
  const rig = creeRig()
  const image = () => gate.enterFrame({}, rig.camera, VIEWPORT, source, [])
  poseRig(rig, POSES_PARENT[0] as Pose, false)
  image()
  const first = gate.moves
  image()
  assert.equal(gate.moves, first, 'a still camera counts no move')
  const view = gate.revisions.view
  gate.breakView(CAUSE.skyFaceWaiting)
  image()
  assert.ok(gate.revisions.view > view, 'the view revision moved')
  assert.equal(gate.moves, first, 'and no move was counted')
  poseRig(rig, POSES_PARENT[2] as Pose, false)
  image()
  assert.equal(gate.moves, first + 1, 'the camera moved: one move')
})
