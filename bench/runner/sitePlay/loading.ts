// Whether a pass still played the world's load: the panel's why windows (`StatsKeptWindows.why`),
// kept beside its time windows, read for the main view's images within the pass. A pass that still
// builds a run-time field, waits for a cut's pages or reads pages in is no steady reading: its
// cadence carries that work (#1606, #1673).
import type {
  UnsettledReason,
  WHY_CAUSES,
} from '../../../packages/sdk-browser/src/diagnostic/why/names.ts'
import { within, type Span } from './span.ts'

/** A why window of the panel, as far as the play reads it (`WhyWindow`, kept by `keepWindows` in
 *  `pageSide.ts`): its main view's detailed images alone, each with the work still unsettled when
 *  its hold decided (`reasons`) and what asked it (`causes`); how many images of every view it
 *  recorded (`frames`, `to - from + 1`) and how many of them it details (at most its last 512). */
export interface KeptWhy {
  readonly images: readonly {
    readonly atMs: number
    readonly reasons: readonly string[]
    readonly causes: readonly string[]
  }[]
  readonly recorded: number
  readonly detailed: number
}

/** The work still unsettled that says the world loads (`UNSETTLED_REASONS`): run-time fields
 *  building, a cut's pages pending, pages being read in. */
export const LOADING_REASONS = [
  'fieldsBuilding',
  'cutPending',
  'residencyBusy',
] as const satisfies readonly UnsettledReason[]

/** The cause a run-time field's landing names
 *  (`lighting/distanceField/runtime/sessionFields.ts`). */
const FIELD_BUILT: (typeof WHY_CAUSES)[number] = 'distanceFieldBuilt'

/**
 * What the main view's images of `whys` within `span` say of the load: how many images there
 * were, how many named each of the `LOADING_REASONS`, how many named a run-time field built — a
 * field or more landed since the image before —, whether the pass still loaded (any of them), and,
 * where a window details fewer images than it recorded, how many of how many (`partial`), of the
 * `windows` read. The panel's why windows follow one another, never overlapping: an image is read
 * once. No image (`images` 0) where none of the main view fell in the span.
 */
export function loadingOf(whys: readonly KeptWhy[], span: Span) {
  const reasons = Object.fromEntries(LOADING_REASONS.map((name) => [name, 0])) as Record<
    (typeof LOADING_REASONS)[number],
    number
  >
  let images = 0,
    fieldsBuilt = 0,
    recorded = 0,
    detailed = 0
  for (const why of whys) {
    recorded += why.recorded
    detailed += why.detailed
    for (const image of why.images) {
      if (!within(image.atMs, span)) continue
      images++
      for (const name of LOADING_REASONS) if (image.reasons.includes(name)) reasons[name]++
      if (image.causes.includes(FIELD_BUILT)) fieldsBuilt++
    }
  }
  const loading = fieldsBuilt > 0 || LOADING_REASONS.some((name) => reasons[name] > 0)
  const partial = detailed < recorded ? { detailed, recorded } : null
  return { windows: whys.length, images, reasons, fieldsBuilt, loading, partial }
}

/** The one line of a pass's load (`loadingOf`): no why window read, none of the main view in the
 *  pass, or what they say — partial where they detail fewer images than they recorded. */
export function loadingLine(pass: number | null, loading: ReturnType<typeof loadingOf>) {
  const { windows } = loading
  if (!windows) return `- pass ${pass}: load unread (no why window read)`
  if (!loading.images)
    return `- pass ${pass}: load unread (${windows} why windows, no main-view image in the pass)`
  const { reasons, fieldsBuilt, partial } = loading
  const counts = LOADING_REASONS.map((name) => `${name} ${reasons[name]}`).join(', ')
  const part = partial
    ? `; partial: ${partial.detailed} of ${partial.recorded} images detailed`
    : ''
  return (
    `- pass ${pass}: still loading: ${loading.loading ? 'yes' : 'no'}, fields built: ` +
    `${fieldsBuilt} (images naming one, of ${loading.images}; ${counts}${part})`
  )
}
