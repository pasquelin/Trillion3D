// The quad's runtime paced on a 120 Hz display, presenting into a host canvas that notes each
// texture taken from it: the paced image's slot tests' harness (`slot.ts`).
import assert from 'node:assert/strict'
import { HZ120 } from '../scale/scaleFit.fixture.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { skipsWebgpuFrame } from './interactiveFrame.ts'

/** A host canvas that notes, at each texture taken from it, the images then on the device of
 *  `seen.rt` (`gpuFramesInFlight`). */
export function notingCanvas(seen: { rt?: WebgpuPagesRuntime }) {
  const takes: number[] = []
  const take = () => {
    takes.push(seen.rt?.run.gpuFramesInFlight ?? -1)
    return { createView: () => ({}) }
  }
  const context = { configure() {}, unconfigure() {}, getCurrentTexture: take }
  const canvas = { width: 32, height: 32, getContext: () => context } as unknown
  return { canvas: canvas as HTMLCanvasElement, takes }
}

/** The quad's runtime presenting into a noting canvas (`takes`), paced on a 120 Hz display: each
 *  image put on the canvas `after` ticks after its frame. `tick(k, skips, left)` runs the loop's
 *  tick at refresh `k`, the pace leaving it out where it `skips`, the loop where it is `left` out,
 *  and gives the tick's takes. */
export async function slottedQuad(after: number) {
  const seen: { rt?: WebgpuPagesRuntime } = {},
    { canvas, takes } = notingCanvas(seen)
  const { rt } = await drawnQuad({ gpuCanvas: canvas })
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
