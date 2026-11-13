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

/** The last image's view-projection the fixture's temporal pass keeps: the identity. */
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]

test("a still image keeps the items' worlds known where they are the history's image's, and leaves them unknown where a moving image drew no pass", () => {
  // Drawn, still, drawn: the layer stood, its matrix the last view-projection alone.
  const kept = layerMotionScene([layerAt(0)])
  kept.image()
  kept.image(COLOUR_ONLY, true)
  assert.deepEqual([...kept.image().table!.subarray(0, 16)], IDENTITY, 'known across the still image')
  // Drawn; the layer moves on an image that draws no pass (no layer in its colour view); still; drawn:
  // the worlds kept are the first image's, two images behind — every motion unknown, zeros.
  const behind = layerMotionScene([layerAt(0)])
  behind.image()
  behind.items[0].matrix.makeTranslation(2, 0, -5)
  behind.image({ colour: -1, responsive: -1 })
  behind.image(COLOUR_ONLY, true)
  const table = behind.image().table!
  assert.ok(
    table.subarray(0, 16).every((v) => v === 0),
    `told from a world two images old: ${[...table.subarray(0, 16)]}`,
  )
})

test('a draw whose translucency the temporal pass does not read draws no motion', () => {
  const { image } = layerMotionScene([layerAt(0)])
  const other = image(COLOUR_ONLY, false, false)
  assert.deepEqual(other.motionPasses, [])
  assert.equal(other.tables, 0)
  assert.equal(other.followed, false)
})

test('a camera moving over layers that stand writes no matrix: the view alone, the last view-projection in it once, at the grid the image draws at', () => {
  const { image } = layerMotionScene([layerAt(-1), layerAt(1)])
  image() // nothing kept before: zeros, as the table holds them
  const known = image()
  assert.equal(known.tables, 1, 'the layers known: their matrices told once')
  const moving = image()
  assert.equal(moving.tables, 0, 'no matrix written')
  assert.deepEqual([...moving.table!.subarray(0, 32)], [...IDENTITY, ...IDENTITY], 'both stood')
  // The view: this image's view-projection, the last image's, then the grid the image draws at — not
  // the larger one the targets are allocated at.
  assert.deepEqual([...moving.view!.subarray(16, 32)], IDENTITY, "the last image's view-projection")
  assert.deepEqual([...moving.view!.subarray(32, 36)], [8, 8, 0.125, 0.125])
})

// The target is a member of the frame's target set (`gpu.layerMotion`), made, traded and given back
// with it: a set whose plan counted none — the budget refused it at that size, or the set in place
// was built before the need — holds none, and no frame makes, frees or counts one.
test("an image whose frame targets hold no motion target draws no pass, makes none, counts no byte, and the temporal pass follows no layer", () => {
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
