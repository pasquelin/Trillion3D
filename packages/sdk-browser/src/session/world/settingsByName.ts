import type { KnownName } from '../../../../sdk-core/src/runtime/byName.ts'
import type { SettingOptions } from '../../../../sdk-core/src/contracts/settingRules.ts'
import type {
  FamilyName,
  FamilyValues,
  SETTING_FAMILIES,
  WORLD_SETTING_PLACES,
} from '../../../../sdk-core/src/runtime/settingFamilies.ts'
import type { WorldSwitches } from './switches.ts'
import type { World } from './world.ts'
import type { PLACED_OPTIONS } from '../../../../sdk-core/src/world/fields/placedOption.ts'

type Families = typeof SETTING_FAMILIES
/** The world's option a setting placed in family `F` is written by (`WORLD_SETTING_PLACES`):
 *  `pixelError` in the cut, `temporalAntialiasing` in the temporal pass, `bounce` in the indirect
 *  light. */
type Placed<F> = {
  [K in keyof Places]: Places[K]['family'] extends F
    ? K extends keyof PlacedOptions
      ? PlacedOptions[K]
      : K
    : never
}[keyof Places]
type Places = typeof WORLD_SETTING_PLACES
type PlacedOptions = typeof PLACED_OPTIONS
/** A field of the family `F`: one of its rules', or a setting placed in it, where `F` is a family's
 *  literal name; any name where `F` is one read at run time. */
export type SettingField<F extends string> = F extends FamilyName
  ? (keyof Families[F]['rules'] & string) | Placed<F>
  : string
/** What field `K` of family `F` takes as the family's accessor does (`null` gives it back to the
 *  quality preset), a placed setting as its world member does, `null` too; a value read at run time, checked
 *  there, where a name is. */
export type SettingFieldOption<F extends string, K extends string> = string extends F | K
  ? unknown
  : F extends FamilyName
    ? K extends keyof SettingOptions<Families[F]['rules']>
      ? SettingOptions<Families[F]['rules']>[K]
      : K extends Placed<F>
        ? WorldSwitches[K & keyof WorldSwitches] | null
        : never
    : unknown
/** What field `K` of family `F` holds, resolved over the page and the quality preset; a switch, a
 *  number, a name or a vector where the names are read at run time. */
export type SettingFieldValue<F extends string, K extends string> = string extends F | K
  ? boolean | number | string | readonly number[]
  : F extends FamilyName
    ? K extends keyof FamilyValues<F>
      ? FamilyValues<F>[K]
      : K extends Placed<F>
        ? WorldSwitches[K & keyof WorldSwitches]
        : never
    : boolean | number | string | readonly number[]

/**
 * A world's settings by rule by name (`Fields.settings`), as Unreal's Details panel writes a
 * property by its path: `family` one of `SETTING_FAMILIES` (`world.bloom`'s `bloom`, the schema's
 * families), `field` one of its settings or one the registry places in it (`WORLD_SETTING_PLACES`:
 * `pixelError` in `cut`, `temporalAntialiasing` in `temporal`, `bounce` in `indirectLight`). Each
 * call goes through the family's own reader and writer, the one `world.bloom = { … }` reaches — a
 * placed setting through its world member, `world.pixelError` —: the same refusals, the same frame
 * asked, the same value read. An option the world reads once, when it is made
 * (`WORLD_OPTION_PLACES`' `readOnce`), is refused by name: it is `createWorld`'s.
 */
export interface WorldSettingsByName {
  /**
   * The setting `field` of the family `family` of `world`, resolved over the page and the quality
   * preset.
   * @throws TypeError for anything but a world `createWorld` made, naming a family the world has
   *   none of, a field the family has none of, or an option read once.
   * @example byName.settings.get(world, 'film', 'filmGrainIntensity')
   */
  get<F extends string, K extends string>(
    world: World,
    family: KnownName<F, FamilyName>,
    field: KnownName<K, SettingField<F>>,
  ): SettingFieldValue<F, K>
  /**
   * Writes the page's setting `field` of the family `family` of `world` at once, applied from the
   * next frame over the quality preset; `null` gives it back to the preset. Nothing is written when
   * anything is refused.
   * @throws TypeError for anything but a world `createWorld` made, naming a family the world has
   *   none of, a field the family has none of, an option read once, or a value the setting does not
   *   take, with the values it takes; Error on a disposed world.
   * @example byName.settings.set(world, 'film', 'filmGrainIntensity', 0.25)
   */
  set<F extends string, K extends string>(
    world: World,
    family: KnownName<F, FamilyName>,
    field: KnownName<K, SettingField<F>>,
    value: SettingFieldOption<F, K>,
  ): void
}
