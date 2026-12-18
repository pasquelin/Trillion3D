import { refusal } from '../../../../sdk-core/src/contracts/nameMatch.ts'
import {
  removedName,
  renamed,
  renamedValue,
} from '../../../../sdk-core/src/contracts/renamedNames.ts'
import {
  settingFits,
  settingTakes,
  type SettingRule,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import {
  SETTING_FAMILIES,
  type FamilyName,
} from '../../../../sdk-core/src/runtime/settingFamilies.ts'
import { refuseName } from '../../../../sdk-core/src/world/fields/fieldWrite.ts'
import { PLACED_IN } from '../../../../sdk-core/src/runtime/placedOptions.ts'
import {
  WORLD_OPTION_MEMBERS,
  WORLD_READ_ONCE,
} from '../../../../sdk-core/src/world/fields/worldOptionTables.ts'
import type { WorldSettings } from './settings.ts'
import type { WorldParts } from './worldParts.ts'

/** The family names, in `SETTING_FAMILIES`' order. */
const FAMILY_NAMES = Object.keys(SETTING_FAMILIES)

/** A family of the world's switches read and written by its field's name. */
type ByField = { get(field: string): unknown; setOne(field: string, option: unknown): void }

/** Whether `field` is one of the rules of the family `name`, written by the family's own writer;
 *  a field of it that is not is a world option placed in it (`PLACED_IN`), its world member's. */
const ruled = (name: FamilyName, field: unknown) =>
  Object.hasOwn(SETTING_FAMILIES[name].rules, field as string)

/** The family `family` names, its field `field` checked — names taken, two lookups by key —:
 *  refused by name where the world holds none of them, an option the world reads once, when it is
 *  made, or one a world member writes live (`world.budget.geometryPool`) named as such. */
function familyOf(family: unknown, field: unknown): FamilyName {
  if (typeof family !== 'string' || !Object.hasOwn(SETTING_FAMILIES, family))
    refuseName(family, FAMILY_NAMES, 'settings', 'family')
  const name = family as FamilyName
  const placed = PLACED_IN[name]
  if (typeof field === 'string') {
    if (ruled(name, field) || placed?.includes(field)) return name
    // The engine keeps no family of a removed setting: named in none, never in one not its own.
    if (removedName(field)) refusal('settings')(`${field} was removed`)
  }
  if ((WORLD_READ_ONCE as readonly unknown[]).includes(field))
    refusal('settings')(
      `${String(field)} is read once, when the world is made: give it to createWorld`,
    )
  const members: Readonly<Record<string, string>> = WORLD_OPTION_MEMBERS
  if (typeof field === 'string' && Object.hasOwn(members, field))
    refusal('settings')(`${field} is written live through world.${members[field]}`)
  const fields = Object.keys(SETTING_FAMILIES[name].rules)
  return refuseName(field, placed ? [...fields, ...placed] : fields, `settings.${name}`)
}

/** The family of the world's switches named `name`. */
const familyIn = ({ switches }: WorldParts, name: FamilyName) =>
  (switches.families as unknown as Record<FamilyName, ByField>)[name]

/** The world's members, a placed setting among them (`world.pixelError`), by name. */
const membersOf = ({ switches }: WorldParts) => switches as unknown as Record<string, unknown>

/** The placed setting `field` of the family `name` written through its world member
 *  (`world.pixelError`): `null` gives one its registry holds back to the preset, as
 *  `world.temporalAntialiasing` takes it; a value its registry entry does not take is refused by
 *  name, a `TypeError`, as a family's rule refuses one. */
function setPlaced(parts: WorldParts, name: FamilyName, field: string, value: unknown) {
  const settings: WorldSettings = parts.switches.settings
  // An entry of the registry read as the rule it holds: its kind, its range, its names.
  const entry = (settings.table as unknown as Readonly<Record<string, SettingRule>>)[field]
  if (entry && value == null) return settings.clear(field as never, 'page')
  if (entry && !settingFits(entry, value))
    refusal(`settings.${name}`)(`${field} must be ${settingTakes(entry)}, got ${String(value)}`)
  membersOf(parts)[field] = value
}

/** `Fields.settings.set`: the page's setting written through the family's own writer, a placed
 *  setting through its world member (`setPlaced`), once the world is known live. A family, a
 *  setting or a value named as it was before it was renamed is read under its new name. */
export function setSetting(parts: WorldParts, family: unknown, given: unknown, value: unknown) {
  const field = renamed('key', given)
  const name = familyOf(renamed('family', family), field)
  parts.live()
  const taken = renamedValue(field as string, value)
  if (ruled(name, field)) familyIn(parts, name).setOne(field as string, taken)
  else setPlaced(parts, name, field as string, taken)
}

/** `Fields.settings.get`: the setting resolved over the page and the quality preset; a family or
 *  a setting named as it was before it was renamed read under its new name. */
export function getSetting(parts: WorldParts, family: unknown, given: unknown): unknown {
  const field = renamed('key', given)
  const name = familyOf(renamed('family', family), field)
  return ruled(name, field)
    ? familyIn(parts, name).get(field as string)
    : membersOf(parts)[field as string]
}
