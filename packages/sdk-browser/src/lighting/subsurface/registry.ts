import {
  resolveSubsurfaceProfile,
  type SubsurfaceProfile,
  type SubsurfaceProfileInput,
} from '../../../../sdk-core/src/lighting/subsurfaceProfile/profile.ts'

/** The most profiles the table holds beside the default skin's row 0. */
const MAX_REGISTERED_PROFILES = 255

/** What a free row reads: the default skin's profile — no material draws with it. */
const FREE_ROW = resolveSubsurfaceProfile({})

/** A profile of the table: its row, how many material records hold it, its key. */
type Held = { row: number; count: number; key: string }

/** The table's rows, row 1 first: a profile held, or `FREE_ROW` where its last record let it go. */
const profiles: SubsurfaceProfile[] = []
const held = new Map<string, Held>()
const heldByRow = new Map<number, Held>()
const freeRows: number[] = []
/** The row each owner (a material's record) holds, and the hook that gives it back. */
const owned = new WeakMap<object, { row: number; hook: () => void }>()
let revision = 0

/** One hold of `input`'s row — from 1, the same row for the same profile (its fields as the
 *  default skin's complete them, `resolveSubsurfaceProfile`), a free one for a new profile. Throws
 *  past 255 distinct profiles held at once. */
function takeRow(input: SubsurfaceProfileInput) {
  const profile = resolveSubsurfaceProfile(input)
  const key = JSON.stringify(profile)
  const known = held.get(key)
  if (known) return (++known.count, known.row)
  if (held.size >= MAX_REGISTERED_PROFILES)
    throw new RangeError(`at most ${MAX_REGISTERED_PROFILES} subsurface profiles`)
  const row = freeRows.pop() ?? profiles.length + 1
  profiles[row - 1] = profile
  const entry = { row, count: 1, key }
  held.set(key, entry)
  heldByRow.set(row, entry)
  revision++
  return row
}

/** Gives back one hold of `row` (0, the default skin's, is never held); the last hold frees the
 *  row, and the table shrinks past its last held row. */
function releaseRow(row: number) {
  const entry = heldByRow.get(row)
  if (!entry || --entry.count > 0) return
  held.delete(entry.key)
  heldByRow.delete(row)
  profiles[row - 1] = FREE_ROW
  freeRows.push(row)
  while (profiles.length > 0 && !heldByRow.has(profiles.length)) {
    freeRows.splice(freeRows.indexOf(profiles.length), 1)
    profiles.pop()
  }
  revision++
}

/**
 * THE PROFILES THE MATERIALS NAME, held by their records: the row of the profile table `input`
 * takes for `owner`, a material's record — 0, the default skin's, for none —, the row it held
 * before given back, and the hook that gives the last one back when the record is disposed set
 * once. A profile no record holds frees its row: a page that names profile after profile — an
 * editor's slider dragged across one — keeps the rows of those its materials wear, never of all.
 */
export function holdSubsurfaceProfile(
  owner: { released: Set<() => void> },
  input: SubsurfaceProfileInput | null | undefined,
) {
  const before = owned.get(owner)
  if (!before && !input) return 0
  // The new hold is taken before the old one is given back: a record that stays on its profile
  // keeps its row.
  const row = input ? takeRow(input) : 0
  if (before) releaseRow(before.row)
  const hook =
    before?.hook ??
    (() => {
      releaseRow(owned.get(owner)!.row)
      owned.delete(owner)
    })
  owned.set(owner, { row, hook })
  owner.released.add(hook)
  return row
}

/** The profiles held, in the order of their rows (row 1 the first; a free row reads the default skin's), and the number of the
 *  collection (it moves with each row taken or freed). */
export const registeredSubsurfaceProfiles = () => ({ profiles, revision })
