// The pace grid's trace (`paceGrid*.test.ts`): what the engine's own pace read and chose at each
// frame of a row's play (`paceGrid.fixture.ts` `play` with no pacer of the row's) — its spacing,
// whether its images go a refresh later, its next interval, its reading and that reading's noise
// (`SURE` standard errors, `errorOf`), the mark the frame left in its window (late, slipped) and the
// window's counts — beside what the frame was (its refresh, cost, lead, `presentsAfter`, slot
// due, held submit, when its work ran, the refresh whose task put its image on the canvas and when
// it was handed over) and the refresh its image was shown at. Nothing is printed for a row that
// holds the rule: a row that breaks it prints, under its line, the frames about its last turns of
// delay or of `presentsAfter` or breaks of (b) (`TAIL` lines at most), else its last `TAIL`
// frames; the row named by the `PACE_TRACE` environment variable — its head as the table prints
// it — prints the frames about every turn, `MOST` lines at most, whether it breaks or not
// (`paceGridTable.fixture.ts`).
import { CAPACITY, errorOf, gpuOf, SLIP, SURE, timeOf, WORK, type Ring } from './framePaceWindow.ts'
import type { Shot } from './paceGridQueue.fixture.ts'
import type { ScaleControl } from './scale/scaleControl.ts'

/** The frames printed on either side of a turn; the lines a breaking row prints under its line at
 *  most; the lines the named row prints at most. */
const AROUND = 4,
  TAIL = 40,
  MOST = 400
/** What the pace kept of a frame, in order (`traceFrame`). */
const FIELDS = 13

const trace = { values: [] as number[], shots: [] as Shot[], named: false, on: false }

/** The row `head` begins, none of its frames traced yet: printed whole where `PACE_TRACE` names
 *  it. */
export function traceRow(head: string) {
  trace.named = head === process.env.PACE_TRACE
  trace.on = false
  trace.values.length = trace.shots.length = 0
}

/** A play of the row begins: traced where its pace is the engine's own (`own`), the row's play an
 *  unpaced loop is compared with; the frames of the row's last such play are those kept. */
export function traceBegin(own: boolean) {
  trace.on = own
  if (own) trace.values.length = trace.shots.length = 0
}

/** The standard error the trace reads of a pace's costs (`errorOf`). */
const costsError = { error: 0 }

/** The frame of `shot` drawn under `pacer`, its pace judged and its image sent. */
export function traceFrame(pacer: ScaleControl, shot: Shot) {
  if (!trace.on) return
  const p = pacer.pace,
    { reading, frames } = p
  errorOf(p.costs, costsError)
  trace.shots.push(shot)
  trace.values.push(
    p.spacing,
    p.late ? 1 : 0,
    p.interval,
    reading.work,
    reading.gpuMean,
    reading.gpu,
    reading.cpu,
    SURE * costsError.error,
    p.costs.count,
    markOf(frames, shot.at),
    frames.sums[WORK],
    frames.sums[SLIP],
    frames.count,
  )
}

/** The mark the frame begun at `at` left in the drawn frames' window (`framePace.ts` `paceFrame`):
 *  1 late, 2 slipped, 3 both, 0 none; NaN where it left none — a pause, or the window cleared. */
function markOf(frames: Ring, at: number) {
  const n = frames.count
  if (!n || timeOf(frames, n - 1) !== at) return NaN
  const columns = frames.values.length / CAPACITY,
    newest = (frames.first + n - 1) % CAPACITY
  return frames.values[newest * columns + WORK] + 2 * gpuOf(frames, n - 1)
}

const MARKS = ['none', 'late', 'slipped', 'late slipped']
const fixed = (value: number, digits = 2) => (Number.isFinite(value) ? value.toFixed(digits) : '-')

/** Frame `i` as a line. */
function lineOf(i: number) {
  const v = (f: number) => trace.values[i * FIELDS + f],
    shot = trace.shots[i],
    mark = MARKS[v(9)] ?? 'unfiled',
    shown = Number.isFinite(shot.shown) ? `+${shot.shown - shot.k}` : 'never'
  return (
    `k ${shot.k} at ${fixed(shot.at, 1)} cost ${fixed(shot.gpu)}/${fixed(shot.lead)} after ` +
    `${shot.after} | s ${fixed(v(0), 3)} late ${v(1)} next ${v(2)} | read work ${fixed(v(3))} ` +
    `gpu ${fixed(v(4))}/${fixed(v(5))} cpu ${fixed(v(6))} noise ${fixed(v(7), 3)} of ${v(8)} | ` +
    `${mark}, window ${Math.round(v(10))} late ${Math.round(v(11))} slipped of ${v(12)} | due ` +
    `+${fixed(shot.due - shot.at)} held ${shot.held ? fixed(shot.heldMs) : 0} | work ` +
    `+${fixed(shot.workAt - shot.at)}..+${fixed(shot.workEnd - shot.at)} put at ` +
    `+${shot.task - shot.k} ready +${fixed(shot.end - shot.at)} | shown ${shown}`
  )
}

/** The frames within `AROUND` of a turn — a change of delay from the image shown before (`judge`'s
 *  `delayChanges`) or of `presentsAfter` from the frame before (its `turns`) — or of what breaks
 *  rule (b) with none: an image shown at an interval from the one before off the two whole numbers
 *  about the pace's spacing, or one never shown before a later one was. In order. */
function aboutTurns() {
  const { shots, values } = trace,
    marked = new Set<number>()
  let seen = -1,
    lastSeen = -1
  for (let i = 0; i < shots.length; i++) if (Number.isFinite(shots[i].shown)) lastSeen = i
  for (let i = 0; i < shots.length; i++) {
    const shown = Number.isFinite(shots[i].shown),
      delay = shots[i].shown - shots[i].k,
      spacing = values[i * FIELDS],
      interval = seen >= 0 ? shots[i].shown - shots[seen].shown : Number.NaN,
      uneven = interval < Math.floor(spacing) || interval > Math.ceil(spacing),
      turned =
        (i > 0 && shots[i].after !== shots[i - 1].after) ||
        (shown && seen >= 0 && (delay !== shots[seen].shown - shots[seen].k || uneven)) ||
        (!shown && i < lastSeen)
    if (turned)
      for (let j = Math.max(0, i - AROUND); j <= Math.min(shots.length - 1, i + AROUND); j++)
        marked.add(j)
    if (shown) seen = i
  }
  return [...marked].sort((a, b) => a - b)
}

/** The lines of frames `picked`, the frames between two left out said so. */
function linesOf(picked: readonly number[]) {
  const lines: string[] = []
  for (let n = 0; n < picked.length; n++) {
    const gap = n > 0 ? picked[n] - picked[n - 1] - 1 : 0
    if (gap > 0) lines.push(`… ${gap} frames`)
    lines.push(lineOf(picked[n]))
  }
  return lines
}

/** What a breaking row prints under its line: the frames about its last turns, `TAIL` lines at
 *  most, else its last `TAIL` frames; nothing where the engine's pace drew no frame. */
export function traceTail() {
  const count = trace.shots.length
  if (!count) return ''
  const turns = aboutTurns(),
    from = Math.max(0, count - TAIL),
    picked = turns.length
      ? turns.slice(-TAIL)
      : Array.from({ length: count - from }, (_, j) => from + j),
    lines = linesOf(picked).slice(-TAIL)
  return `  ${count} frames of the paced play, ${turns.length} about a turn; the last:\n    ${lines.join('\n    ')}`
}

/** What the named row prints: the frames about every turn, `MOST` lines at most; null for a row
 *  not named. */
export function traceNamed() {
  if (!trace.named) return null
  const turns = aboutTurns(),
    lines = linesOf(turns),
    cut = lines.length > MOST ? `\n… ${lines.length - MOST} lines more` : ''
  return `${trace.shots.length} frames of the paced play, ${turns.length} about a turn:\n${lines.slice(0, MOST).join('\n')}${cut}`
}
