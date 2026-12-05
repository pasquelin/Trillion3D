// The quad's runtime paced on a 120 Hz display, presenting into a host canvas that notes each
// texture taken from it: the paced image's slot tests' harness (`slot.ts`); and that runtime with a
// frame holding its submit, the textures its owed image is drawn aside into followed
// (`owedAside.ts`).
import assert from 'node:assert/strict'
import { HZ120 } from '../scale/scaleFit.fixture.ts'
import { awayCamera, drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { destroyAllRetired } from '../../gpu/core/frameRetire.ts'
import { skipsWebgpuFrame } from './interactiveFrame.ts'
import { holdsImage } from './slot.ts'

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
 *  and gives the tick's takes. `options`, the context's beside its canvas (a why record). */
export async function slottedQuad(after: number, options: Partial<EngineContext> = {}) {
  const seen: { rt?: WebgpuPagesRuntime } = {},
    { canvas, takes } = notingCanvas(seen)
  const { rt } = await drawnQuad({ ...options, gpuCanvas: canvas })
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

/** The quad paced two ticks a slot, its image owed at refresh 2 and the frame drawn at refresh 1
 *  holding its submit (`slot.test.ts`), its pace holding its frames' submits (`regime`):
 *  `received`, what the device takes from then on, a submit at a time — `canvas` where it puts an
 *  image on the canvas, `held` where it carries the held frame's work —, and `asides`, the textures
 *  the owed image is drawn aside into (`asidesOf`). */
export async function holding() {
  const quad = await slottedQuad(2)
  regime(quad.rt, true)
  quad.tick(0, false)
  renderWebgpuPages(quad.rt, awayCamera())
  quad.tick(1, false)
  renderWebgpuPages(quad.rt, camera())
  assert.ok(holdsImage(quad.rt), 'the frame drawn at refresh 1 holds its submit')
  quad.takes.length = 0
  const received: string[] = [],
    part = quad.rt.run.owed!.part!,
    finish = part.finish.bind(part),
    { queue } = quad.rt.gpu.device!,
    submit = queue.submit.bind(queue)
  let held: GPUCommandBuffer | undefined,
    taken = 0
  part.finish = (descriptor?: GPUCommandBufferDescriptor) => (held = finish(descriptor))
  queue.submit = (buffers: Iterable<GPUCommandBuffer>) => {
    const list = Array.from(buffers),
      what = [quad.takes.length > taken ? 'canvas' : '', held && list.includes(held) ? 'held' : '']
    taken = quad.takes.length
    if (what.join('')) received.push(what.filter(Boolean).join(' '))
    submit(list)
  }
  return { ...quad, received, asides: asidesOf(quad.rt) }
}

/** The pace of `rt` holding its frames' submits (`ScaleControl.holdsSubmits`), or not. */
export const regime = (rt: WebgpuPagesRuntime, holds: boolean) =>
  Object.defineProperty(rt.views.main.scale, 'holdsSubmits', { configurable: true, value: holds })

/** The textures the owed image is drawn aside into on `rt`'s device from now on (`owedAside.ts`),
 *  each with whether it was destroyed: one let go is retired, destroyed once what was retired is
 *  (`settled`). */
export function asidesOf(rt: WebgpuPagesRuntime) {
  const device = rt.gpu.device!,
    create = device.createTexture.bind(device),
    made: { destroyed: boolean }[] = []
  device.createTexture = (descriptor: GPUTextureDescriptor) => {
    const texture = create(descriptor)
    if (descriptor.label !== 'Trillion3D owed image') return texture
    const seen = { destroyed: false },
      destroy = texture.destroy.bind(texture)
    texture.destroy = () => ((seen.destroyed = true), destroy())
    made.push(seen)
    return texture
  }
  return made
}

/** `asides` once every texture retired on `rt`'s device is destroyed (`destroyAllRetired`): one let
 *  go reads destroyed, one kept not. */
export const settled = (rt: WebgpuPagesRuntime, asides: { destroyed: boolean }[]) => (
  destroyAllRetired(rt.gpu.device!),
  asides
)
