// A reflection capture is drawn aside between two images (`ReflectionCaptures.run`), its faces by a
// view of its own: the cube it makes is read by the next image, and nothing else asks one of a still
// view, which would keep the light of the cube before it until the camera moves. A capture made
// draws the views again once, lit with it (the cause `reflectionCaptured`); a run that made none
// while another is due asks the look that starts it, once (`captureDue`); one refused for good with
// none due after it, or one that waits for the capture slot, asks nothing: the still view rests.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { REFLECTION_CAPTURE_RULES } from '../../../../sdk-core/src/contracts/reflectionCaptureOptions.ts'
import { resolveReflectionCapture } from '../../../../sdk-core/src/scene/reflectionCapture/contracts.ts'
import type { SceneCaptureHost } from '../../modules/sky/skyLight/captureScene.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { createReflectionCaptures } from './capture.ts'

const settings = resolveSettings(REFLECTION_CAPTURE_RULES, {})
const run = { revision: 1, captures: [resolveReflectionCapture({ id: 'hall' })], settings }

/** A host that draws the faces at once, or refuses them with `refusal`. */
const host = (refusal?: string): SceneCaptureHost => ({
  captureHdrViews: async () => {
    if (refusal) throw new Error(refusal)
  },
})

/** Captures on a gated device, their programs landed, what they tell written down in order. */
async function capturesTold() {
  const { device, land } = gatedDevice()
  const told: string[] = []
  const failures: unknown[] = []
  const captures = createReflectionCaptures(device, {
    failed: (error) => failures.push(error),
    landed: () => {},
    captured: () => void told.push('captured'),
    due: () => void told.push('due'),
  })
  for (let tries = 0; tries < 5 && pipelinesCompiling(device); tries++) await land()
  return { captures, told, failures }
}

test('a capture made between two images draws the views again once, lit with it; one refused draws nothing', async () => {
  const { captures, told, failures } = await capturesTold()
  assert.equal(captures.due(run), true, 'due once its programs are compiled')
  assert.deepEqual(told, [], 'nothing made yet')
  await captures.run(host())
  assert.deepEqual(failures, [])
  assert.equal(captures.made, 1, 'made')
  assert.deepEqual(told, ['captured'], 'the views drawn again with it, a still one too')
  assert.equal(captures.due(run), false, 'nothing due: at rest')
  captures.recapture()
  assert.equal(captures.due(run), true, 'asked again')
  await captures.run(host('SURFACE_PAGES_NOT_RESIDENT: a page the host does not give'))
  assert.deepEqual(told, ['captured'], 'refused, none due after it: nothing drawn again')
  assert.equal(captures.due(run), false, 'refused for good: not due again, at rest')
  captures.dispose((held) => held.destroy())
})

test('a capture refused for good while another is due asks the look that starts it, once; the second made, the view rests', async () => {
  const { captures, told, failures } = await capturesTold()
  const two = { ...run, captures: [...run.captures, resolveReflectionCapture({ id: 'porch' })] }
  assert.equal(captures.due(two), true)
  await captures.run(host('SURFACE_GPU_COVERAGE_INCOMPLETE'))
  assert.equal(failures.length, 1, 'said once')
  assert.deepEqual(told, ['due'], 'the views drawn once, a still one too: its look starts the next')
  // The image that look draws: the second is due and made.
  assert.equal(captures.due(two), true, 'the second due at that look')
  await captures.run(host())
  assert.equal(captures.made, 1, 'the second made')
  assert.deepEqual(told, ['due', 'captured'], 'drawn again with it')
  // The image that redraw draws: nothing is due, nothing asked — two images in all, then rest.
  assert.equal(captures.due(two), false, 'at rest')
  await captures.run(host())
  assert.deepEqual(told, ['due', 'captured'], 'no image asked at rest')
  captures.dispose((held) => held.destroy())
})

test('a capture refused while the slot is held asks nothing itself: it waits, due at the next look', async () => {
  const { captures, told, failures } = await capturesTold()
  assert.equal(captures.due(run), true)
  await captures.run(host('SURFACE_CAPTURE_BUSY: dispose the previous capture first'))
  assert.deepEqual(failures, [], 'not a failure')
  assert.deepEqual(told, [], 'no image asked: the slot asks it as it lets go')
  assert.equal(captures.due(run), true, 'still due')
  await captures.run(host())
  assert.deepEqual(told, ['captured'])
  captures.dispose((held) => held.destroy())
})

// The start that found the slot free runs it in its own step (`startReflectionCapture`), and the
// drawing takes the slot at its call (`captureHdrViews`): an await between the two would leave the
// slot free for another capture started with it.
test('a run asks its host to draw in the step that starts it, before any await', async () => {
  const { captures } = await capturesTold()
  assert.equal(captures.due(run), true)
  let asked = 0
  const drawing = captures.run({ captureHdrViews: async () => void asked++ })
  assert.equal(asked, 1, 'asked in the step of the look that found the slot free')
  await drawing
  captures.dispose((held) => held.destroy())
})
