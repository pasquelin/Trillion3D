// Stand-ins of the page and the world a capture runs in, for the capture's tests: Node draws none.
import type { TestContext } from 'node:test'
import type { FrameMetrics } from '../../../../../sdk-core/src/contracts/metrics.ts'
import type { StatsSource } from '../collect.ts'
import { imageShown, imageWaits } from '../../../frame/loop/imageShown.ts'

/** A stand-in canvas: the image its texture of the task under way holds (`texture`), `null` where
 *  the task took none — a read then gives a blank picture, as the browser's does. */
type Held = { texture?: number | null }

/** The page's picture makers, stood in for (Node has neither): each bitmap asked handed to
 *  `asked` with its options (it may refuse it); each PNG, in words, what the canvas's texture held
 *  as its bitmap was asked (`canvas <image>`, `canvas blank`). */
export function pictureStandIns(t: TestContext, asked: (options: unknown) => unknown = () => {}) {
  const page = globalThis as { createImageBitmap?: unknown; OffscreenCanvas?: unknown }
  const saved = { createImageBitmap: page.createImageBitmap, OffscreenCanvas: page.OffscreenCanvas }
  page.createImageBitmap = async (canvas: Held, options: unknown) => {
    // Read at the call, as the browser copies the canvas: what the task's texture holds now.
    const held = canvas.texture ?? 'blank'
    await asked(options)
    return { held, close() {} }
  }
  page.OffscreenCanvas = class {
    held: unknown = 'blank'
    getContext = () => ({
      transferFromImageBitmap: (bitmap: { held: unknown }) => void (this.held = bitmap.held),
    })
    convertToBlob = async () => new Blob([`canvas ${this.held}`])
  }
  t.after(() => Object.assign(page, saved))
}

/** The shape of a stand-in frame's views, as a record writes them. */
export type WithViews = { views: { gpuFrameMs: number }[] }

/** A world of a `width` × `height` canvas whose frames the test draws (`draw`), each image `image`
 *  at `atMs`, drawn, its one view timed `image` ms — its metrics and its views' written in place, as
 *  the world writes them; with `timed`, its time reader reads every image drawn so far. Its canvas
 *  holds, in the task under way, what the loop put there in it (`Held`): each display tick a new
 *  task (`nextTask`), none taken yet; an image drawn goes there with its frame, or, held for its
 *  `slot`, at the tick the test puts it there (`present`), told as the loop tells it
 *  (`imageShown.ts`). */
export function drawnWorld({ width = 1920, height = 1080, timed = true } = {}) {
  const hooks = new Set<(frame: { metrics: FrameMetrics }) => void>()
  const rows: { image: number; frame: number; verdict: string; atMs: number }[] = []
  const metrics = {} as FrameMetrics,
    views = [{ gpuFrameMs: 0 }]
  const reader = {
    read: () => ({ images: rows.splice(0) }),
    flush: async () => {},
    close() {},
  }
  const world = {
    canvas: { width, height, texture: null } as { width: number; height: number } & Held,
    onFrame(hook: (frame: { metrics: FrameMetrics }) => void) {
      hooks.add(hook)
      return () => void hooks.delete(hook)
    },
    invalidate() {},
    ...(timed && { diagnostic: { time: { open: async () => reader } } as Record<string, unknown> }),
  }
  const { canvas } = world
  const draw = (image: number, atMs: number, slot = false) => {
    views[0].gpuFrameMs = image
    Object.assign(metrics, { image, imageAtMs: atMs, frame: image, frameVerdict: 'drawn', views })
    rows.push({ image, frame: image, verdict: 'drawn', atMs })
    if (slot) imageWaits(canvas, image)
    else canvas.texture = image
    for (const hook of [...hooks]) hook({ metrics })
  }
  const present = (image: number) => {
    canvas.texture = image
    imageShown(canvas, image)
  }
  const nextTask = () => void (canvas.texture = null)
  return { world: world as unknown as StatsSource, draw, present, nextTask, canvas, reader, hooks }
}

/** The page's canvas, its stream and the encoder of a record's video, stood in for with its picture
 *  makers (`pictureStandIns`): what the video was given (`frames` asked, each image `drawn` and its
 *  `stamps`, what the view's canvas held as each was copied, `shown`: `Held`, the `type` asked).
 *  The encoder encodes `encodes` (VP8 WebM by default), and fails at its start with `fails`; `copy`
 *  stands in for drawing the view into a frame. */
export function videoStandIns(
  t: TestContext,
  { encodes = 'video/webm;codecs=vp8', fails = false, copy = (..._: unknown[]) => {} } = {},
) {
  pictureStandIns(t)
  const video = {
    frames: 0,
    drawn: [] as unknown[],
    shown: [] as (number | 'blank')[],
    stamps: [] as string[],
    type: '',
  }
  const page = globalThis as Record<string, unknown>
  const saved = (['document', 'MediaRecorder'] as const).map((name) => [name, page[name]] as const)
  const copied = (view: Held, at: unknown[]) => {
    video.shown.push(view.texture ?? 'blank')
    video.drawn.push(at)
  }
  page.document = {
    createElement: () => {
      const element = {
        getContext: () => ({
          canvas: element,
          drawImage: (...args: unknown[]) => (
            copy(...args),
            copied(args[0] as Held, args.slice(1))
          ),
          fillRect() {},
          fillText: (text: string) => void video.stamps.push(text),
          measureText: (text: string) => ({ width: text.length * 8 }),
        }),
        captureStream: () => ({
          getVideoTracks: () => [{ requestFrame: () => void video.frames++, stop() {} }],
        }),
      }
      return element
    },
  }
  page.MediaRecorder = class {
    static isTypeSupported = (type: string) => type === encodes
    ondataavailable?: (event: { data: Blob }) => void
    onstop?: () => void
    onerror?: (event: { error: Error }) => void
    state = 'inactive'
    mimeType = ''
    constructor(_: unknown, options: { mimeType: string }) {
      video.type = options.mimeType
    }
    start() {
      this.state = 'recording'
      this.mimeType = encodes
      if (!fails) return
      this.onerror?.({ error: new Error('EncodingError') })
      this.stop()
    }
    stop() {
      if (this.state === 'inactive') throw new Error('InvalidStateError')
      this.state = 'inactive'
      this.ondataavailable?.({ data: new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])]) })
      this.onstop?.()
    }
  }
  t.after(() => saved.forEach(([name, value]) => (page[name] = value)))
  return video
}

/** A few turns of the page, its promises and timers of 0 ms run. */
export const settle = () => new Promise((done) => setTimeout(done, 5))
