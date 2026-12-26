// A cube capture is drawn aside between two images (`CubeCaptures.run`), its faces by a
// view of its own: the cube it makes is read by the next image, and nothing else asks one of a still
// view, which would keep the light of the cube before it until the camera moves. A capture made
// draws the views again once, lit with it (the cause `cubeCaptured`); a run that made none
// while another is due asks the look that starts it, once (`captureDue`); one refused for good with
// none due after it, or one that waits for the capture slot, asks nothing: the still view rests.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveCubeCapture } from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import type { SceneCaptureHost } from '../sky/kit.fixture.ts'
import { landedCaptures, oneHall as run } from './captureRedo.fixture.ts'

/** A host that draws the faces at once, or refuses them with `refusal`. */
const host = (refusal?: string): SceneCaptureHost => ({
  captureHdrViews: async () => {
    if (refusal) throw new Error(refusal)
  },
})

test('a capture made between two images draws the views again once, lit with it; one refused draws nothing', async () => {
  const { captures, told, failures, rests } = await landedCaptures()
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
  assert.deepEqual(rests, ['rested'], 'whoever waits for the ask is told')
  assert.equal(captures.due(run), false, 'refused for good: not due again, at rest')
  captures.dispose((held) => held.destroy())
})

test('a capture refused for good while another is due asks the look that starts it, once; the second made, the view rests', async () => {
  const { captures, told, failures } = await landedCaptures()
  const two = { ...run, captures: [...run.captures, resolveCubeCapture({ id: 'porch' })] }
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
  const { captures, told, failures } = await landedCaptures()
  assert.equal(captures.due(run), true)
  await captures.run(host('SURFACE_CAPTURE_BUSY: dispose the previous capture first'))
  assert.deepEqual(failures, [], 'not a failure')
  assert.deepEqual(told, [], 'no image asked: the slot asks it as it lets go')
  assert.equal(captures.due(run), true, 'still due')
  await captures.run(host())
  assert.deepEqual(told, ['captured'])
  captures.dispose((held) => held.destroy())
})

// The start that found the slot free runs it in its own step (`startCubeCapture`), and the
// drawing takes the slot at its call (`captureHdrViews`): an await between the two would leave the
// slot free for another capture started with it.
test('a run asks its host to draw in the step that starts it, before any await', async () => {
  const { captures } = await landedCaptures()
  assert.equal(captures.due(run), true)
  let asked = 0
  const drawing = captures.run({ captureHdrViews: async () => void asked++ })
  assert.equal(asked, 1, 'asked in the step of the look that found the slot free')
  await drawing
  captures.dispose((held) => held.destroy())
})

test('an ask made while a capture is drawn, which shows the scene before it, draws it once more', async () => {
  const { captures } = await landedCaptures()
  captures.due(run)
  await captures.run({ captureHdrViews: async () => void captures.recapture() })
  assert.equal(captures.made, 1, 'the cube read meanwhile')
  assert.equal(captures.due(run), true, 'due once more')
  assert.equal(captures.whole, false)
  await captures.run(host())
  assert.equal(captures.due(run), false)
  assert.equal(captures.whole, true)
  captures.dispose((held) => held.destroy())
})

// With the captures' diffuse light on, the lighting reads it from every cube or from none: a cube asked again holds its own until the
// one that replaces it is made, so the diffuse light never drops out between the ask and the last cube.
test('the captures asked again, their diffuse light is read on until each is replaced', async () => {
  const { gpu, captures } = await landedCaptures()
  const records = () =>
    gpu.writes.findLast(({ buffer }) => buffer.label === 'Trillion3D cube capture records')!
  /** Whether the lighting reads the captures' diffuse light: the third word of the records' header. */
  const lit = () => new Float32Array(records().data.slice().buffer)[2]
  const two = {
    ...run,
    captures: [...run.captures, resolveCubeCapture({ id: 'porch' })],
    settings: { ...run.settings, cubeCaptureDiffuse: true },
  }
  for (let made = 0; made < 2; made++) {
    captures.due(two)
    await captures.run(host())
  }
  assert.equal(lit(), 1, 'both made')
  captures.recapture()
  assert.equal(captures.due(two), true, 'asked again')
  assert.equal(lit(), 1, 'at the ask')
  await captures.run(host())
  assert.equal(lit(), 1, 'one replaced')
  await captures.run(host())
  assert.equal(lit(), 1, 'both replaced')
  // A cube made without its diffuse light gives none.
  const plain = { ...run, settings: { ...run.settings, cubeCaptureDiffuse: false } }
  const later = await landedCaptures()
  later.captures.due(plain)
  await later.captures.run(host())
  later.captures.due({ ...plain, settings: two.settings })
  const last = later.gpu.writes.findLast(
    ({ buffer }) => buffer.label === 'Trillion3D cube capture records',
  )!
  assert.equal(new Float32Array(last.data.slice().buffer)[2], 0, 'a cube without it: none read')
  captures.dispose((held) => held.destroy())
  later.captures.dispose((held) => held.destroy())
})
