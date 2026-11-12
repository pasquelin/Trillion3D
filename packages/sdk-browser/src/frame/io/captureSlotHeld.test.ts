// The capture slot is held from the step that checks it to its release, on every path that takes it
// (`captureSlot.ts`). An engine capture takes it at its call: a second asked in that step is refused
// (`SURFACE_CAPTURE_BUSY`) and the frame's look waits for it, so two captures never draw aside at
// once; one asked before the program that rewrites its surfaces landed is refused at its call, no
// slot taken nor image held for that compile. A capture drawn aside lets it go as it ends, done or
// refused, drawing the views once for an engine capture that waited (`captureDue`). A
// `capture.surface` result takes it over before its drawing lets it go, and its dispose draws the
// views once.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { surfaceRewritePipeline } from '../../lighting/deferred/surfaceOverride.ts'
import type { DiagnosticMode } from '../../../../sdk-core/src/diagnostic/views.ts'
import { NO_OVERRIDES, showDiagnostic } from '../backend/state/viewOverrides.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { captureAside } from './captureAside.ts'
import { captureHdrViews, type HdrViewsJob } from './hdrCapture.ts'
import { captureSlotFree, captureSlotTaken } from './captureSlot.ts'
import { captureSurfaceView } from './surfaceCapture.ts'
import { stampMainImage } from '../prepare/timing.ts'

/** The quad drawn, the views it is asked to draw again for a capture due (`captureDue`) written
 *  down, every cause still handed to its gate. */
async function quadAsked() {
  const { rt } = await drawnQuad()
  const due: number[] = []
  const { gate } = rt.run
  const changed = gate.resourcesChanged.bind(gate)
  Object.assign(gate, {
    resourcesChanged: (cause: number) => {
      if (cause === CAUSE.captureDue) due.push(cause)
      changed(cause)
    },
  })
  return { rt, due }
}

const SIZE = { width: 16, height: 16 }

/** A reflection capture's job, its views' every surface rough (the surfaces' rewrite drawn with),
 *  of no camera: what is read here is the slot. */
const ROUGH: HdrViewsJob = {
  size: 8,
  cameras: [],
  overrides: { ...NO_OVERRIDES, roughness: { min: 1, range: 0 }, post: false },
  copy() {},
}

test('an engine capture takes the slot at its call: a second asked in that step is refused, the look waits, and the end draws the views once', async () => {
  const { rt, due } = await quadAsked()
  // Its programs landed, as the captures' look waits for them.
  await surfaceRewritePipeline(rt.gpu.device!).prepare()
  // All in one step, as one submit asks them: a reflection capture, another, the sky light's look.
  const first = captureHdrViews(rt, ROUGH)
  assert.equal(captureSlotTaken(rt.capture), true, 'taken at the call, in the step of its check')
  const second = captureHdrViews(rt, ROUGH)
  assert.equal(captureSlotFree(rt), false, 'a captured scene due at that submit waits for it')
  await assert.rejects(second, /SURFACE_CAPTURE_BUSY/, 'never two captures aside at once')
  await first
  assert.equal(captureSlotTaken(rt.capture), false, 'let go once it ends')
  assert.deepEqual(
    due,
    [CAUSE.captureDue],
    'the views drawn once, whose look starts the one waiting',
  )
})

test('an engine capture asked before the surface rewrite landed is refused at its call, no slot taken and no image held for it; once it landed, the capture takes the slot', async () => {
  const { rt } = await quadAsked()
  const rewrite = surfaceRewritePipeline(rt.gpu.device!)
  const early = captureHdrViews(rt, ROUGH)
  assert.equal(captureSlotTaken(rt.capture), false, 'no slot taken for the compile')
  assert.equal(rt.capture.capturing, false, 'no image of the loop held for it')
  await assert.rejects(early, /CAPTURE_NOT_READY/, 'refused, asked again at a later look')
  assert.equal(rewrite.ready, false, 'its refusal compiles nothing: the captures compile it ahead')
  await rewrite.prepare()
  const drawing = captureHdrViews(rt, ROUGH)
  assert.equal(captureSlotTaken(rt.capture), true, 'landed: the slot taken at the call')
  await drawing
  assert.equal(captureSlotTaken(rt.capture), false)
})

test('an engine capture asked in the frame a capture drew no image in is refused at its call, no slot taken; the next frame asks it again', async () => {
  const { rt } = await quadAsked()
  await surfaceRewritePipeline(rt.gpu.device!).prepare()
  // As a capture that drew no image for a camera leaves the engine (`hdrCapture.ts`).
  rt.capture.undrawnAt = rt.timing.mainImage
  const again = captureHdrViews(rt, ROUGH)
  assert.equal(captureSlotTaken(rt.capture), false, 'no slot taken: a wait’s image starts nothing')
  await assert.rejects(again, /^Error: CAPTURE_NOT_READY: no frame since/, 'asked again later')
  // The next frame (`drawFrame`).
  stampMainImage(rt)
  const drawing = captureHdrViews(rt, ROUGH)
  assert.equal(captureSlotTaken(rt.capture), true, 'that frame’s look takes the slot')
  await drawing
})

test('a capture drawn aside holds the slot while it draws and lets it go as it ends, done or refused, drawing the views once for an engine capture that waited', async () => {
  const { rt, due } = await quadAsked()
  const drawing = captureAside(rt, SIZE, async () => {})
  assert.equal(captureSlotFree(rt), false, 'held: an engine capture due now waits')
  assert.deepEqual(due, [], 'nothing asked while it draws')
  await drawing
  assert.deepEqual(due, [CAUSE.captureDue], 'let go: the views drawn once, whose look starts it')
  assert.equal(captureSlotFree(rt), true, 'that look finds the slot free')
  const refused = captureAside(rt, SIZE, async () => {
    throw new Error('CAPTURE_REFUSED_HERE')
  })
  assert.equal(captureSlotFree(rt), false)
  await assert.rejects(refused, /CAPTURE_REFUSED_HERE/)
  assert.deepEqual(due, [CAUSE.captureDue, CAUSE.captureDue], 'refused: let go all the same, once')
  assert.equal(captureSlotTaken(rt.capture), false)
})

test('a surface capture’s result takes the slot over before its drawing lets it go; its dispose draws the views once for an engine capture that waited', async () => {
  const { rt, due } = await quadAsked()
  const taking = captureSurfaceView(rt, camera(), SIZE)
  assert.equal(captureSlotFree(rt), false, 'held from the call: an engine capture due now waits')
  const surface = await taking
  assert.deepEqual(due, [], 'the result holds the slot as the drawing ends: never free between')
  assert.equal(captureSlotFree(rt), false, 'kept: an engine capture still waits')
  surface.dispose()
  assert.deepEqual(due, [CAUSE.captureDue], 'disposed: the views drawn once, whose look starts it')
  assert.equal(captureSlotFree(rt), true, 'that look finds the slot free')
})

test('a surface capture whose session closes as its drawing ends is refused, its result disposed, never handed over', async () => {
  const closing = new AbortController()
  const { rt } = await drawnQuad({ signal: closing.signal })
  // The session closes in the step its result is kept, before the drawing lets its view go.
  let kept: unknown
  Object.defineProperty(rt.capture, 'surfaceCapture', {
    get: () => kept,
    set(next: unknown) {
      kept = next
      if (next) closing.abort()
    },
  })
  await assert.rejects(captureSurfaceView(rt, camera(), SIZE), { name: 'AbortError' })
  assert.equal(kept, undefined, 'its result disposed: the slot let go')
  assert.equal(captureSlotTaken(rt.capture), false)
})

test('a surface capture draws the beauty while the world shows a diagnostic view, and one the world sets as it draws stands once it ends', async () => {
  const { rt } = await quadAsked()
  // The world's mode, written as `Engine.setDiagnostic` writes it.
  const show = (mode: DiagnosticMode) => showDiagnostic(rt.run, rt.views.active.overrides, mode)
  show('wireframe')
  // The mode each round and each image of the capture's view reads as it adopts its cut.
  const drawn: DiagnosticMode[] = []
  const { services } = rt
  const adopt = services.adoptViewCut
  Object.assign(services, {
    adoptViewCut() {
      if (rt.views.active !== rt.views.main) {
        // The world sets another view as the capture draws.
        if (!drawn.length) show('xray')
        drawn.push(rt.run.diagnostic)
      }
      return adopt()
    },
  })
  const surface = await captureSurfaceView(rt, camera(), SIZE)
  surface.dispose()
  assert.ok(drawn.length > 0, 'the premise: the capture’s view drawn')
  assert.deepEqual(new Set(drawn), new Set(['beauty']), 'drawn as the scene is, whatever is shown')
  assert.equal(rt.run.diagnostic, 'xray', 'the mode the world set, never undone by the capture')
})
