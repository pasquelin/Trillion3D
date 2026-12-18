import type { MeasuredWorld } from '../explorer.ts'
import {
  decidedAtOpen,
  resolveSetting,
  type SettingOptions,
} from '../../../../sdk-core/src/contracts/settingRules.ts'
import { writeAtOpen } from './atOpenWrites.ts'
import {
  memberOf,
  setterOf,
  SETTING_FAMILIES,
  type FamilyRules as Rules,
  type FamilyTable,
} from '../../../../sdk-core/src/runtime/settingFamilies.ts'
import type { WorldSettings } from './settings.ts'
import {
  currentKey,
  currentKeys,
  removedName,
} from '../../../../sdk-core/src/contracts/renamedNames.ts'
import { PLACED_IN } from '../../../../sdk-core/src/runtime/placedOptions.ts'

/** What is said of `written`, a field of a family's object at `place` read as `name` (`currentKey`), that none of its `rules` hold:
 *  the name the page wrote, with the one it took where it was renamed, and the world member that writes it where it is a world option
 *  placed in the family (`placed`); a setting the engine removed (`removedName`) said removed and left out of the object, never
 *  removed from `place`, a family that may never have been its own. */
function unknownSetting(place: string, written: string, name: string, placed: readonly string[]) {
  if (removedName(written))
    return `[trillion3d] removed setting "${written}" left out of the object written to ${place}; the object's other settings are taken`
  const field = written === name ? `"${name}"` : `"${written}" (now "${name}")`
  if (placed.includes(name))
    return `[trillion3d] ${field} is not a setting of ${place}: it is written through world.${name}; the object's other settings are taken`
  return `[trillion3d] unknown setting ${field} in ${place}; the object's other settings are taken`
}

/** Says once by the name the page wrote each of `options`' fields that none of `rules` holds under
 *  the name it took (`currentKey`, `unknownSetting`), never thrown: `said` holds the names said
 *  already, a world and a family, so a later write of one allocates nothing. */
function sayUnknown(
  options: object,
  rules: Rules,
  said: Set<string>,
  place: string,
  placed: readonly string[],
) {
  for (const written in options) {
    const name = currentKey(written)
    // The old name of a setting removed since was said removed where it was read (`currentKeys`).
    if (written !== name && removedName(written)) continue
    if (!Object.hasOwn(rules, name) && !said.has(written)) {
      said.add(written)
      console.warn(unknownSetting(place, written, name, placed))
    }
  }
}

/** The values of the family of rules `R`, by field. */
type Values<R extends Rules> = { -readonly [F in keyof R]: R[F]['default'] }
/** A field of the family of rules `R`. */
type Field<R extends Rules> = keyof R & string
/** The world's registry of settings as the family of rules `R` reads and writes it. */
type Registry<R extends Rules> = {
  get(name: string): R[Field<R>]['default']
  set(name: string, value: R[Field<R>]['default'], source: 'page'): void
  clear(name: string, source: 'page'): void
  watch(name: string, hook: (value: R[Field<R>]['default']) => void): void
}
/** A family's writer of one setting into a session (`ruledSwitches`'s `write`). */
type FieldWrite<R extends Rules> = (session: MeasuredWorld, field: Field<R>, value: never) => void

/** The hook a family's `watch` sets on `field`: its resolved value written into the open session
 *  (`write`), where one is, and a frame asked (`invalidate`). */
function writeIntoSession<R extends Rules>(
  field: Field<R>,
  session: () => MeasuredWorld | null,
  write: FieldWrite<R>,
  invalidate: () => void,
) {
  return (value: R[Field<R>]['default']) => {
    const opened = session()
    if (opened) write(opened, field, value as never)
    invalidate()
  }
}

/**
 * A family of settings declared by rule (`settingRules.ts`) among the world's switches
 * (`switches.ts`): each field a render setting of the world's registry under its own name
 * (`settings.ts`), read by the one resolver of the rules (`resolveSetting`) wherever it is
 * written.
 * - `page` writes the settings the page opened the world with, at the page's priority;
 * - `get` is one of its settings resolved over the page and the preset;
 * - `values` is the family resolved over the page and the preset, by field: what a session opens
 *   with;
 * - `watch` writes each resolved value that changes into the open session (`write`, the family's
 *   setter of a session) and asks for a frame;
 * - `apply` writes into the session just opened each setting the page changed since it was given
 *   its options;
 * - `setOne` writes the page's `option` of one field, `null` or `undefined` giving it back to the
 *   preset; `set` each the `options` name, one left out staying as it is, a name none of its rules
 *   holds said once by name and the others taken (`unknownSetting`; `Fields.settings.set` refuses
 *   one, a `TypeError`). Once a session read the settings (`watch`'s `holds`), a setting wholly
 *   decided when the world opens (`atOpen`) is refused by name, its value left as the session read
 *   it (`writeAtOpen`, said once a world at `place`).
 * The registry is typed over every family at once; a family names its own fields alone.
 */
function ruledSwitches<R extends Rules>(
  settings: WorldSettings,
  rules: R,
  write: FieldWrite<R>,
  place: string,
  placed: readonly string[] = [],
) {
  const fields = Object.keys(rules) as Field<R>[]
  /** The names of a family object's fields none of its rules hold, said once each (`sayUnknown`). */
  const unknown = new Set<string>()
  const registry = settings as unknown as Registry<R>
  /** The page's `option` of `field`, as its one resolver reads it (a level also takes a switch). */
  const pageSet = (field: Field<R>, option: SettingOptions<R>[Field<R>]) =>
    registry.set(field, resolveSetting(rules[field], option as never), 'page')
  /** Whether a session read the world's settings (`watch`): the one open, or one opening past its
   *  read — an opening still waiting before it (the scene, a hidden page, the device) takes the
   *  write. A switch decided in part goes on to the session, whose writer says the part
   *  (`familyWriters`). */
  let holds = () => false
  const setOne = (field: Field<R>, option: SettingOptions<R>[Field<R>]) => {
    const rule = rules[field]
    if (
      holds() &&
      decidedAtOpen(rule) === true &&
      !writeAtOpen(settings, `${place}.${field}`, rule, option, registry.get(field))
    )
      return
    if (option == null) registry.clear(field, 'page')
    else pageSet(field, option)
  }
  return {
    page(options: SettingOptions<R>) {
      for (const field of fields) if (options[field] != null) pageSet(field, options[field]!)
    },
    get: <F extends Field<R>>(field: F) => registry.get(field) as R[F]['default'],
    values: () =>
      Object.fromEntries(fields.map((field) => [field, registry.get(field)])) as Values<R>,
    watch(
      session: () => MeasuredWorld | null,
      invalidate: () => void,
      held: () => boolean = () => false,
    ) {
      holds = held
      for (const field of fields)
        registry.watch(field, writeIntoSession<R>(field, session, write, invalidate))
    },
    apply(opened: MeasuredWorld, given: SettingOptions<R>) {
      for (const field of fields)
        if (registry.get(field) !== given[field]) write(opened, field, registry.get(field) as never)
    },
    setOne,
    set(options: SettingOptions<R>) {
      // A setting written under the name it had before it was renamed is read under its new one.
      const given = currentKeys(options)
      for (const field of fields) if (field in given) setOne(field, given[field])
      // A field no rule holds is said by the name the page wrote, once a world and a family, never thrown: the others are taken.
      sayUnknown(options, rules, unknown, place, placed)
    },
  }
}

/** The session's writer of one setting of a family: `session.setCut(field, value)` for the cut. */
type Write = (session: MeasuredWorld, field: string, value: never) => void

/** The families whose session writer is not the method `setterOf` names, which takes `(field, value)`:
 *  the cluster raster has one method for each of its settings (`setSoftwareRaster`,
 *  `setHardwareRasterEdgePixels`, `setDepthBinning`, `setDepthBinsMinZ`,
 *  `setDepthBinsMaxZ`), told apart by the field. Every other family is written by
 *  `writerOf`. */
const WRITERS: Readonly<Record<string, Write>> = {
  raster: (session, field, value) => {
    switch (field) {
      case 'softwareRaster':
        return session.setSoftwareRaster(value as boolean)
      case 'hardwareRasterEdgePixels':
        return session.setHardwareRasterEdgePixels(value as number)
      case 'depthBinning':
        return session.setDepthBinning(value as boolean)
      case 'depthBinsMinZ':
        return session.setDepthBinsMinZ(value as number)
      default:
        return session.setDepthBinsMaxZ(value as number)
    }
  },
}

/** The writer of the family `name`: its override, else the session's method `setterOf(name)`. */
const writerOf = (name: string): Write =>
  WRITERS[name] ??
  ((session, field, value) =>
    (session as unknown as Record<string, (field: string, value: unknown) => void>)[setterOf(name)](
      field,
      value,
    ))

/** The family `name`'s rules read and written over the registry. */
type Ruled<R extends Rules> = ReturnType<typeof ruledSwitches<R>>

/** The world's families by rule over its registry `settings` (`SETTING_FAMILIES`, in its order), each
 *  read by its rules' one resolver and written into a session by its own setter. */
export type WorldFamilies = {
  [N in keyof typeof SETTING_FAMILIES]: Ruled<(typeof SETTING_FAMILIES)[N]['rules']>
}

/** The world's families by rule over its registry `settings`: every row of `table`
 *  (`SETTING_FAMILIES`) made one `ruledSwitches`, read by its rules' one resolver and written into a
 *  session by `writerOf` its name. */
export const worldFamilies = (
  settings: WorldSettings,
  table: FamilyTable = SETTING_FAMILIES,
): WorldFamilies =>
  Object.fromEntries(
    Object.entries(table).map(([name, family]) => [
      name,
      ruledSwitches(
        settings,
        family.rules,
        writerOf(name),
        `world.${memberOf(name, table)}`,
        PLACED_IN[name as keyof typeof PLACED_IN],
      ),
    ]),
  ) as unknown as WorldFamilies
