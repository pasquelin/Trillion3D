import type { PageSurface } from './surface.ts'
import { createWriteJournals } from '../../../../sdk-core/src/runtime/writeJournals.ts'

/** THE WRITES OF SURFACE RECORDS: a record's owner writes it in place and calls `surfaceWritten`,
 *  which lands it in every open journal (`createWriteJournals`). */
export const surfaceJournals = createWriteJournals<PageSurface>()

/** How many surface records were written: what `surfacesRevision` reads. */
let revision = 0

/** The number every surface write moves: the same at two reads, no surface was written between —
 *  what a reader that reads every surface again at any write compares, holding no journal. */
export const surfacesRevision = () => revision

/** `record` was written in place: its version moves — what a memo keyed on the record compares —,
 *  the surfaces' revision with it, and every open journal hears it. */
export function surfaceWritten(record: PageSurface) {
  record.version++
  revision++
  surfaceJournals.written(record)
}
