// Why each image was drawn or held (`world.diagnostic.why`): the hold records each image's verdict,
// the reason it decided by, its unsettled work, the term that drew a quiet view and its causes
// (`whyCauses.test.ts`) into the world's record, and only while a reader is open (`record.ts`,
// `image.ts`, `window.ts`). The real bricks: `holdWebgpuFrame` on a settled runtime, the gate's
// origins, the sky's clouds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import {
  drawFinalImage,
  establishedRt,
  keptImage,
  temporalRt,
} from '../../frame/loop/hold.fixture.ts'
import { holdFrame } from '../../frame/loop/holdFrame.fixture.ts'
import { holdWebgpuFrame, imageNotDrawn } from '../../frame/loop/hold.ts'
import { deferredLightingHarness } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { createWhyRecord, stampCause } from './record.ts'
import { openWhy } from './window.ts'
import { CAUSE, DRAWN_BECAUSE, NOT_DRAWN, WHY_CAUSES } from './names.ts'
import { worldDiagnostic } from '../../session/world/handles.ts'
import { applySkyToRuntime, skyStateOf } from '../../modules/sky/kit.fixture.ts'
import { SCENE, word } from '../../frame/render/skyFollow.fixture.ts'
import { DEFAULT_SKY_QUALITY } from '../../../../sdk-core/src/modules/sky/engine.ts'
import { skyAtQuality } from '../../../../sdk-core/src/modules/sky/kit.fixture.ts'
import { imagesSinceChange } from '../../frame/render/noiseFrame.ts'
import { taaForgettingImages, taaHistoryImages } from '../../post/taa/landing.ts'
import { stochasticPhase } from '../../post/taa/frameState.ts'
import { families } from '../../session/host/families.ts'

installGpuGlobals()
// The clouds' drift a quiet view is drawn again for is the sky's code's (`cloudsMoved`), read
// through its family.
await families.sky.load()

/** A role's counts with none of any name. */
const NONE = { verdicts: {}, reasons: {}, terms: {}, causes: {} }

test('the cause and reason tables name each origin once', () => {
  assert.equal(new Set(WHY_CAUSES).size, WHY_CAUSES.length)
  assert.equal(new Set(DRAWN_BECAUSE).size, DRAWN_BECAUSE.length)
})

test('closed, the frame path records nothing: no ring, no count, no stamp; the verdict is still published', () => {
  const { rt, device, why } = establishedRt()
  stampCause(why, CAUSE.invalidate)
  assert.equal(holdFrame(rt, device), true, 'still: held')
  rt.run.gate.movedInPlace(CAUSE.posesMoved)
  assert.equal(holdFrame(rt, device), false, 'the scene moved: drawn')
  assert.deepEqual([why.ring.rows, why.ring.filed, why.bumps, why.progressAt], [null, 0, 0, -1])
  assert.ok(why.counts.every((count) => count === 0) && why.stamps.every((at) => at === 0))
  assert.deepEqual([rt.run.frameVerdict, rt.run.drawnBecause], ['drawn', 'scene'])
  // A reader opened then closed: the frames record nothing more, and a cause is not stamped.
  openWhy(why).close()
  keptImage(rt)
  holdFrame(rt, device)
  rt.run.gate.resourcesChanged(CAUSE.pageLanded)
  assert.deepEqual([why.ring.filed, why.bumps, why.ring.starts.length], [0, 0, 0])
})

test('an image a measurement forces is the one the view would hold still, drawn for `forced`, its verdict the hold’s; a capture never', () => {
  const { rt, device, why } = establishedRt()
  const reader = openWhy(why),
    release = rt.timing.forced.ask(1)
  assert.equal(holdFrame(rt, device), false, 'drawn')
  // A partition's load blocks on slow streaming: the images are withheld (`followFirstImage`).
  rt.run.imageWithheld = true
  holdFrame(rt, device)
  rt.run.imageWithheld = false
  release()
  assert.equal(holdFrame(rt, device), true, 'released: held')
  rt.timing.forced.ask(1)
  rt.capture.capturing = true
  holdFrame(rt, device)
  assert.deepEqual(
    reader.read()!.images.map(({ verdict, because }) => [verdict, because]),
    [
      ['drawn', 'forced'],
      ['withheld', 'forced'],
      ['still', null],
      // A capture is drawn for its term, as with no measurement.
      ['drawn', 'capturing'],
    ],
  )
})

test('a still view records the image held as still, drawn for nothing, moved by nothing', () => {
  const { rt, device, why } = establishedRt()
  const reader = openWhy(why)
  assert.equal(holdFrame(rt, device), true)
  const window = reader.read()!
  assert.deepEqual(window.images, [
    {
      ...{ frame: rt.run.frame, viewImage: rt.run.viewImages, image: 41, atMs: 61_234 },
      ...{ view: 0, role: 'main' },
      ...{ verdict: 'still', because: null },
      ...{
        reasons: [],
        term: null,
        causes: [],
        answer: null,
        retryInMs: null,
        compile: null,
        notDrawn: null,
      },
    },
  ])
  assert.deepEqual([window.frames, window.progress], [{ from: 0, to: 0 }, null], 'no temporal pass')
  assert.deepEqual(window.counts, { main: { ...NONE, verdicts: { still: 1 } } })
  // Read again: the window opens on the images since, none.
  assert.deepEqual(Object.values(reader.read()!), [null, [], {}, null])
})
test('the frames a window spans are all it counts, the images past its details included', () => {
  const { rt, device, why } = establishedRt()
  const reader = openWhy(why)
  for (let i = 0; i < 600; i++) {
    rt.run.frame++
    holdFrame(rt, device)
  }
  const { frames, images, counts } = reader.read()!
  assert.deepEqual([frames, images.length], [{ from: 0, to: 599 }, 512])
  assert.deepEqual([images.at(-1)!.frame, counts.main?.verdicts], [rt.run.frame, { still: 600 }])
})

test('only the establishment’s final image is `noiseFinal`: an image drawn at a phase of the noise before it is `drawn`', () => {
  const { rt, frame } = temporalRt()
  const { device } = deferredLightingHarness()
  // A whole history: the establishment ends once the history has forgotten the view before it.
  Object.assign(frame, { hasHistory: true, accumulated: 22, sample: 0 })
  const reader = openWhy(rt.run.gate.why!)
  drawFinalImage(rt, device)
  const images = reader.read()!.images
  assert.deepEqual(
    [
      images.at(-1)!.verdict,
      images.at(-1)!.because,
      images.slice(0, -1).map(({ verdict }) => verdict),
    ],
    ['noiseFinal', 'noisePhase', images.slice(0, -1).map(() => 'drawn')],
  )
  // The clock within a cycle of its phases again, its final image not drawn yet: drawn for its
  // phase, no final image.
  Object.assign(rt.run.gate.hold.noise, { final: false, sampleAt: stochasticPhase(frame) })
  assert.equal(holdFrame(rt, device), false)
  assert.deepEqual([rt.run.frameVerdict, rt.run.drawnBecause], ['drawn', 'noisePhase'])
  Object.assign(rt.run, { imageWithheld: true })
  rt.run.gate.movedInPlace(CAUSE.posesMoved)
  assert.equal(holdFrame(rt, device), false)
  assert.deepEqual([rt.run.frameVerdict, rt.run.drawnBecause], ['withheld', 'scene'])
})

test('the clouds a wind drifts record the term `clouds` on every image of a quiet view', () => {
  // A world paused at 5 s: its view's images drawn at that time (`keptImage`), the clouds long
  // since settled.
  const now = Float64Array.of(5)
  const { rt, device, why } = establishedRt((rt) => {
    applySkyToRuntime(rt, word({ clouds: true }), SCENE)
    skyStateOf(rt)!.sky = skyAtQuality(word({ clouds: true }), DEFAULT_SKY_QUALITY)
    Object.assign(rt.gpu, { clouds: { last: { drawn: true, images: 99 } } })
    rt.context.worldClock = now
  })
  assert.equal(holdFrame(rt, device), true, 'a paused world: held')
  const reader = openWhy(why)
  now[0] = 5.5
  assert.equal(holdFrame(rt, device), false, 'its time moved: the wind drifts them')
  const window = reader.read()!
  assert.deepEqual(
    window.images.map(({ verdict, term }) => [verdict, term]),
    [['drawn', 'clouds']],
  )
  assert.deepEqual(window.counts.main?.terms, { clouds: 1 })
  assert.equal(rt.run.drawnBecause, 'clouds')
})

test('the frame-difference view records the term `frameDifference`: it draws every image', () => {
  const { rt, device, why } = establishedRt()
  const reader = openWhy(why)
  Object.assign(rt.run, { diagnostic: 'frame-difference' })
  assert.equal(holdFrame(rt, device), false)
  assert.deepEqual(
    reader.read()!.images.map(({ verdict, term, causes }) => [verdict, term, causes]),
    [['drawn', 'frameDifference', []]],
  )
  assert.equal(rt.run.drawnBecause, 'frameDifference')
})

test('an image a term asked and that was not drawn counts no term: none drew it', () => {
  const { rt, device, why } = establishedRt()
  const reader = openWhy(why)
  Object.assign(rt.run, { diagnostic: 'frame-difference' })
  assert.equal(holdWebgpuFrame(rt, device), false, 'asked by its term')
  imageNotDrawn(rt, NOT_DRAWN.targets)
  const window = reader.read()!
  assert.deepEqual(
    window.images.map(({ verdict, term, notDrawn }) => [verdict, term, notDrawn]),
    [['notDrawn', 'frameDifference', 'targets']],
    'the row keeps the term it was asked by',
  )
  assert.equal(window.counts.main?.terms.frameDifference, undefined, 'counted as drawn by none')
  assert.deepEqual(window.counts.main?.verdicts, { notDrawn: 1 })
})

test('the progress is what the hold compared, read before the image drawn moves the clock', () => {
  const { rt, frame } = temporalRt()
  const { device } = deferredLightingHarness()
  Object.assign(frame, { hasHistory: true, accumulated: 5, sample: 5 % frame.phases })
  const reader = openWhy(rt.run.gate.why!)
  assert.equal(imagesSinceChange(rt.run), Infinity, 'a view that never changed: read `null`')
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'taaConverging')
  assert.deepEqual(reader.read()!.progress, {
    sinceChange: null,
    forgetting: taaForgettingImages(frame, 64, 64),
    images: 5,
    needed: taaHistoryImages(frame, 64, 64),
  })
})

test('the progress is what the temporal pass compared: an image of a view that moved, which asks no term, has none', () => {
  const { rt, frame } = temporalRt()
  const { device } = deferredLightingHarness()
  Object.assign(frame, { hasHistory: true, accumulated: 5, sample: 5 % frame.phases })
  const reader = openWhy(rt.run.gate.why!)
  rt.run.gate.movedInPlace(CAUSE.posesMoved)
  assert.equal(holdFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'scene')
  assert.equal(reader.read()!.progress, null, 'the hold compared no convergence')
})

test('two readers keep windows of their own; the record stops with the last one closed', () => {
  const { rt, device, why } = establishedRt()
  const first = openWhy(why)
  holdFrame(rt, device)
  const second = openWhy(why)
  holdFrame(rt, device)
  assert.deepEqual([first.read()!.images.length, second.read()!.images.length], [2, 1])
  first.close()
  holdFrame(rt, device)
  assert.equal(first.read(), null, 'closed: nothing to read')
  assert.deepEqual(second.read()!.counts.main?.verdicts, { still: 1 })
  second.close()
  holdFrame(rt, device)
  assert.deepEqual([why.ring.starts.length, why.ring.filed], [0, 3])
})

test('a reader dropped unclosed is closed once collected: the frames stop recording, it counts none', async () => {
  const why = createWhyRecord()
  ;(() => void openWhy(why))()
  assert.deepEqual([why.ring.starts.length, why.readers.length], [1, 1])
  await collectUntil(() => !why.ring.starts.length)
  assert.deepEqual([why.ring.starts.length, why.readers.length], [0, 0])
})

test('the world’s reader arrives with the diagnostics family, over the world’s record', async () => {
  const diagnostic = worldDiagnostic(() => null)
  const { why } = diagnostic
  const reader = await diagnostic.handle.why.open()
  assert.equal(why.ring.starts.length, 1, 'open: the frames record')
  stampCause(why, CAUSE.invalidate)
  assert.equal(why.stamps[CAUSE.invalidate], why.bumps, 'the page’s ask, stamped')
  reader.close()
  diagnostic.close()
  assert.equal(why.ring.starts.length, 0)
})
