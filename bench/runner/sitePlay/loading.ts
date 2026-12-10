// Whether a pass still played the world's load: the panel's why windows (`StatsKeptWindows.why`),
// kept beside its time windows, read for the main view's images within the pass. A pass that still
// builds a run-time field, waits for a cut's pages or reads pages in is no steady reading: its
// cadence carries that work (#1606, #1673).
import type {
  UnsettledReason,
  WHY_CAUSES,
} from '../../../packages/sdk-browser/src/diagnostic/why/names.ts'

/** A why window of the panel, as far as the play reads it (`WhyWindow`): its detailed images, each
 *  with its view's role, the work still unsettled when its hold decided (`reasons`) and what asked
 *  it (`causes`). */
export interface KeptWhy {
  readonly images: readonly {
    readonly atMs: number
    readonly role: string
    readonly reasons: readonly string[]
    readonly causes: readonly string[]
  }[]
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
 * What the main view's images of `whys` within `span` (ms on the world's clock, `fromAtMs`
 * included, `toAtMs` not) say of the load: how many images there were, how many named each of the
 * `LOADING_REASONS`, how many named a run-time field built — a field or more landed since the
 * image before —, and whether the pass still loaded: any of them. An image read in two windows
 * counts once.
 */
export function loadingOf(
  whys: readonly KeptWhy[],
  span: { readonly fromAtMs: number; readonly toAtMs: number },
) {
  const seen = new Set<number>()
  const reasons = Object.fromEntries(LOADING_REASONS.map((name) => [name, 0])) as Record<
    (typeof LOADING_REASONS)[number],
    number
  >
  let fieldsBuilt = 0
  for (const why of whys)
    for (const image of why.images) {
      const { atMs, role } = image
      if (role !== 'main' || atMs < span.fromAtMs || atMs >= span.toAtMs || seen.has(atMs)) continue
      seen.add(atMs)
      for (const name of LOADING_REASONS) if (image.reasons.includes(name)) reasons[name]++
      if (image.causes.includes(FIELD_BUILT)) fieldsBuilt++
    }
  const loading = fieldsBuilt > 0 || LOADING_REASONS.some((name) => reasons[name] > 0)
  return { images: seen.size, reasons, fieldsBuilt, loading }
}

/** The one line of a pass's load (`loadingOf`): none, or of no image, where no why window was
 *  read. */
export function loadingLine(pass: number | null, loading?: ReturnType<typeof loadingOf>) {
  if (!loading?.images) return `- pass ${pass}: load unread (no why window of the main view)`
  const { reasons, fieldsBuilt } = loading
  const counts = LOADING_REASONS.map((name) => `${name} ${reasons[name]}`).join(', ')
  return (
    `- pass ${pass}: still loading: ${loading.loading ? 'yes' : 'no'}, fields built: ` +
    `${fieldsBuilt} (images naming one, of ${loading.images}; ${counts})`
  )
}
