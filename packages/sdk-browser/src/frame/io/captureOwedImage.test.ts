// A capture that takes the slot puts the images the loop owes the canvas on it first, the frame
// held behind them sent (`captureAside`): while it holds the loop's frames no tick would put them
// there (`skipsWebgpuFrame`), and the canvas showed the image before them the capture's whole
// length. On the quad's runtime, paced on a 120 Hz display, presenting into a host canvas that
// notes the images on the device at each texture taken from it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HZ120 } from '../scale/scaleFit.fixture.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera, drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { NO_OVERRIDES } from '../backend/state/viewOverrides.ts'
import { surfaceRewritePipeline } from '../../lighting/deferred/surfaceOverride.ts'
import { skipsWebgpuFrame } from '../loop/interactiveFrame.ts'
import { holdsImage, owesPresent } from '../loop/slot.ts'
import { captureColorView } from './colorCapture.ts'
import { captureHdrViews } from './hdrCapture.ts'

/** The quad paced at `after` ticks a slot (`slot.test.ts`'s): `tick(k)` runs the loop's tick at
 *  refresh `k`, drawn; `takes` the images on the device at each texture taken from the canvas. */
async function slottedQuad(after: number) {
  const takes: number[] = [],
    seen: { rt?: WebgpuPagesRuntime } = {}
  const take = () => {
    takes.push(seen.rt?.run.gpuFramesInFlight ?? -1)
    return { createView: () => ({}) }
  }
  const context = { configure() {}, unconfigure() {}, getCurrentTexture: take }
  const canvas = { width: 32, height: 32, getContext: () => context } as unknown
  const { rt } = await drawnQuad({ gpuCanvas: canvas as HTMLCanvasElement })
  seen.rt = rt
  const { scale } = rt.views.main
  Object.defineProperty(scale, 'refreshMs', { value: HZ120 })
  Object.defineProperty(scale, 'presentsAfter', { value: after })
  Object.defineProperty(scale, 'skips', { value: () => false })
  const tick = (k: number) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { timeline: { currentTime: k * HZ120 } },
    })
    try {
      assert.equal(skipsWebgpuFrame(rt), false)
    } finally {
      if (previous) Object.defineProperty(globalThis, 'document', previous)
      else Reflect.deleteProperty(globalThis, 'document')
    }
  }
  return { rt, tick, takes }
}

test('an engine capture that takes the slot puts the paced image waiting for its slot on the canvas first, before its first await', async () => {
  const { rt, tick, takes } = await slottedQuad(4)
  await surfaceRewritePipeline(rt.gpu.device!).prepare()
  tick(0)
  renderWebgpuPages(rt, awayCamera())
  assert.equal(takes.length, 0, 'drawn, waiting for its slot four refreshes on')
  const revision = rt.run.imageRevision
  takes.length = 0
  const drawing = captureHdrViews(rt, {
    size: 8,
    cameras: [],
    overrides: { ...NO_OVERRIDES, roughness: { min: 1, range: 0 }, post: false },
    copy() {},
  })
  assert.equal(takes.length, 1, 'on the canvas as the slot is taken, never after the capture')
  assert.equal(rt.run.imageRevision, revision + 1)
  assert.ok(Number.isNaN(rt.run.presentDue), 'owed no more')
  await drawing
})

test('a page capture that takes the slot puts the image owed on the canvas, then sends the frame held behind it and puts its image on as well', async () => {
  const { rt, tick, takes } = await slottedQuad(2)
  tick(0)
  renderWebgpuPages(rt, awayCamera())
  tick(1)
  renderWebgpuPages(rt, camera())
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
  const sent = rt.run.gpuFramesInFlight
  takes.length = 0
  const capturing = captureColorView(rt, awayCamera(), { width: 16, height: 16 })
  assert.deepEqual(takes, [sent, sent + 1], 'the owed image, then the held one behind its work')
  assert.ok(!holdsImage(rt) && !owesPresent(rt), 'nothing held nor owed')
  assert.ok(Number.isNaN(rt.run.presentDue))
  await capturing
})
