import type { KnownName } from '../../../sdk-core/src/runtime/byName.ts'
import type {
  FieldInput,
  FieldName,
  FieldOwnerOf,
  FieldTarget,
  FieldValue,
} from '../../../sdk-core/src/world/fields/fieldTypes.ts'
import type { PhysicsByName } from '../physics/physicsByName.ts'
import type { PartitionGridByName } from './gridByName.ts'
import type { PartitionSourceByName } from './sourceByName.ts'
import { families } from '../session/host/families.ts'
import type { WorldSettingsByName } from '../session/world/settingsByName.ts'

// What a write by name is asked of, its classes the browser entry's alone, and the running physics'
// and a grid's fields by name.
export type { FieldOwnerOf, FieldTarget }
export type {
  PhysicsByName,
  PhysicsFieldInput,
  PhysicsFieldValue,
} from '../physics/physicsByName.ts'
export type {
  PartitionGridByName,
  PartitionGridFieldInput,
  PartitionGridFieldValue,
} from './gridByName.ts'
export type {
  PartitionSourceByName,
  PartitionSourceFieldInput,
  PartitionSourceFieldValue,
  PartitionSourceFields,
} from './sourceByName.ts'

/**
 * The fields by name, loaded (`fields()`): a field named at run time — by a form, a saved file, an
 * agent —, as Unreal's Details panel writes a property by its name, read and written at the call,
 * through the very member a page's code writes — a colour set in place, the same bounds refused,
 * the wearers and the world told the same, the same frame asked —, its name and value refused by
 * name before anything is written. A write by name is a write like any other: the last one wins,
 * whether it was typed or by name. A literal name and its value are checked by TypeScript too.
 */
export interface Fields {
  /**
   * Writes the field `name` of `target` — a material, a light, a mesh or an effect pass
   * (`world.effects`: a bloom, a depth of field, a motion blur, an outline; one of its `passes`,
   * whose class is read at run time, takes any pass's names, its own checked there) — by its name,
   * one the LLM kit publishes (`OBJECT_DEFAULTS_SCHEMA.fields`) and does not mark only read; `null`
   * unsets a field the object may leave unset. A set of switches (`lightingChannels`) is written
   * whole.
   * @throws TypeError for any other target, naming a field its type takes none of, or a value of
   *   another kind, past its field's bounds, or `null` for a field never unset, with what it takes.
   * @example byName.set(material, 'roughness', 0.4)
   * byName.set(bloom, 'intensity', 1.2)
   * byName.set(mesh, 'lightingChannels', { channel0: false, channel1: true, channel2: false })
   */
  set<T extends FieldTarget, N extends string>(
    target: T,
    name: KnownName<N, FieldName<FieldOwnerOf<T>>>,
    value: FieldInput<FieldOwnerOf<T>, N>,
  ): void
  /**
   * The field `name` of `target` by its name, as `set` takes it back: a colour its linear
   * `[r, g, b]`, a list or a set of switches a copy, a field left unset `null`.
   * @throws TypeError for any other target, or naming a field its type takes none of.
   * @example byName.get(light, 'color') // [1, 1, 1]
   */
  get<T extends FieldTarget, N extends string>(
    target: T,
    name: KnownName<N, FieldName<FieldOwnerOf<T>>>,
  ): FieldValue<FieldOwnerOf<T>, N>
  /** A world's settings by rule, by their family's name and their own (`WorldSettingsByName`). */
  readonly settings: WorldSettingsByName
  /** A world's running physics' fields by name (`PhysicsByName`). */
  readonly physics: PhysicsByName
  /** A partitioned model's grid's live fields by name (`PartitionGridByName`): its loading range. */
  readonly partitionGrid: PartitionGridByName
  /** A page's streaming source's settings by name (`PartitionSourceByName`): one each of its rules. */
  readonly partitionSource: PartitionSourceByName
}

/**
 * Loads the fields by name, once: the reflection data of the engine's objects and of a world's
 * settings and running physics — the tables of their fields' names, kinds and bounds — and their
 * checks, a family of its own fetched by the first call, as Unreal keeps a property's editor
 * metadata out of a shipping build: a page that names no field never downloads it, and no engine
 * object carries a member for it. Every read and write of what it resolves is synchronous.
 * @returns The fields by name (`Fields`), the same object at every call.
 * @throws EngineError `FAMILY_LOAD_FAILED` where the family could not load; a later call tries
 *   again.
 * @example const byName = await fields()
 * byName.set(material, 'roughness', 0.4)
 * byName.settings.set(world, 'film', 'filmGrainIntensity', 0.25)
 */
export async function fields(): Promise<Fields> {
  return (await families.fields.load()).fields
}
