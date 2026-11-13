// The layers' motion pass run on the stand-in device (`layerMotionDraw.fixture.ts`): which layers it
// draws, when the temporal pass follows what it drew, and what it asks of the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { layerAt, layerMotionScene } from './layerMotionDraw.fixture.ts'

test('the motion pass draws every layer of the colour view, none marking a responsiveness, and the temporal pass follows it', () => {
  const { image } = layerMotionScene([layerAt(-1), layerAt(1)])
  const drawn = image({ colour: 0, responsive: -1 })
  assert.equal(drawn.motionPasses.length, 1, 'one motion pass')
  assert.ok(drawn.motionPasses[0].length > 0, 'it draws the layers')
  assert.deepEqual(drawn.motionPasses[0], drawn.colourPasses[0], "the colour view's draws")
  assert.equal(drawn.followed, true)
})

test('a draw whose colour view keeps no layer draws no motion, and the temporal pass follows none', () => {
  const { image } = layerMotionScene([layerAt(-1), layerAt(1)])
  const none = image({ colour: -1, responsive: 0 })
  assert.deepEqual(none.motionPasses, [], 'no pass')
  assert.equal(none.table, undefined, 'no table written')
  assert.equal(none.followed, false, 'the target not told drawn')
})
