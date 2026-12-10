// Whether a pass still played the world's load: the panel's why windows (`StatsKeptWindows.why`),
// kept beside its time windows, read for the main view's images within the pass. A pass that still
// builds a run-time field, waits for a cut's pages or reads pages in is no steady reading: its
// cadence carries that work (#1606, #1673).
import type {
  UnsettledReason,
  WHY_CAUSES,
} from '../../../packages/sdk-browser/src/diagnostic/why/names.ts'
import { within, type Span } from './span.ts'

/** A why window of the panel, as far as the play reads it (`WhyWindow`, kept by `keptWhy`): its main view's detailed images alone, each with the work still unsettled when
 *  its hold decided (`reasons`) and what asked it (`causes`); the numbers of the first and last
 *  image of every view it recorded (`frames`, `null` with none), how many of them it details (the
 *  last ones, 512 at most), and the times of the first and last of those (`detailedAtMs`, `null`
 *  with none). */
export interface KeptWhy {
  readonly images: readonly {
    readonly atMs: number
    readonly reasons: readonly string[]
    readonly causes: readonly string[]
  }[]
  readonly frames: { readonly from: number; readonly to: number } | null
  readonly detailed: number
  readonly detailedAtMs: { readonly from: number; readonly to: number } | null
}

/** A why window of the panel (`StatsKeptWindows.why`), as far as the play reads it in the page. */
export interface WhyWindowRead {
  readonly frames: { readonly from: number; readonly to: number } | null
  readonly images: readonly {
    readonly atMs: number
    readonly role: string
    readonly causes: readonly string[]
    readonly reasons: readonly string[]
  }[]
}

/** A why window as the play keeps it (`KeptWhy`): only what the load is read from — its main
 *  view's images, the one place their view is chosen, three fields each —, the numbers of the first
 *  and last image of every view it recorded, how many of them it details, and when the first and
 *  last of those were drawn. Run in the page (`keepWindows`, `pageSide.ts`), so it reads no name of
 *  this module. */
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

/**
 * The windows of `whys` that reach `span`, each with the images of it the play could not read
 * there: those it recorded and did not detail (`undetailed`) and those of the windows skipped
 * between the one before and it (`skipped`: no poll read them). Both fall after the last detailed
 * image of the window before and before its own first: counted where that stretch meets the span.
 * A window reaches it by them, or by its detailed images: from its first to its last.
 */
function windowsOver(whys: readonly KeptWhy[], { fromAtMs, toAtMs }: Span) {
  const over: { why: KeptWhy; undetailed: number; skipped: number }[] = []
  let afterAtMs = -Infinity,
    lastTo: number | null = null
  for (const why of whys) {
    const { frames, detailedAtMs } = why
    const firstAtMs = detailedAtMs?.from ?? Infinity,
      endAtMs = detailedAtMs?.to ?? Infinity
    const unread = afterAtMs < toAtMs && firstAtMs > fromAtMs
    const undetailed = unread && frames ? frames.to - frames.from + 1 - why.detailed : 0
    const skipped = unread && frames && lastTo !== null ? Math.max(0, frames.from - lastTo - 1) : 0
    if (undetailed || skipped || (firstAtMs < toAtMs && endAtMs >= fromAtMs))
      over.push({ why, undetailed, skipped })
    if (frames) lastTo = frames.to
    if (detailedAtMs) afterAtMs = detailedAtMs.to
  }
  return over
}

/**
 * What the main view's images of `whys` within `span` say of the load: how many why windows
 * reach the span (`windowsOver`), how many images there were, how many named each of the
 * `LOADING_REASONS`, how many named a run-time field built — a field or more landed since the image
 * before —, whether the pass still loaded (any of them), and, where images of the span went
 * unread — undetailed, or of windows skipped —, how many (`partial`). The panel's why windows
 * follow one another, never overlapping: an image is read once. No image (`images` 0) where none
 * of the main view was read in the span.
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
 *  main view read in it — said partial before that where images of the pass went unread —, or
 *  what they say, partial where images of the pass went unread. */
export function loadingLine(pass: number | null, loading: ReturnType<typeof loadingOf>) {
  const { windows, partial } = loading
  if (!windows) return `- pass ${pass}: load unread (no why window read over the pass)`
  const read = `${windows} why window${windows === 1 ? '' : 's'}`
  const part = partial
    ? `; partial: ${partial.undetailed} images undetailed, ${partial.skipped} skipped`
    : ''
  if (!loading.images && partial)
    return `- pass ${pass}: load unread (${read}, none detailed in the pass${part})`
  if (!loading.images)
    return `- pass ${pass}: load unread (${read}, no main-view image in the pass)`
  const { reasons, fieldsBuilt } = loading
  const counts = LOADING_REASONS.map((name) => `${name} ${reasons[name]}`).join(', ')
  return (
    `- pass ${pass}: still loading: ${loading.loading ? 'yes' : 'no'}, fields built: ` +
    `${fieldsBuilt} (images naming one, of ${loading.images}; ${counts}${part})`
  )
}
