// Whether a pass still played the world's load: the panel's why windows (`StatsKeptWindows.why`),
// kept beside its time windows, read for the main view's images within the pass. A pass that still
// builds a run-time field, waits for a cut's pages or reads pages in is no steady reading: its
// cadence carries that work (#1606, #1673).
import type {
  UnsettledReason,
  WHY_CAUSES,
} from '../../../packages/sdk-browser/src/diagnostic/why/names.ts'
import type { WhyImage, WhyWindow } from '../../../packages/sdk-browser/src/diagnostic/why/types.ts'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { within, type Span } from './span.ts'

/** A why window of the panel, as far as the play reads it (`WhyWindow`, kept by `keptWhy`): its
 *  main view's detailed images alone, each with the work still unsettled when its hold decided
 *  (`reasons`) and what asked it (`causes`); the numbers of the first and last image of every view
 *  it recorded (`frames`, `null` with none), how many of them it details (the last ones, 512 at
 *  most), and the times of the first and last of those (`detailedAtMs`, `null` with none). */
export interface KeptWhy {
  readonly images: readonly Readonly<Pick<WhyImage, 'atMs' | 'reasons' | 'causes'>>[]
  readonly frames: Range | null
  readonly detailed: number
  readonly detailedAtMs: Range | null
}

/** The first and last of a run: image numbers, or times. */
interface Range {
  readonly from: number
  readonly to: number
}

/** A why window of the panel (`StatsKeptWindows.why`), as far as the play reads it in the page. */
export interface WhyWindowRead {
  readonly frames: WhyWindow['frames']
  readonly images: readonly Readonly<Pick<WhyImage, 'atMs' | 'role' | 'reasons' | 'causes'>>[]
}

/** A why window as the play keeps it (`KeptWhy`): only what the load is read from — its main
 *  view's images, the one place their view is chosen, three fields each —, the numbers of the
 *  first and last image of every view it recorded, how many of them it details, and when the
 *  first and last of those were drawn. Run in the page (`keepWindows`, `pageSide.ts`), so it reads
 *  no name of this module. */
export function keptWhy({ frames, images }: WhyWindowRead): KeptWhy {
  return {
    images: images
      .filter(({ role }) => role === 'main')
      .map(({ atMs, reasons, causes }) => ({ atMs, reasons, causes })),
    frames: frames && { from: frames.from, to: frames.to },
    detailed: images.length,
    detailedAtMs: images.length
      ? { from: images[0].atMs, to: images[images.length - 1].atMs }
      : null,
  }
}

/** The work still unsettled that says the world loads (`UNSETTLED_REASONS`): run-time fields
 *  building, a cut's pages pending, pages being read in. */
const LOADING_REASONS = [
  'fieldsBuilding',
  'cutPending',
  'residencyBusy',
] as const satisfies readonly UnsettledReason[]

/** The cause a run-time field's landing names
 *  (`lighting/distanceField/runtime/sessionFields.ts`). */
const FIELD_BUILT: (typeof WHY_CAUSES)[number] = 'distanceFieldBuilt'

/** How many of `count` images drawn evenly from `startAtMs` to `endAtMs` fall in `span`: the
 *  share of that time within it, rounded up — an image that may fall there counted. */
function shareIn(count: number, startAtMs: number, endAtMs: number, { fromAtMs, toAtMs }: Span) {
  const overlap = Math.min(endAtMs, toAtMs) - Math.max(startAtMs, fromAtMs)
  return count && overlap > 0 ? ceilDiv(count * overlap, endAtMs - startAtMs) : 0
}

/**
 * The images of `why` the play could not read that fall in `span`: those of the windows skipped
 * since the last image numbered `lastTo` (`skipped`: no poll read them), then those it recorded
 * and did not detail (`undetailed`). They are drawn, evenly, after the last detailed image of the
 * window before (`afterAtMs`) — for the first window, at the pace of its detailed images — and
 * before its own first detailed one, the skipped first: each counted by the share of its time
 * within the span (`shareIn`).
 */
function unreadOf(why: KeptWhy, afterAtMs: number, lastTo: number | null, span: Span) {
  const { frames, detailedAtMs, detailed } = why
  if (!frames || !detailedAtMs) return { undetailed: 0, skipped: 0 }
  const skipped = lastTo === null ? 0 : Math.max(0, frames.from - lastTo - 1),
    undetailed = frames.to - frames.from + 1 - detailed,
    unread = skipped + undetailed
  if (!unread) return { undetailed: 0, skipped: 0 }
  const paceMs = detailed > 1 ? (detailedAtMs.to - detailedAtMs.from) / (detailed - 1) : 0
  const startAtMs = Number.isFinite(afterAtMs) ? afterAtMs : detailedAtMs.from - unread * paceMs,
    endAtMs = detailedAtMs.from
  const splitAtMs = startAtMs + ((endAtMs - startAtMs) * skipped) / unread
  return {
    undetailed: shareIn(undetailed, splitAtMs, endAtMs, span),
    skipped: shareIn(skipped, startAtMs, splitAtMs, span),
  }
}

/** The windows of `whys` that reach `span`, each with its unread images that fall there
 *  (`unreadOf`): a window reaches it by them, or by its detailed images, from its first to its
 *  last. */
function windowsOver(whys: readonly KeptWhy[], span: Span) {
  const over: { why: KeptWhy; undetailed: number; skipped: number }[] = []
  let afterAtMs = -Infinity,
    lastTo: number | null = null
  for (const why of whys) {
    const { frames, detailedAtMs } = why
    const { undetailed, skipped } = unreadOf(why, afterAtMs, lastTo, span)
    const detailedIn =
      !!detailedAtMs && detailedAtMs.from < span.toAtMs && detailedAtMs.to >= span.fromAtMs
    if (undetailed || skipped || detailedIn) over.push({ why, undetailed, skipped })
    if (frames) lastTo = frames.to
    if (detailedAtMs) afterAtMs = detailedAtMs.to
  }
  return over
}

/**
 * What the main view's images of `whys` within `span` say of the load: how many why windows reach
 * the span (`windowsOver`), how many images there were, how many named each of the
 * `LOADING_REASONS`, how many named a run-time field built — a field or more landed since the
 * image before —, whether the pass still loaded (any of them), and, where images of the span went
 * unread — undetailed, or of windows skipped —, how many (`partial`, `unreadOf`). The panel's why
 * windows follow one another, never overlapping: an image is read once. No image (`images` 0)
 * where none of the main view was read in the span.
 */
export function loadingOf(whys: readonly KeptWhy[], span: Span) {
  const reasons = Object.fromEntries(LOADING_REASONS.map((name) => [name, 0])) as Record<
    (typeof LOADING_REASONS)[number],
    number
  >
  const over = windowsOver(whys, span)
  let images = 0,
    fieldsBuilt = 0,
    undetailed = 0,
    skipped = 0
  for (const one of over) {
    undetailed += one.undetailed
    skipped += one.skipped
    for (const image of one.why.images) {
      if (!within(image.atMs, span)) continue
      images++
      for (const name of LOADING_REASONS) if (image.reasons.includes(name)) reasons[name]++
      if (image.causes.includes(FIELD_BUILT)) fieldsBuilt++
    }
  }
  const loading = fieldsBuilt > 0 || LOADING_REASONS.some((name) => reasons[name] > 0)
  const partial = undetailed || skipped ? { undetailed, skipped } : null
  return { windows: over.length, images, reasons, fieldsBuilt, loading, partial }
}

/** The one line of a pass's load (`loadingOf`): no why window read over the pass, none of the
 *  main view read in it, or what they say — either said partial where images of the pass went
 *  unread. */
export function loadingLine(pass: number | null, loading: ReturnType<typeof loadingOf>) {
  const { windows, partial } = loading
  if (!windows) return `- pass ${pass}: load unread (no why window read over the pass)`
  const read = `${windows} why window${windows === 1 ? '' : 's'}`
  const part = partial
    ? `; partial: ${partial.undetailed} images undetailed, ${partial.skipped} skipped`
    : ''
  if (!loading.images)
    return `- pass ${pass}: load unread (${read}, no main-view image in the pass${part})`
  const { reasons, fieldsBuilt } = loading
  const counts = LOADING_REASONS.map((name) => `${name} ${reasons[name]}`).join(', ')
  return (
    `- pass ${pass}: still loading: ${loading.loading ? 'yes' : 'no'}, fields built: ` +
    `${fieldsBuilt} (images naming one, of ${loading.images}; ${counts}${part})`
  )
}
