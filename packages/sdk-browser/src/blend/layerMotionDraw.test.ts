// The layers' motion pass run on the stand-in device (`layerMotionDraw.fixture.ts`): which layers it
// draws, when the temporal pass follows what it drew, and what it asks of the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { COLOUR_ONLY, layerAt, layerMotionScene } from './layerMotionDraw.fixture.ts'
import { preparedPipeline } from '../lighting/deferred/fullscreen.ts'
import { pipelinesCompiling, pipelinesSettled } from '../lighting/deferred/compileLedger.ts'
import { LAYER_MOTION_TARGET } from './layerMotionWgsl.ts'
import { startedRanked } from './stagePipelines.ts'

/** The motion's three culls as a program makes them (`startedRanked`), on the stand-in device. */
const compiledOn = (device: GPUDevice) => {
  const module = device.createShaderModule({ code: '' })
  const culls = [0, 1, 2].map(() =>
    preparedPipeline(device, {
      layout: 'auto',
      vertex: { module, entryPoint: 'vs' },
      fragment: { module, entryPoint: 'fsBlendMoved', targets: [LAYER_MOTION_TARGET] },
    }),
  )
  return startedRanked(() => culls)
}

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

test('the first moving image asks no compile a frame waits for: its motion pipelines compile aside, it follows no layer, and an image after they land does', async () => {
  const { image, kit } = layerMotionScene([layerAt(0)], compiledOn)
  const first = image()
  assert.equal(pipelinesCompiling(kit.device), false, 'no frame held on them')
  assert.equal(first.followed, false, 'drawn without them: no layer followed')
  await pipelinesSettled(kit.device)
  assert.equal(image().followed, true, 'landed: followed')
})

test('a still image under the temporal pass starts the motion pipelines, so the first moving image finds them made', async () => {
  const { image, kit } = layerMotionScene([layerAt(0)], compiledOn)
  const still = image(COLOUR_ONLY, true)
  assert.deepEqual(still.motionPasses, [], 'no pass on the still image')
  assert.equal(pipelinesCompiling(kit.device), false)
  await pipelinesSettled(kit.device)
  assert.equal(image().followed, true, 'the first moving image follows the layers')
})
