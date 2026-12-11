// Stand-ins of the page and the world a capture runs in, for the capture's tests: Node draws none.
// The canvas holds an image only in the task that puts it there, as the browser reads a canvas.
import type { TestContext } from 'node:test'
import type { FrameMetrics, FrameVerdict } from '../../../../../sdk-core/src/contracts/metrics.ts'
import { canvasRecord, followCanvasImages } from '../../../gpu/core/canvasRecord.ts'
import { registerWorld } from '../../../session/world/session.ts'
import type { WorldParts } from '../../../session/world/worldParts.ts'
import type { StatsSource } from '../collect.ts'
import { series } from './series.ts'

/** What a stand-in canvas holds in the task under way: the number of the image put on it in that
 *  task, `null` outside it (`shownCanvas`). */
type Holding = { shows?: number | null }

/** The page's picture makers, stood in for (Node has neither): each bitmap asked handed to
 *  `asked` with its options (it may refuse it), holding what its canvas holds in the task it is
 *  asked in (`Holding`) — nothing outside that task, as the browser reads a canvas; each PNG four
 *  bytes, then `picture of #<image>;`, or `picture of nothing;` (a blank one). */
export function pictureStandIns(t: TestContext, asked: (options: unknown) => unknown = () => {}) {
  const page = globalThis as { createImageBitmap?: unknown; OffscreenCanvas?: unknown }
  const saved = { createImageBitmap: page.createImageBitmap, OffscreenCanvas: page.OffscreenCanvas }
  page.createImageBitmap = async (source: Holding, options: unknown) => {
    const shows = source.shows ?? null
    await asked(options)
    return { shows, close() {} }
  }
  page.OffscreenCanvas = class {
    shows: number | null = null
    getContext = () => ({
      transferFromImageBitmap: (bitmap: Holding) => void (this.shows = bitmap.shows ?? null),
    })
    convertToBlob = async () =>
      new Blob([
        new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
        `picture of ${this.shows === null ? 'nothing' : `#${this.shows}`};`,
      ])
  }
  t.after(() => Object.assign(page, saved))
}

/** What each picture of `zip` shows, by the record naming it (`picture.file`): `#<image>` the
 *  canvas held as it was taken, `nothing` where it held none (`pictureStandIns`); `null` where the
 *  record names no picture. The zip stores its files as they are: their bytes follow their name. */
export async function shownIn(
  zip: Blob,
  records: readonly { readonly picture: { readonly file: string } | null }[],
) {
  const bytes = new TextDecoder().decode(new Uint8Array(await zip.arrayBuffer()))
  const shows = (file: string) => /picture of (#\d+|nothing);/.exec(bytes.split(file)[1] ?? '')
  return records.map(({ picture }) => picture && (shows(picture.file)?.[1] ?? '?'))
}

/** A stand-in canvas: its size, and what it holds in the task under way (`Holding`). */
type Shown = { width: number; height: number; shows: number | null }

/** The images of one world going on a canvas of `width` × `height` — or on `on`, another world's —
 *  as the engine puts them there (`canvasRecord`), counted by a clock of their own (`numbering`):
 *  `put` takes its texture, draws image `image` into it — composed whole, or a picture of its own
 *  (`composed` false: a view drawn onto the canvas in its frame); none: an image of no number —,
 *  submits it, and the canvas holds it (`shows`, `mark` past its number: whose it is) until `ended`
 *  ends the task. `drawnBy` makes `world` the one whose images it puts there (`registerWorld`). */
export function shownCanvas(
  width: number,
  height: number,
  { on, mark = 0 }: { on?: Shown; mark?: number } = {},
) {
  const canvas: Shown = on ?? { width, height, shows: null },
    numbering = {}
  const record = canvasRecord(canvas as unknown as HTMLCanvasElement, numbering),
    texture = {} as GPUTexture
  return {
    canvas,
    put(image?: number, composed = true) {
      canvas.shows = image === undefined ? null : mark + image
      record.taken(texture)
      if (composed) record.composed(texture, width, height)
      record.submitted(undefined, image)
    },
    ended: () => void (canvas.shows = null),
    drawnBy(world: object) {
      registerWorld(world, {
        session: () => null,
        last: () => null,
        awaitPages: async () => {},
        parts: { diagnostic: { time: { clock: numbering } } } as unknown as WorldParts,
      })
    },
  }
}

/** Whether anything follows the images put on `shown`'s canvas (`followCanvasImages`), read
 *  through the canvas's own registry: a follower's remover takes it off the set of followers it
 *  joined, a set that outlives it only while another follows. So a follower that joins, leaves,
 *  joins again and is taken off by its first remover hears the next image put there only where
 *  none other follows. */
export function canvasFollowed(shown: ReturnType<typeof shownCanvas>) {
  const canvas = shown.canvas as unknown as HTMLCanvasElement,
    heard: number[] = []
  const hear = (image: number) => void heard.push(image),
    first = followCanvasImages(canvas, hear)
  first()
  const again = followCanvasImages(canvas, hear)
  first()
  shown.put(0)
  shown.ended()
  again()
  return heard.length === 0
}

/** Where a stand-in frame's image goes on the canvas: with its frame (`frame`), drawn onto it by
 *  its frame (`own`: a view that waits for no slot), at its slot (`slot`: in a task of its own, at
 *  the next frame or `tick`), or never (`never`: replaced before its slot). */
type Goes = 'frame' | 'own' | 'slot' | 'never'

/** The shape of a stand-in frame's views, as a record writes them. */
export type WithViews = { views: { gpuFrameMs: number }[] }

/** How a stand-in world draws (`drawnWorld`). */
type Drawn = {
  width?: number
  height?: number
  timed?: boolean
  paced?: boolean
  on?: Shown
  mark?: number
  intervalMs?: number | null
}

/** A world of a `width` × `height` canvas whose frames the test draws (`draw`), each image `image`
 *  at `atMs`, drawn, `intervalMs` after the one before (`rafIntervalMs`), its one view timed
 *  `image` ms — its metrics and its views' written in place, as the world writes them; with
 *  `timed`, its time reader reads every image drawn so far. Each image goes on the canvas as `goes`
 *  says (`Goes`): with its frame, or at its slot in a `paced` world. The canvas may be another
 *  world's (`on`, this one's images marked `mark` past their number: `shownCanvas`). */
export function drawnWorld({
  width = 1920,
  height = 1080,
  timed = true,
  paced = false,
  on,
  mark,
  intervalMs = null,
}: Drawn = {}) {
  const hooks = new Set<(frame: { metrics: FrameMetrics }) => void>()
  const rows: { image: number; frame: number; verdict: string; atMs: number }[] = []
  const metrics = {} as FrameMetrics,
    views = [{ gpuFrameMs: 0 }]
  const reader = {
    read: () => ({ images: rows.splice(0) }),
    flush: async () => {},
    close() {},
  }
  const shown = shownCanvas(width, height, { on, mark })
  const world = {
    canvas: shown.canvas,
    onFrame(hook: (frame: { metrics: FrameMetrics }) => void) {
      hooks.add(hook)
      return () => void hooks.delete(hook)
    },
    invalidate() {},
    ...(timed && { diagnostic: { time: { open: async () => reader } } as Record<string, unknown> }),
  }
  shown.drawnBy(world)
  let due: number | null = null
  /** A tick of the display: the image waiting for its slot goes on the canvas, in a task of its
   *  own. */
  const tick = () => {
    if (due !== null) shown.put(due)
    due = null
    shown.ended()
  }
  /** Image `image` at `atMs` on the world's clock, its frame's verdict `verdict` (`withheld`: drawn
   *  and not shown, a load blocking), going on the canvas as `goes` says — by default never where
   *  it is withheld, at its slot where the world is paced, else with its frame. */
  const draw = (image: number, atMs: number, goes?: Goes, verdict: FrameVerdict = 'drawn') => {
    goes ??= verdict === 'withheld' ? 'never' : paced ? 'slot' : 'frame'
    tick()
    views[0].gpuFrameMs = image
    Object.assign(metrics, {
      image,
      imageAtMs: atMs,
      frame: image,
      frameVerdict: verdict,
      views,
      rafIntervalMs: intervalMs,
    })
    rows.push({ image, frame: image, verdict, atMs })
    if (goes === 'frame' || goes === 'own') shown.put(image, goes === 'frame')
    else if (goes === 'slot') due = image
    for (const hook of [...hooks]) hook({ metrics })
    shown.ended()
  }
  return {
    world: world as unknown as StatsSource,
    draw,
    tick,
    canvas: shown.canvas,
    shown,
    reader,
    hooks,
  }
}

/** A frame of a stand-in world, as its `draw` takes it: image, time, where it goes, verdict. */
type Frame = readonly [image: number, atMs: number, goes?: Goes, verdict?: FrameVerdict]

/** A series at 720 lines every `everyMs` for `forMs` of a world drawn as `drawn` says
 *  (`drawnWorld`, its pictures stood in for), each of `frames` drawn in a few turns of its own. */
export async function seriesDrawn(
  t: TestContext,
  { everyMs, forMs, ...drawn }: Drawn & { everyMs: number; forMs: number },
  frames: readonly Frame[],
) {
  pictureStandIns(t)
  const { world, draw } = drawnWorld(drawn)
  const running = series(world, { definition: 720, everyMs, forMs }, () => null)
  await settle()
  for (const frame of frames) {
    draw(...frame)
    await settle()
  }
  return running
}

/** The page's canvas, its stream and the encoder of a record's video, stood in for with its picture
 *  makers (`pictureStandIns`): what the video was given (`frames` asked, each image `drawn`, what
 *  the canvas `held` in the task it was copied in — `null`: nothing — and the `stamps`, the `type`
 *  asked). The encoder encodes `encodes` (VP8 WebM by default), and fails at its start with
 *  `fails`; `copy` stands in for drawing the view into a frame. */
export function videoStandIns(
  t: TestContext,
  { encodes = 'video/webm;codecs=vp8', fails = false, copy = (..._: unknown[]) => {} } = {},
) {
  pictureStandIns(t)
  const video = {
    frames: 0,
    drawn: [] as unknown[],
    held: [] as (number | null)[],
    stamps: [] as string[],
    type: '',
  }
  const page = globalThis as Record<string, unknown>
  const saved = (['document', 'MediaRecorder'] as const).map((name) => [name, page[name]] as const)
  page.document = {
    createElement: () => {
      const element = {
        getContext: () => ({
          canvas: element,
          drawImage: (...args: unknown[]) => {
            copy(...args)
            video.drawn.push(args.slice(1))
            video.held.push((args[0] as Holding).shows ?? null)
          },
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
