// The paced image's slot on the quad's runtime, drawn through the composition into a host canvas
// that notes each texture taken from it (`slot.ts`, `../framePace.ts`): the loop's ticks on the
// document's timeline, the pace's slot and its left-out ticks set by the test.
import test from 'node:test'
import assert from 'node:assert/strict'
import { HZ120 } from '../scale/scaleFit.fixture.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { awayCamera, drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { skipsWebgpuFrame } from './interactiveFrame.ts'
import { holdsImage } from './slot.ts'

/** The quad's runtime presenting into a host canvas that notes, at each texture taken from it, the
 *  images then on the device (`gpuFramesInFlight`), paced on a 120 Hz display: each image put on
 *  the canvas `after` ticks after its frame. `tick(k, skips, left)` runs the loop's tick at refresh
 *  `k`, the pace leaving it out where it `skips`, the loop where it is `left` out, and gives the
 *  tick's takes. */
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
  const tick = (k: number, skips: boolean, left = skips) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'document'),
      timeline = { currentTime: k * HZ120 }
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { timeline } })
    Object.defineProperty(scale, 'skips', { configurable: true, value: () => skips })
    takes.length = 0
    try {
      assert.equal(skipsWebgpuFrame(rt), left)
    } finally {
      if (previous) Object.defineProperty(globalThis, 'document', previous)
      else Reflect.deleteProperty(globalThis, 'document')
    }
    return takes.slice()
  }
  return { rt, tick, takes }
}

test('a paced frame drawn through the composition takes no canvas texture: the loop puts its image on the canvas at its slot', async () => {
  // Paced at five refreshes: drawn at refresh 0, refreshes 1 to 4 left out.
  const { rt, tick, takes } = await slottedQuad(4)
  tick(0, false)
  // A camera moved: the frame is drawn, composed, submitted.
  renderWebgpuPages(rt, awayCamera())
  assert.equal(takes.length, 0, 'its frame takes no canvas texture')
  for (let k = 1; k < 4; k++) assert.equal(tick(k, true).length, 0, `nothing at refresh ${k}`)
  assert.equal(tick(4, true).length, 1, 'put on the canvas at refresh 4, the last of its slot')
  assert.equal(tick(5, false).length, 0, 'once')
  // Two images on the device: the loop begins no third, whatever the pace (`deviceSaturated`).
  rt.run.gpuFramesInFlight = 2
  tick(6, false, true)
})

test('a frame drawn before the last image went on the canvas holds its submit till that present, then follows it', async () => {
  // The images a refresh later (`framePace.ts` `late`): each on the canvas two ticks after its
  // frame, a frame begun a tick after the one before.
  const { rt, tick, takes } = await slottedQuad(2)
  tick(0, false)
  renderWebgpuPages(rt, awayCamera())
  const sent = rt.run.gpuFramesInFlight
  assert.deepEqual(tick(1, false), [], 'the image owed at refresh 2 is not put on the canvas early')
  renderWebgpuPages(rt, camera())
  assert.ok(holdsImage(rt), 'the frame drawn at refresh 1 holds its submit')
  assert.equal(rt.run.gpuFramesInFlight, sent, 'none of its work reached the device')
  assert.deepEqual(takes, [], 'nor the canvas')
  assert.deepEqual(tick(2, true), [sent], 'the owed image on the canvas at refresh 2, ahead of it')
  assert.ok(!holdsImage(rt), 'the held frame sent there')
  assert.equal(rt.run.gpuFramesInFlight, sent + 1, 'behind that present')
  assert.equal(tick(3, true).length, 1, 'its own image on the canvas at its slot, refresh 3')
})
