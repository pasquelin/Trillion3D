// The layers' motion pass run on the stand-in device (`layerMotionDraw.fixture.ts`): which layers it
// draws, when the temporal pass follows what it drew, and what it asks of the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { COLOUR_ONLY, layerAt, layerMotionScene } from './layerMotionDraw.fixture.ts'
import { preparedPipeline } from '../lighting/deferred/fullscreen.ts'
import { pipelinesCompiling, pipelinesSettled } from '../lighting/deferred/compileLedger.ts'
import { LAYER_MOTION_TARGET, LAYER_MOTION_VERTEX } from './layerMotionWgsl.ts'
import { startedRanked } from './stagePipelines.ts'
import { noLayerMotion } from './layerMotionHeld.ts'
import { disposeViewStates } from '../frame/backend/state/viewState.ts'
import { destroyAllRetired } from '../gpu/core/frameRetire.ts'
import { holdDeviceTenure } from '../gpu/core/deviceTenure.ts'
import { IDENTITY_MATRIX4 } from '../../../math/src/matrix/matrix4.ts'

/** The motion's three culls as a program makes them (`startedRanked`), on the stand-in device. */
const compiledOn = (device: GPUDevice) => {
  const module = device.createShaderModule({ code: '' })
  const culls = [0, 1, 2].map(() =>
    preparedPipeline(device, {
      layout: 'auto',
      vertex: { module, entryPoint: LAYER_MOTION_VERTEX },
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
  assert.deepEqual(none.written, [], 'no view written')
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

/** The view-projections the fixture's camera and temporal pass hold: the identity. */
const IDENTITY = Array.from(IDENTITY_MATRIX4)

test('a draw whose translucency the temporal pass does not read draws no motion', () => {
  const { image } = layerMotionScene([layerAt(0)])
  const other = image(COLOUR_ONLY, false, false)
  assert.deepEqual(other.motionPasses, [])
  assert.deepEqual(other.written, [])
  assert.equal(other.followed, false)
})

// Each layer's motion is its placement's, from the cut's poses the vertex stage reads (`layerBefore`):
// the CPU writes the view alone, once an image that draws the pass, whatever the layers — none on a
// still image —, and the image after a still one follows the layers as any other.
test('the view alone is written, once an image that draws the pass, nothing per item: both view-projections anchored at the eye, the grid the image draws at, the eye', () => {
  const { image, rt } = layerMotionScene([layerAt(-1), layerAt(1)])
  rt.run.gate.cam.eye = new Float64Array([2, 0, 0])
  const moving = image()
  assert.deepEqual(moving.written, [192], 'one write of the view, no table')
  const view = moving.view!
  // The identity anchored at the eye: its translation column the eye.
  const anchored = [...IDENTITY.slice(0, 12), 2, 0, 0, 1]
  assert.deepEqual([...view.subarray(0, 16)], anchored, "this image's view-projection")
  assert.deepEqual([...view.subarray(16, 32)], anchored, "the last image's")
  // The grid the image draws at — not the larger one the targets are allocated at —, then the eye.
  assert.deepEqual([...view.subarray(32, 36)], [8, 8, 0.125, 0.125])
  assert.deepEqual([...view.subarray(36, 39)], [2, 0, 0])
  const still = image(COLOUR_ONLY, true)
  assert.deepEqual([still.motionPasses, still.written], [[], []], 'a still image: no pass, no byte')
  assert.equal(image().followed, true, 'the image after a still one follows the layers')
})

// The target is a member of the frame's target set (`gpu.layerMotion`), made, traded and given back
// with it: a set whose plan counted none — the budget refused it at that size, or the set in place
// was built before the need — holds none, and no frame makes, frees or counts one.
test('an image whose frame targets hold no motion target draws no pass, makes none, counts no byte, and the temporal pass follows no layer', () => {
  const { image, rt, kit } = layerMotionScene([layerAt(0)])
  const held = rt.gpu.layerMotion
  assert.equal(image().followed, true, 'the set holds it: followed')
  rt.gpu.layerMotion = undefined
  const made = kit.textures.length,
    bytes = rt.gpu.targetBytes
  const none = image()
  assert.deepEqual(none.motionPasses, [], 'no pass')
  assert.equal(none.followed, false, "the layers' word 0: the scene's vector alone")
  assert.equal(kit.textures.length, made, 'no target made within the frame')
  assert.equal(rt.gpu.targetBytes, bytes, 'no byte counted within the frame')
  rt.gpu.layerMotion = held
  Object.assign(rt.gpu, { temporalLevel: 'off' })
  image()
  assert.equal(rt.gpu.layerMotion, held, 'the temporal pass off: kept till the set is made again')
})

// What the pass holds goes with what holds it, as a session's close gives it back: the view's
// uniform with the view's passes (`disposeViewStates`), the stand-in the reflections bind where the
// set holds no target with the device's tenure (`holdDeviceTenure`), which no session's close keeps.
test("the view's layers' motion uniform is given back with the view's passes, and the stand-in with the device's tenure", () => {
  const { image, rt, kit } = layerMotionScene([layerAt(0)])
  assert.deepEqual(image().written, [192], 'the view made and written')
  const destroyed = (label: string) => kit.destroyed.filter((made) => made.label === label).length
  disposeViewStates(rt.gpu)
  destroyAllRetired(kit.device)
  assert.equal(destroyed('Trillion3D layers motion view'), 1, 'the uniform given back, once')
  const release = holdDeviceTenure(kit.device)
  noLayerMotion(kit.device)
  release()
  assert.equal(destroyed('Trillion3D no layers motion'), 1, 'the stand-in, with the tenure')
})
