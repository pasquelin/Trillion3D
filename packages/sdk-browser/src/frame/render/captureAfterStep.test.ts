// An engine capture due at the main image's submit is looked at there and started once the step
// that sent the image is over (`skyLightSubmitted`): a view drawn beside the image in that step is
// drawn, and a capture the page asks in that step takes the slot, the engine's waiting for it — no
// image of the step refused, the loop never stopped. Two looks in one step start it once; an image
// of the main view sent while a capture draws is looked at again once the slot is let go.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { families } from '../../session/host/families.ts'
import { surfaceRewritePipeline } from '../../lighting/deferred/surfaceOverride.ts'
import { NO_OVERRIDES } from '../backend/state/viewOverrides.ts'
import {
  addWebgpuView,
  removeWebgpuView,
  renderWebgpuView,
} from '../backend/state/persistentView.ts'
import { onView } from '../backend/state/viewSwitch.ts'
import { awayCamera, drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { captureAside } from '../io/captureAside.ts'
import { captureColorView } from '../io/colorCapture.ts'
import { captureHdrViews, type HdrViewsJob } from '../io/hdrCapture.ts'
import { skyLightSubmitted } from './encodeSkyLight.ts'
import { heldReflectionCaptures, reflectionCaptureHosts } from './reflectionCaptureState.ts'

// The effects' code, which a view's frame draws with, arrived.
await families.effects.load()

/** A reflection capture's job, its views' every surface rough, of no camera: the slot is read. */
const ROUGH: HdrViewsJob = {
  size: 8,
  cameras: [],
  overrides: { ...NO_OVERRIDES, roughness: { min: 1, range: 0 }, post: false },
  copy() {},
}

const SIZE = { width: 16, height: 16 }

/** The quad drawn, with one reflection capture always due whose run draws through the engine
 *  (`captureHdrViews`): its looks and runs counted, its drawing kept, the views it is asked to draw
 *  again for a capture due (`captureDue`) written down. */
async function quadWithCapture() {
  const { rt } = await drawnQuad()
  await surfaceRewritePipeline(rt.gpu.device!).prepare()
  const seen = { looks: 0, runs: 0, due: [] as number[], drawing: Promise.resolve() }
  const { gate } = rt.run
  const changed = gate.resourcesChanged.bind(gate)
  Object.assign(gate, {
    resourcesChanged: (cause: number) => {
      if (cause === CAUSE.captureDue) seen.due.push(cause)
      changed(cause)
    },
  })
  Object.assign(rt.context, {
    sceneReflectionCapture: { count: 1, revision: 1, values: [], recaptures: 0 },
  })
  const captures = {
    due: () => (seen.looks++, true),
    run: (host: { captureHdrViews: (job: HdrViewsJob) => Promise<void> }) => {
      seen.runs++
      return (seen.drawing = host.captureHdrViews(ROUGH))
    },
    recapture() {},
    dispose() {},
  }
  heldReflectionCaptures.set(rt, captures as never)
  reflectionCaptureHosts.set(rt, { captureHdrViews: (job) => captureHdrViews(rt, job) })
  return { rt, seen }
}

/** The step that sent the image over: what it queued runs. */
const stepOver = () => Promise.resolve()

test('a view drawn beside the main image whose look found a capture due is drawn in that step, the capture starting once it is over', async () => {
  const { rt, seen } = await quadWithCapture()
  const { view } = await addWebgpuView(rt, { rect: { x: 4, y: 4, width: 16, height: 8 } })
  // The main image's end, then the views of its frame, in one step (`createDrawFrame`).
  skyLightSubmitted(rt)
  assert.doesNotThrow(() => renderWebgpuView(rt, view, awayCamera(), 0), 'the view is drawn')
  assert.equal(rt.capture.capturing, false, 'no slot taken in the step of the image')
  await stepOver()
  assert.equal(rt.capture.capturing, true, 'the capture took it once the step was over')
  assert.equal(seen.runs, 1)
  await seen.drawing
  await removeWebgpuView(rt, view)
})

test('a page capture asked in the step of an image whose look found a capture due takes the slot; the engine capture waits and starts at the look after it', async () => {
  const { rt, seen } = await quadWithCapture()
  // `capture.buffer`: `world.render()`, then the page's capture, in one step.
  skyLightSubmitted(rt)
  const page = captureColorView(rt, awayCamera(), SIZE)
  await stepOver()
  assert.equal(seen.runs, 0, 'the slot held by the page: not run, never refused')
  assert.equal((await page).length, SIZE.width * SIZE.height * 4, 'the page has its pixels')
  assert.deepEqual(seen.due, [CAUSE.captureDue], 'let go: the views drawn once')
  skyLightSubmitted(rt)
  await stepOver()
  assert.equal(seen.runs, 1, 'the look of that image starts it')
  await seen.drawing
})

test('two images sent in one step start the capture they found due once, nothing left waiting', async () => {
  const { rt, seen } = await quadWithCapture()
  skyLightSubmitted(rt)
  skyLightSubmitted(rt)
  await stepOver()
  assert.equal(seen.looks, 2, 'each image looked at')
  assert.equal(seen.runs, 1, 'started once')
  await seen.drawing
  assert.equal(rt.capture.capturing, false)
  assert.deepEqual(seen.due, [], 'no capture waits for the slot: no view drawn for it')
})

test('the main view’s image sent while a capture draws — a frame held for its slot, sent at that capture’s first image — is looked at again once the slot is let go', async () => {
  const { rt, seen } = await quadWithCapture()
  // What the held frame's release does at the capture's first image (`releaseHeld`).
  const page = captureAside(rt, SIZE, async () => onView(rt, rt.views.main, skyLightSubmitted))
  await page
  assert.equal(seen.looks, 0, 'not looked at while another capture draws')
  assert.deepEqual(seen.due, [CAUSE.captureDue], 'let go: the views drawn once for it')
  skyLightSubmitted(rt)
  await stepOver()
  assert.equal(seen.runs, 1, 'the look of that image starts it')
  await seen.drawing
})
