// Rule (b) of the frame pace — every paced image the same refreshes after its frame began, order
// kept, none twice — across an explicit render or a capture between two ticks, on the quad's runtime
// (`backend/drawnQuad.fixture.ts`), through the engine's own entries: a page's render
// (`renderWebgpuPages`, the path of `world.render()`, of a wait for pages and of a flush's redraw),
// a page's exact read (`io/hostApi.ts` `captureImage`) and a capture drawn aside
// (`io/colorCapture.ts` `captureColorView`). The loop's ticks are the scheduler's
// (`loop/interactiveFrame.ts` `skipsWebgpuFrame`, then the render), paced by a fixed schedule at the
// spacing the rule asks of a cost (`1000 / (cost + 1 ms)` images a second): its images composed for
// their slot `ceil(spacing) − 1` refreshes on (the fraction) or `ceil(spacing)` (the frames after a
// short interval holding their submit). Each canvas texture taken is laid to the oldest image waiting
// for its slot, or to the image whose own submit takes it — the kit's device shows no pixels.
//
// (i) A page's render the still view's hold holds puts no image on the canvas before its slot.
// (ii) A page's render drawn between two ticks may show its image at once, the image waiting then
//      left unshown knowingly; nothing left waiting goes on the canvas later onto the newer image.
// (iii) A capture puts the image waiting on the canvas before any of its own, and loses none.
import { countBy } from '../../../math/src/sequence/counts.ts'
import { awayCamera, drawnQuad } from './backend/drawnQuad.fixture.ts'
import { camera } from './backend/testScenes.fixture.ts'
import type { WebgpuPagesRuntime } from './backend/runtime.ts'
import { captureColorView } from './io/colorCapture.ts'
import { captureImage } from './io/hostApi.ts'
import { skipsWebgpuFrame } from './loop/interactiveFrame.ts'
import { notingCanvas } from './loop/slot.fixture.ts'
import { holdsImage } from './loop/slot.ts'
import { scheduled } from './paceGridOracle.fixture.ts'
import { MARGIN_MS } from './paceGridRule.fixture.ts'
import { row, table } from './paceGridTable.fixture.ts'
import { renderWebgpuPages } from './render/render.ts'

/** The rows of the grid played: a display's refresh and a GPU cost, ms. */
const ROWS = [
  [60, 20],
  [60, 25],
  [120, 14],
] as const
const ACTIONS = [
  'a held page render',
  'a drawn page render',
  'a page capture',
  'an aside capture',
] as const
type Action = (typeof ACTIONS)[number]
/** The tick from which the one action of a moving view is played. */
const FROM_TICK = 20

/** A loop image: the tick its frame began at, the ticks it was shown from, whether it was left
 *  unshown, and whether a capture put it on the canvas ahead of its slot (`forced`, rule (iii)). */
type Image = { tick: number; puts: number[]; dropped: boolean; forced: boolean }
type Log = { images: Image[]; waiting: Image[]; faults: Map<string, number>; held: number }

const fault = (log: Log, what: string) => countBy(log.faults, what, 1)
const imageAt = (tick: number): Image => ({ tick, puts: [], dropped: false, forced: false })

/** `image` never seen: left unshown knowingly by a page's render, lost else. */
function lose(log: Log, image: Image, knowingly: boolean) {
  image.dropped = true
  if (!knowingly) fault(log, 'an image never seen: a newer one put on before it was shown')
}

/** The `takes` canvas textures one task took at `at` (ticks), each laid to the oldest image
 *  waiting, the last to the task's own image where its submit takes the canvas (`own`), every one
 *  still waiting then left unshown; past the images waiting, a capture's own (`capture`). The canvas
 *  shows the task's last image only: one put before it in the task is never seen. */
function laid(
  log: Log,
  at: number,
  takes: number,
  how: { own?: Image; knowingly?: boolean; capture?: boolean } = {},
) {
  const put: Image[] = []
  for (let n = 0; n < takes; n++) {
    const image = how.own && n === takes - 1 ? how.own : log.waiting.shift()
    if (image) put.push(image)
    else if (!how.capture) fault(log, 'a present with no image waiting: the newest shown again')
  }
  if (how.own && put.includes(how.own))
    for (const image of log.waiting.splice(0)) lose(log, image, !!how.knowingly)
  const shown = put.pop()
  for (const image of put) lose(log, image, !!how.knowingly)
  if (!shown) return
  shown.puts.push(at)
  shown.forced ||= !!how.capture
}

/** The quad's runtime paced by the fixed schedule: its ticks' skip, its slot and refresh. */
async function pacedQuad(hz: number, spacing: number, after: number) {
  const seen: { rt?: WebgpuPagesRuntime } = {},
    { canvas, takes } = notingCanvas(seen),
    { rt } = await drawnQuad({ gpuCanvas: canvas })
  seen.rt = rt
  const pacer = scheduled(spacing, after, 1000 / hz),
    { scale } = rt.views.main
  for (const key of ['skips', 'presentsAfter', 'refreshMs'] as const)
    Object.defineProperty(scale, key, { configurable: true, get: () => pacer[key] })
  return { rt, takes, pacer, renders: { count: 0 } }
}
type Quad = Awaited<ReturnType<typeof pacedQuad>>

/** The camera the next page or loop render draws from: one camera on a still view, else two in
 *  turn, render after render, so that every image moves. */
const cameraOf = (q: Quad, still: boolean) =>
  still || q.renders.count++ % 2 === 0 ? camera() : awayCamera()

/** The loop's tick `k`, one task: its skip and slot, its frame. Whether the frame drew an image —
 *  the device ran its work (`gpuFramesInFlight`) or holds it (`holdsImage`) — which waits for its
 *  slot where one is due (`presentDue`), else takes the canvas with its own submit. */
function loopTick(q: Quad, log: Log, k: number, still: boolean) {
  q.rt.run.gpuFramesInFlight = 0
  q.takes.length = 0
  if (skipsWebgpuFrame(q.rt)) {
    laid(log, k, q.takes.length)
    return false
  }
  const sent = q.rt.run.gpuFramesInFlight
  renderWebgpuPages(q.rt, cameraOf(q, still))
  q.pacer.tick(0)
  const drawn = q.rt.run.gpuFramesInFlight > sent || holdsImage(q.rt),
    waits = Number.isFinite(q.rt.run.presentDue) || holdsImage(q.rt),
    image = imageAt(k)
  laid(log, k, q.takes.length, drawn && !waits ? { own: image } : {})
  if (!drawn) return false
  log.images.push(image)
  if (waits) log.waiting.push(image)
  return true
}

/** `action` played half a refresh after tick `k`, one task: a page's render is drawn where the
 *  device got its work past a held frame its entry sent (`releaseHeld`), else held. */
async function explicit(q: Quad, log: Log, action: Action, k: number, still: boolean) {
  const released = holdsImage(q.rt) ? 1 : 0,
    at = k + 0.5
  q.rt.run.gpuFramesInFlight = 0
  q.takes.length = 0
  if (action === 'an aside capture')
    await captureColorView(q.rt, awayCamera(), { width: 16, height: 16 })
  else if (action === 'a page capture')
    await captureImage(q.rt, (view) => renderWebgpuPages(q.rt, view))
  else renderWebgpuPages(q.rt, cameraOf(q, still))
  if (action === 'an aside capture' || action === 'a page capture')
    return laid(log, at, q.takes.length, { capture: true })
  if (q.rt.run.gpuFramesInFlight > released)
    return laid(log, at, q.takes.length, { own: imageAt(at), knowingly: true })
  log.held++
  if (q.takes.length > 0) fault(log, '(i) a held page render put an image on the canvas')
  laid(log, at, q.takes.length)
}

/** Every loop image shown once, at its slot `after` ticks after its frame — a capture may put it on
 *  earlier (rule (iii)) —, or left unshown knowingly by a page's render. */
function judgeImages(log: Log, after: number) {
  for (const image of log.images) {
    if (image.puts.length > 1) fault(log, 'an image shown twice')
    if (image.dropped || image.forced || log.waiting.includes(image)) continue
    if (image.puts.length === 0) fault(log, 'an image never shown')
    else if (image.puts[0] < image.tick + after) fault(log, 'an image put on before its slot')
    else if (image.puts[0] > image.tick + after) fault(log, 'an image put on after its slot')
  }
}

/** One row: the cost's schedule in `regime`, `action` between two ticks once an image waits (each
 *  time on a still view, for its hold), played for a second of ticks. */
async function explicitRow(hz: number, cost: number, regime: 'fraction' | 'held', action: Action) {
  const spacing = Math.max(1, (cost + MARGIN_MS) / (1000 / hz)),
    after = Math.ceil(spacing) - (regime === 'held' ? 0 : 1),
    still = action === 'a held page render',
    q = await pacedQuad(hz, spacing, after),
    log: Log = { images: [], waiting: [], faults: new Map(), held: 0 },
    timeline = { currentTime: 0 },
    previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { timeline } })
  let played = false
  try {
    for (let k = 0; k < hz; k++) {
      timeline.currentTime = (k * 1000) / hz
      if (!loopTick(q, log, k, still) || log.waiting.length === 0) continue
      if (!still && (played || k < FROM_TICK || (regime === 'held' && !holdsImage(q.rt)))) continue
      played = true
      timeline.currentTime = ((k + 0.5) * 1000) / hz
      await explicit(q, log, action, k, still)
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  }
  judgeImages(log, after)
  const breaks = [...log.faults.keys()]
  if (!played) breaks.push('the action never played')
  if (still && log.held === 0) breaks.push('(i) no page render held')
  const head = `${hz} Hz ${cost} ms, ${regime} (spacing ${spacing.toFixed(3)}, composed ${after} on), ${action}`
  const body = `${log.images.length} loop images, page renders held ${log.held}, faults ${JSON.stringify(Object.fromEntries(log.faults))}`
  return row(head, body, breaks)
}

table(
  'an explicit render or a capture between two ticks keeps every paced image at its slot and in order, shows none twice and fires nothing left waiting onto a newer image, in the fraction and the held-submit regimes',
  () =>
    ROWS.flatMap(([hz, cost]) =>
      (['fraction', 'held'] as const).flatMap((regime) =>
        ACTIONS.map(
          (action) =>
            [
              `${hz} Hz ${cost} ms ${regime} ${action}`,
              () => explicitRow(hz, cost, regime, action),
            ] as const,
        ),
      ),
    ),
)
