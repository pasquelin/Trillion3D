// An engine capture due at the main image's submit is looked at there and started once the step
// that sent the image is over (`skyLightSubmitted`): a view drawn beside the image in that step is
// drawn, and a capture the page asks in that step takes the slot, the engine's waiting for it — no
// image of the step refused, the loop never stopped. Two looks in one step start it once; an image
// of the main view sent while a capture draws is looked at again once the slot is let go. What
// waits for an engine capture waits till its owner applied what it drew, and a flush waits out a
// capture its wait starts after another, settling once both are over.
import test, { type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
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
import { captureImage } from '../io/hostApi.ts'
import { skyLightSubmitted } from './encodeSkyLight.ts'
import { flushWebgpuPages } from './flush.ts'
import { heldReflectionCaptures, reflectionCaptureHosts } from './reflectionCaptureState.ts'
import { renderWebgpuPages } from './render.ts'

// The effects' code, which a view's frame draws with, arrived.
await families.effects.load()
// The reflection captures' code, whose look and start the image's submit calls, arrived.
await families.reflectionCaptures.load()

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
    due: () => {
      seen.looks++
      return true
    },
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

/** The quad's reflection capture due once, its run writing in `order` once it applied what it
 *  drew — after the slot is let go, as its cube is filtered and its records written. */
async function quadAppliesOnce(order: string[]) {
  const { rt, seen } = await quadWithCapture()
  Object.assign(heldReflectionCaptures.get(rt)!, {
    due: () => seen.runs === 0,
    run: async (host: { captureHdrViews: (job: HdrViewsJob) => Promise<void> }) => {
      seen.runs++
      await host.captureHdrViews(ROUGH)
      order.push('applied')
    },
  })
  return { rt, seen }
}

test('a read of the image asked while an engine capture draws waits till its owner applied it: the image read is drawn after, never before', async () => {
  const order: string[] = []
  const { rt, seen } = await quadAppliesOnce(order)
  skyLightSubmitted(rt)
  await stepOver()
  assert.equal(seen.runs, 1, 'the engine capture draws aside')
  // No image read back for the revision drawn: the read draws the image owed.
  rt.capture.capturedRevision = -1
  await captureImage(rt, (at) => (order.push('drawn'), renderWebgpuPages(rt, at)))
  assert.deepEqual([...new Set(order)], ['applied', 'drawn'], 'drawn once the capture was applied')
})

test('a flush that waits out a capture whose image starts an engine capture waits that one out too, then settles and reads', async (t: TestContext) => {
  const order: string[] = []
  const { rt, seen } = await quadAppliesOnce(order)
  const { bootstrapState } = rt.services
  const ensure = bootstrapState.ensure.bind(bootstrapState)
  t.mock.method(bootstrapState, 'ensure', () => (order.push('settled'), ensure()))
  // The page's capture, back to back with the engine's that the image drawn after it starts.
  const gate = createDeferred<void>()
  const page = captureAside(rt, SIZE, () => gate.promise)
  const flushing = flushWebgpuPages(rt)
  for (let k = 0; k < 20; k++) await new Promise((done) => setImmediate(done))
  order.push('ended')
  gate.resolve()
  await Promise.all([page, flushing])
  assert.equal(seen.runs, 1, 'the image after the page’s capture started the engine’s')
  assert.deepEqual(order, ['ended', 'applied', 'settled'], 'settled once both were over')
  assert.equal(rt.capture.capturedRevision, rt.run.imageRevision, 'the image settled after it read')
})

test('the main view’s image sent while a capture draws is not looked at then, but again once the slot is let go', async () => {
  const { rt, seen } = await quadWithCapture()
  // The main view's image sent from inside the capture's drawing, as `releaseHeld` would send one.
  const page = captureAside(rt, SIZE, async () => onView(rt, rt.views.main, skyLightSubmitted))
  await page
  assert.equal(seen.looks, 0, 'not looked at while another capture draws')
  assert.deepEqual(seen.due, [CAUSE.captureDue], 'let go: the views drawn once for it')
  skyLightSubmitted(rt)
  await stepOver()
  assert.equal(seen.runs, 1, 'the look of that image starts it')
  await seen.drawing
})
