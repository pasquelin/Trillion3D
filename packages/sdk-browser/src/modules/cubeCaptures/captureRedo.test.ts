// A cube capture a change of the scene reaches is captured again by itself (`CubeCaptures.touched`),
// a face per image: one camera a run, the six faces of one capture before another's, and the cube the
// lighting reads — its colours filtered into its layer, its distances copied into theirs — written
// only once the six faces are drawn, so no image shows a half-made cube. A change that reaches it
// while it is redone has it redone once more after; a change it does not reach, or its own
// brightness, asks nothing.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { CUBE_CAPTURE_RULES } from '../../../../sdk-core/src/contracts/cubeCaptureOptions.ts'
import { resolveCubeCapture } from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import type { SceneCaptureHost } from '../sky/kit.fixture.ts'
import { faceViewCamera } from '../sky/skyLight/engine.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { createCubeCaptures } from './capture.ts'
import { touch, untouched } from './reach.ts'

const settings = resolveSettings(CUBE_CAPTURE_RULES, {})
const near = settings.cubeCaptureNearPlane
const hall = resolveCubeCapture({ id: 'hall', influenceRadius: 5 })
const porch = resolveCubeCapture({
  id: 'porch',
  influenceRadius: 5,
  matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, 0, 1],
})
const run = { revision: 1, captures: [hall, porch], settings }

/** A change in a box of a metre around `x` on the x axis. */
function changedAt(x: number) {
  const t = untouched()
  touch(t, [x - 0.5, -0.5, -0.5, x + 0.5, 0.5, 0.5])
  return t
}

/** Captures on a gated device, their programs landed, both made whole; what they tell, the cameras
 *  each run asks, and how many times the cube the lighting reads was written. */
async function madeCaptures() {
  const gpu = gatedDevice()
  const told: string[] = []
  const captures = createCubeCaptures(gpu.device, {
    failed: (error) => assert.fail(String(error)),
    landed: () => {},
    captured: () => void told.push('captured'),
    due: () => void told.push('due'),
  })
  for (let tries = 0; tries < 5 && pipelinesCompiling(gpu.device); tries++) await gpu.land()
  const asked: Array<ReturnType<typeof faceViewCamera>[]> = []
  const host: SceneCaptureHost = {
    captureHdrViews: async (job) => void asked.push([...job.cameras] as (typeof asked)[number]),
  }
  for (let made = 0; made < 2; made++) {
    assert.equal(captures.due(run), true)
    await captures.run(host)
  }
  assert.equal(captures.made, 2)
  /** How many times the distances the lighting reads were written: one a capture made. */
  const written = () =>
    gpu.textureCopies.filter((c) => c.to.texture.label === 'Trillion3D cube capture distances')
      .length
  /** One image: the look, then the run it starts where one is due. */
  const image = async () => {
    if (captures.due(run)) await captures.run(host)
  }
  told.length = 0
  asked.length = 0
  return { gpu, captures, told, asked, written, image }
}

/** Whether `camera` is face `face`'s of a capture seen from `eye`. */
const isFace = (camera: unknown, face: number, eye: readonly number[]) =>
  [...(camera as ReturnType<typeof faceViewCamera>).matrix.elements].join() ===
  [...faceViewCamera(face, eye, near).matrix.elements].join()

test('a capture a change reaches is drawn again a face per image, its cube read as it was until the six are drawn', async () => {
  const { captures, told, asked, written, image, gpu } = await madeCaptures()
  const writtenBefore = written()
  const filtered = gpu.computePasses.length
  captures.touched(changedAt(2), run.captures)
  for (let face = 0; face < 6; face++) {
    assert.equal(captures.due(run), true, `face ${face} due`)
    await image()
    assert.equal(asked.length, face + 1, 'one run an image')
    assert.equal(asked[face].length, 1, 'one camera a run: one face')
    assert.ok(isFace(asked[face][0], face, [0, 0, 0]), `the hall's face ${face}`)
    if (face < 5) {
      assert.equal(written(), writtenBefore, 'the distances read as they were')
      assert.equal(gpu.computePasses.length, filtered, 'the colours read as they were')
      assert.deepEqual(told.at(-1), 'due', 'the next image asked, a still view too')
    }
  }
  assert.equal(written(), writtenBefore + 1, 'the cube written once, whole')
  assert.ok(gpu.computePasses.length > filtered, 'its colours filtered once whole')
  assert.equal(told.at(-1), 'captured', 'the views drawn with it')
  assert.equal(captures.due(run), false, 'at rest: the porch was not reached')
  captures.dispose((held) => held.destroy())
})

test('a change outside every reach, or the capture’s own brightness, asks no face', async () => {
  const { captures, asked } = await madeCaptures()
  captures.touched(changedAt(40), run.captures)
  assert.equal(captures.due(run), false, 'outside every reach')
  const brighter = { ...run, revision: 2, captures: [{ ...hall, brightness: 3 }, porch] }
  assert.equal(captures.due(brighter), false, 'the records only')
  assert.equal(asked.length, 0)
  captures.dispose((held) => held.destroy())
})

test('the six faces of one capture are drawn before another’s, one face per image in all', async () => {
  const { captures, asked, image } = await madeCaptures()
  const everywhere = untouched()
  touch(everywhere, undefined)
  captures.touched(everywhere, run.captures)
  for (let at = 0; at < 12; at++) await image()
  assert.equal(asked.length, 12)
  assert.ok(asked.every((cameras) => cameras.length === 1))
  asked.forEach(([camera], at) =>
    assert.ok(isFace(camera, at % 6, at < 6 ? [0, 0, 0] : [10, 0, 0]), `run ${at}`),
  )
  assert.equal(captures.due(run), false, 'at rest')
  captures.dispose((held) => held.destroy())
})

test('a capture reached again while it is redone is redone once more after, from its first face', async () => {
  const { captures, asked, written, image } = await madeCaptures()
  const writtenBefore = written()
  captures.touched(changedAt(2), run.captures)
  for (let at = 0; at < 3; at++) await image()
  // The scene changes again halfway: the faces drawn go on, the cube is made whole, then all six again.
  captures.touched(changedAt(-2), run.captures)
  for (let at = 3; at < 6; at++) await image()
  assert.equal(written(), writtenBefore + 1, 'the first redo made whole, never restarted')
  assert.equal(captures.due(run), true, 'asked once more')
  for (let at = 6; at < 12; at++) await image()
  assert.equal(written(), writtenBefore + 2)
  asked.forEach(([camera], at) => assert.ok(isFace(camera, at % 6, [0, 0, 0]), `run ${at}`))
  assert.equal(captures.due(run), false, 'at rest')
  captures.dispose((held) => held.destroy())
})
