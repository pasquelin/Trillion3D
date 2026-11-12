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
import type { WORLD_CLOCK_RULES, WorldClock } from '../session/world/frames/worldClock.ts'
import type { LISTENER_RULES, WorldListener } from '../audio/listener.ts'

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
  PartitionGridField,
  PartitionGridFieldInput,
  PartitionGridFieldValue,
} from './gridByName.ts'
export type {
  PartitionSourceByName,
  PartitionSourceField,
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
   * Writes the field `name` of the world's clock (`world.clock`: `paused`, `timeDilation`) by its
   * name, through its member: the same rule and the same `TypeError` as the typed write.
   * @throws TypeError naming a field it takes none of, or a value its field does not take.
   * @example byName.set(world.clock, 'timeDilation', 0.25)
   */
  set<N extends keyof typeof WORLD_CLOCK_RULES>(
    target: WorldClock,
    name: N,
    value: WorldClock[N],
  ): void
  /**
   * Writes the field `name` of the world's listener (`world.listener`: `volume`, `paused`,
   * `timeScale`, `maxVoices`, `occlusionTraces`, `hrtf`) by its name, through its member: the same
   * rule and the same `TypeError` as the typed write.
   * @throws TypeError naming a field it takes none of, or a value its field does not take.
   * @example byName.set(world.listener, 'volume', 0.5)
   */
  set<N extends keyof typeof LISTENER_RULES>(
    target: WorldListener,
    name: N,
    value: WorldListener[N],
  ): void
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
   * The field `name` of the world's clock (`world.clock`: `time`, `paused`, `timeDilation`) by its
   * name, as its member reads it.
   * @throws TypeError naming a field it takes none of.
   */
  get<N extends 'time' | keyof typeof WORLD_CLOCK_RULES>(target: WorldClock, name: N): WorldClock[N]
  /**
   * The field `name` of the world's listener (`world.listener`) by its name, as its member reads it.
   * @throws TypeError naming a field it takes none of.
   */
  get<N extends keyof typeof LISTENER_RULES>(target: WorldListener, name: N): WorldListener[N]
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
  /**
   * The default of the field `name` for the kind of `target`: what a fresh object of that kind
   * holds, as the maker of that kind makes it of no option (`light.spot()`, `material.meshPhysical()`,
   * a mesh of its primitive, an effect pass of its class), as Unreal's class default object holds
   * it — a spot's and a point's each their own maker's —, read as `get` reads it: a colour its
   * linear `[r, g, b]`, a field the kind leaves unset `null`. Read once a kind, then shared and
   * frozen: a call allocates nothing. A material instance's default is its parent's value
   * (`byName.get(instance.parent, name)`, read at the call), as Unreal's reset to default reads an
   * instance's archetype.
   * @throws TypeError for any other target, or naming a field its type takes none of.
   * @example byName.defaultOf(light.spot(), 'intensity') // 5000
   */
  defaultOf<T extends FieldTarget, N extends string>(
    target: T,
    name: KnownName<N, FieldName<FieldOwnerOf<T>>>,
  ): Readonly<FieldValue<FieldOwnerOf<T>, N>>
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
