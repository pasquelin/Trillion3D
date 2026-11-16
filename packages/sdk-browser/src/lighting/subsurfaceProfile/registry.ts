import {
  resolveSubsurfaceProfile,
  type SubsurfaceProfile,
  type SubsurfaceProfileInput,
} from '../../../../sdk-core/src/lighting/subsurfaceProfile/profile.ts'
import { ownedHolds, profileTable } from '../profileTable.ts'

/** The most profiles the table holds beside the default skin's row 0. */
const MAX_REGISTERED_PROFILES = 255

/** What a free row reads: the default skin's profile — no material draws with it. */
const FREE_ROW = resolveSubsurfaceProfile({})

/** The table's rows, row 1 first: a profile held, or `FREE_ROW` where its last record let it go;
 *  a profile is its fields as the default skin's complete them (`resolveSubsurfaceProfile`). */
const table = profileTable<SubsurfaceProfile, SubsurfaceProfile>(
  'subsurface',
  MAX_REGISTERED_PROFILES,
  FREE_ROW,
  (profile) => JSON.stringify(profile),
)
/** The row each owner (a material's record) holds. */
const holds = ownedHolds((row: number) => table.release(row))

/**
 * THE PROFILES THE MATERIALS NAME, held by their records (`profileTable`): the row of the profile
 * table `input` takes for `owner`, a material's record — 0, the default skin's, for none —, the row
 * it held before given back, and the hook that gives the last one back when the record is disposed
 * set once. Throws past 255 distinct profiles held at once.
 */
export function holdSubsurfaceProfile(
  owner: { released: Set<() => void> },
  input: SubsurfaceProfileInput | null | undefined,
) {
  if (!input && !holds.holds(owner)) return 0
  // The new hold is taken before the old one is given back: a record that stays on its profile
  // keeps its row.
  const row = input ? table.take(resolveSubsurfaceProfile(input)) : 0
  holds.hold(owner, row)
  return row
}

/** What `registeredSubsurfaceProfiles` answers: one record, its revision written again at each
 *  ask — read every image by the lights' rows and each view's profiles, it is made once. */
const registered: { readonly profiles: typeof table.rows; revision: number } = {
  profiles: table.rows,
  revision: table.revision,
}

/** The profiles held, in the order of their rows (row 1 the first; a free row reads the default
 *  skin's), and the number of the collection (it moves with each row taken or freed): one record,
 *  read before the next ask. */
export function registeredSubsurfaceProfiles(): {
  readonly profiles: typeof table.rows
  readonly revision: number
} {
  registered.revision = table.revision
  return registered
}
