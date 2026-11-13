// Rule (b) of the frame pace — every paced image the same refreshes after its frame began, order
// kept, none twice — across an explicit render or a capture between two ticks, on the quad's runtime
// (`backend/drawnQuad.fixture.ts`), through the engine's own entries: a page's render
// (`renderWebgpuPages`, the path of `world.render()`, of a wait for pages and of a flush's redraw),
// a page's exact read (`io/hostApi.ts` `captureImage`) and a capture drawn aside
// (`io/colorCapture.ts` `captureColorView`). The loop's ticks are the scheduler's, in the browser's
// order (`paceGridQueue.fixture.ts` `tickInOrder`: the slot, the update, the frame's task), then
// its `pendingWebgpuFrame` answered before the next tick, paced by a fixed schedule at the spacing
// the rule asks of a cost (`1000 / (cost + 1 ms)` images a second): its images composed for their
// slot `ceil(spacing) − 1` refreshes on (the fraction) or `ceil(spacing)` (the frames after a short
// interval holding their submit). Each canvas texture taken is named by the engine's slot record as
// it is taken: the owed image its release just cleared (`OwedImage.due`), the image whose slot is
// due (`presentDue`), else the image of the render under way — the kit's device shows no pixels.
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
import { pendingWebgpuFrame } from './loop/interactiveFrame.ts'
import { holdsImage } from './loop/slot.ts'
import { scheduled } from './paceGridOracle.fixture.ts'
import { tickInOrder } from './paceGridQueue.fixture.ts'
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
/** The tick from which the one action of a moving view is played; the ticks a run plays after
 *  it; the seconds a still view is given to rest. */
const FROM_TICK = 20,
  AFTER_TICKS = 30,
  STILL_S = 4

/** A loop image: the tick its frame began at, its slot's due on the engine's record, the ticks it
 *  went on the canvas at, whether it was left unshown, and whether a capture put it on the canvas
 *  ahead of its slot (`forced`, rule (iii)). */
type Image = { tick: number; due: number; puts: number[]; dropped: boolean; forced: boolean }
/** What a canvas texture taken was named for: an image, or the image of the render under way; and
 *  the due on the slot's record as it was taken. */
type Name = Image | 'own' | undefined
type Named = { name: Name; due: number }
type Log = { images: Image[]; faults: Map<string, number>; held: number; shown: number }
/** The quad's runtime, the owed image's due as the phase began, whether the phase is a render's,
 *  the task's takes, the renders made. */
type Quad = {
  rt: WebgpuPagesRuntime
  owed: number
  inRender: boolean
  takes: Named[]
  renders: number
}

const fault = (log: Log, what: string) => countBy(log.faults, what, 1)

/** The image whose slot was due at `due` ms: the oldest not yet on the canvas, else the last. */
function dueOf(log: Log, due: number) {
  let last: Image | undefined
  for (const image of log.images) {
    if (!(Math.abs(image.due - due) <= 1e-6)) continue
    if (image.puts.length === 0 && !image.dropped) return image
    last = image
  }
  return last
}

/** The quad's runtime paced by the fixed schedule, its canvas naming each texture taken (`name`). */
async function pacedQuad(hz: number, spacing: number, after: number, log: Log) {
  const seen: { q?: Quad } = {},
    take = () => {
      if (seen.q) seen.q.takes.push(name(seen.q, log))
      return { createView: () => ({}) }
    },
    context = { configure() {}, unconfigure() {}, getCurrentTexture: take },
    canvas = { width: 32, height: 32, getContext: () => context } as unknown as HTMLCanvasElement
  const { rt } = await drawnQuad({ gpuCanvas: canvas }),
    q: Quad = { rt, owed: NaN, inRender: false, takes: [], renders: 0 }
  scheduled(spacing, after, 1000 / hz, rt.views.main.scale)
  seen.q = q
  return q
}

/** The name of a canvas texture taken now: the owed image whose record the slot just cleared, else
 *  — outside a render — the image whose slot is due (`presentDue`), else the render's own; with the
 *  due then on record, which a capture's own present leaves standing (`laid`). */
function name(q: Quad, log: Log): Named {
  const { owed, presentDue } = q.rt.run
  if (Number.isFinite(q.owed) && owed?.due !== q.owed) {
    const due = q.owed
    q.owed = NaN
    return { name: dueOf(log, due), due: NaN }
  }
  if (q.inRender || !Number.isFinite(presentDue)) return { name: 'own', due: NaN }
  return { name: dueOf(log, presentDue), due: presentDue }
}

/** A phase's start — the tick's slot, a render, a capture —: the owed image's due noted. */
function phase(q: Quad, inRender: boolean) {
  q.owed = q.rt.run.owed?.due ?? NaN
  q.inRender = inRender
}

/** `image` never seen: left unshown knowingly by a page's render, lost else. */
function lose(log: Log, image: Image, knowingly: boolean) {
  image.dropped = true
  if (!knowingly) fault(log, 'an image never seen: a newer one put on before it was shown')
}

/** The task's takes at `at` (ticks): each the image named, `own` for the render's own; the canvas
 *  shows the task's last only — one put before it in the task never seen, left knowingly by a
 *  page's render (`knowingly`). A capture's take named for a due its slot did not clear is its own
 *  image (`capture`). An image put after a newer one was shown fires onto it. */
function laid(
  log: Log,
  q: Quad,
  at: number,
  how: { own?: Image; knowingly?: boolean; capture?: boolean } = {},
) {
  const put: Image[] = []
  for (const { name, due } of q.takes) {
    const own = name === 'own' || (how.capture && due === q.rt.run.presentDue)
    const image = own ? how.own : name
    if (image) put.push(image)
    else if (!(own && how.capture)) fault(log, 'a present with no image named: the newest again')
  }
  const shown = put.pop()
  for (const image of put) lose(log, image, !!how.knowingly)
  if (!shown) return
  if (shown.dropped || shown.tick < log.shown) fault(log, 'an older image put on after a newer one')
  shown.puts.push(at)
  shown.forced ||= !!how.capture
  log.shown = Math.max(log.shown, shown.tick)
}

/** The camera the next render draws from: one on a still view, else two in turn, so every image
 *  moves. */
const cameraOf = (q: Quad, still: boolean) =>
  still || q.renders++ % 2 === 0 ? camera() : awayCamera()

/** The loop's tick `k` in the browser's order: its skip and slot; its frame — in a task of its own
 *  where its image waits for a later tick's slot, what the tick put on the canvas laid at the update
 *  before it, what that task puts laid between two ticks —, whose image — the device ran its work
 *  or holds it — waits for its slot where one is due, else takes the canvas with its submit; then
 *  its answer (`pendingWebgpuFrame`) before the next tick. Whether it drew an image. */
async function loopTick(q: Quad, log: Log, k: number, still: boolean) {
  q.rt.run.gpuFramesInFlight = 0
  q.takes.length = 0
  phase(q, false)
  const frame = { at: k, sent: 0 }
  const update = () => {
    laid(log, q, k)
    q.takes.length = 0
    frame.at = k + 0.5
  }
  const render = () => {
    frame.sent = q.rt.run.gpuFramesInFlight
    phase(q, true)
    renderWebgpuPages(q.rt, cameraOf(q, still))
  }
  if (!tickInOrder(q.rt, update, render)) {
    laid(log, q, frame.at)
    return false
  }
  const drawn = q.rt.run.gpuFramesInFlight > frame.sent || holdsImage(q.rt),
    waits = Number.isFinite(q.rt.run.presentDue) || holdsImage(q.rt),
    image: Image = { tick: k, due: NaN, puts: [], dropped: false, forced: false }
  if (drawn && waits) image.due = q.rt.run.presentDue
  // A held frame's own take is the hold putting the image on the slot's record on again.
  laid(log, q, frame.at, { own: !drawn ? waitingOn(q, log) : waits ? undefined : image })
  if (drawn) log.images.push(image)
  if (drawn) await pendingWebgpuFrame(q.rt)
  return drawn
}

/** The image the slot's record keeps waiting: due at a tick (`presentDue`), else owed. */
const waitingOn = ({ rt }: Quad, log: Log) =>
  dueOf(log, Number.isFinite(rt.run.presentDue) ? rt.run.presentDue : (rt.run.owed?.due ?? NaN))

/** `action` played half a refresh after tick `k`, one task: a page's render is drawn where the
 *  device got its work past a held frame its entry sent (`releaseHeld`), else held. */
async function explicit(q: Quad, log: Log, action: Action, k: number, still: boolean) {
  const released = holdsImage(q.rt) ? 1 : 0,
    at = k + 0.5
  q.rt.run.gpuFramesInFlight = 0
  q.takes.length = 0
  const capture = action === 'an aside capture' || action === 'a page capture'
  phase(q, !capture)
  if (action === 'an aside capture')
    await captureColorView(q.rt, awayCamera(), { width: 16, height: 16 })
  else if (action === 'a page capture')
    await captureImage(q.rt, (view) => renderWebgpuPages(q.rt, view))
  else renderWebgpuPages(q.rt, cameraOf(q, still))
  if (capture) return laid(log, q, at, { capture })
  if (q.rt.run.gpuFramesInFlight > released) {
    const own: Image = { tick: at, due: NaN, puts: [], dropped: false, forced: false }
    laid(log, q, at, { own, knowingly: true })
    // Its own image shown at once: every image still waiting is left unshown knowingly.
    for (const image of log.images) if (image.puts.length === 0) image.dropped = true
    return
  }
  log.held++
  if (q.takes.length > 0) fault(log, '(i) a held page render put an image on the canvas')
  laid(log, q, at, { own: waitingOn(q, log) })
}

/** Every loop image shown once, at its slot `after` ticks after its frame — a capture may put it on
 *  earlier (rule (iii)) —, or left unshown knowingly by a page's render; those `pending` at the
 *  run's end aside. */
function judgeImages(log: Log, after: number, end: number) {
  for (const image of log.images) {
    if (image.puts.length > 1) fault(log, 'an image shown twice')
    if (image.dropped || image.forced || image.tick + after >= end) continue
    if (image.puts.length === 0) fault(log, 'an image never shown')
    else if (image.puts[0] < image.tick + after) fault(log, 'an image put on before its slot')
    else if (image.puts[0] > image.tick + after) fault(log, 'an image put on after its slot')
  }
}

/** Whether the action is played after the loop's tick `k`: a moving view's once, from `FROM_TICK`,
 *  after a frame that holds its submit in the held regime; a still view's after the image that ends
 *  its establishment (`noiseFinal`), waiting for its slot — the next render of it is held. */
function plays(q: Quad, k: number, still: boolean, regime: 'fraction' | 'held') {
  if (!Number.isFinite(q.rt.run.presentDue) && !holdsImage(q.rt)) return false
  if (still) return q.rt.run.frameVerdict === 'noiseFinal'
  return k >= FROM_TICK && (regime === 'fraction' || holdsImage(q.rt))
}

/** One row: the cost's schedule in `regime`, `action` between two ticks once (see `plays`), the
 *  run going on `AFTER_TICKS` ticks after it. */
async function explicitRow(hz: number, cost: number, regime: 'fraction' | 'held', action: Action) {
  const spacing = Math.max(1, (cost + MARGIN_MS) / (1000 / hz)),
    after = Math.ceil(spacing) - (regime === 'held' ? 0 : 1),
    still = action === 'a held page render',
    log: Log = { images: [], faults: new Map(), held: 0, shown: -Infinity },
    q = await pacedQuad(hz, spacing, after, log),
    timeline = { currentTime: 0 },
    previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { timeline } })
  let played = -1,
    k = 0
  try {
    for (; k < hz * STILL_S && (played < 0 || k < played + AFTER_TICKS); k++) {
      timeline.currentTime = (k * 1000) / hz
      if (!(await loopTick(q, log, k, still)) || played >= 0 || !plays(q, k, still, regime))
        continue
      played = k
      timeline.currentTime = ((k + 0.5) * 1000) / hz
      await explicit(q, log, action, k, still)
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  }
  judgeImages(log, after, k)
  const breaks = [...log.faults.keys()]
  if (played < 0)
    breaks.push(still ? '(i) no image ended the still view' : 'the action never played')
  else if (still && log.held === 0) breaks.push('(i) no page render held')
  const head = `${hz} Hz ${cost} ms, ${regime} (spacing ${spacing.toFixed(3)}, composed ${after} on), ${action}`
  const body = `${log.images.length} loop images, played at tick ${played}, page renders held ${log.held}, faults ${JSON.stringify(Object.fromEntries(log.faults))}`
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
