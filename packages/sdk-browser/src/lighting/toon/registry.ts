import { isTexture } from '../../../../sdk-core/src/texture/contract.ts'
import {
  resolveToonProfile,
  type ToonProfile,
  type ToonProfileInput,
} from '../../../../sdk-core/src/lighting/toonProfile/profile.ts'
import {
  TOON_PATTERN_SLOTS,
  TOON_PROFILE_ROWS,
  toonShadowExtinction,
} from '../../../../sdk-core/src/lighting/toonProfile/rows.ts'
import type { ToonBakeSource } from './bake.ts'
import { ownedHolds, profileTable } from '../profileTable.ts'

/** The most profiles the table holds beside the default profile's row 0. */
const MAX_REGISTERED_PROFILES = TOON_PROFILE_ROWS - 1

/** The toon records that hold the tables: the toon tables exist while there is one, with no profile named (the default profile's row) or several. */
let users = 0
let imageProfiles = 0

/** The images a profile wears, or none. */
export const toonImagesOf = (profile: ToonProfile): ToonBakeSource | undefined => {
  const source = {
    diffuseOffset: profile.diffuseRampOffsetTexture,
    specularOffset: profile.specularRampOffsetTexture,
    hatching: profile.shadowHatchingPatternTexture,
  }
  return source.diffuseOffset || source.specularOffset || source.hatching ? source : undefined
}

/** The table's rows, row 1 first: a profile, or nothing where its last material let it go (the row waits to be taken again); a
 *  profile's key is its fields, a texture by its name. One that wears images takes a pattern slot of the toon buffer. */
const table = profileTable<ToonProfile, undefined>(
  'toon',
  MAX_REGISTERED_PROFILES,
  undefined,
  (profile) => JSON.stringify(profile, (_, value) => (isTexture(value) ? value.id : value)),
  {
    admit(profile) {
      if (!toonImagesOf(profile)) return
      if (imageProfiles === TOON_PATTERN_SLOTS)
        throw new RangeError(`at most ${TOON_PATTERN_SLOTS} toon profiles wear images`)
      imageProfiles++
    },
    freed(profile) {
      if (toonImagesOf(profile)) imageProfiles--
    },
  },
)

/**
 * @internal THE TOON PROFILES THE MATERIALS NAME, counted as the materials hold them (`profileTable`): the row of the toon table a
 * material's `toonProfile` takes — 0, the default profile, for none; else a row from 1, the same row for the same profile (its fields as
 * the default profile completes them, `resolveToonProfile`, its images the same textures). A row is held until `releaseToonProfile`
 * gives it back as many times as it was taken. Throws past 255 profiles held, or past 16 that wear images (the pattern slots the toon
 * buffer holds). A caller that never gives a row back (`toonProfileRow`) keeps it for good.
 */
export const toonProfileRow = (input: ToonProfileInput | null | undefined) =>
  input ? table.take(resolveToonProfile(input)) : 0

/** @internal Gives back one hold of `row` (0, the default profile, is never held). */
export const releaseToonProfile = (row: number) => table.release(row)

/** What each owner (a material's record) holds: its row, and its place among the users of the toon tables if it is toon. */
const holds = ownedHolds(({ row, toon }: { row: number; toon: boolean }) => {
  table.release(row)
  if (toon && --users === 0) table.revision++
})

/**
 * The row `input` takes for `owner`, a material's record, which is a toon one (`toon`) or not: the row it held before is given back, and the hook that
 * gives the last one back when the record is disposed is set once. A toon record counts as a user of the toon tables, whatever its row: the default
 * profile's, 0, takes none. 0 for a record that is not toon (one that never was holds nothing).
 */
export function holdToonProfile(
  owner: { released: Set<() => void> },
  input: ToonProfileInput | null | undefined,
  toon: boolean,
) {
  if (!toon && !holds.holds(owner)) return 0
  const row = toon ? toonProfileRow(input) : 0
  // The new hold is counted before the old one is given back, so that a record that stays toon never drops the users to none.
  if (toon && users++ === 0) table.revision++
  holds.hold(owner, { row, toon })
  return row
}

const extinctions = new Float32Array(TOON_PROFILE_ROWS)
let extinctionsRevision = -1
const DEFAULT_EXTINCTION = /* @__PURE__ */ toonShadowExtinction(resolveToonProfile({}))

/**
 * The shadow extinction per centimetre of each profile row (the default profile's for a row nobody holds), what the shadow maps let a toon
 * pixel's light through by; none while no material is toon. The same array until the collection changes.
 */
export function toonShadowExtinctions() {
  if (users === 0) return undefined
  if (extinctionsRevision !== table.revision) {
    extinctions.fill(DEFAULT_EXTINCTION)
    table.rows.forEach((profile, i) => {
      if (profile) extinctions[i + 1] = toonShadowExtinction(profile)
    })
    extinctionsRevision = table.revision
  }
  return extinctions
}

/** The profiles held, in the order of their rows (row 1 the first; `undefined` for a row nobody holds), and the number of the collection (it grows with each change). */
export const registeredToonProfiles = () => ({
  profiles: table.rows,
  revision: table.revision,
  users,
})
