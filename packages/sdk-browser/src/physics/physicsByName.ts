import type { KnownName } from '../../../sdk-core/src/runtime/byName.ts'
import type { PhysicsBudget } from '../../../sdk-core/src/physics/options.ts'
import type { World } from '../session/world/world.ts'
import type { WorldPhysics } from './worldPhysics.ts'

/** The running physics' fields by name (`Fields.physics`): the world's own members
 *  (`world.physics.enabled`…), as their declarations type and say them — what the LLM kit
 *  publishes (`OBJECT_DEFAULTS_SCHEMA.fields.PhysicsFields`) —, the options its session starts with
 *  among them (`fixedStep`, the option `step`; `restitutionThreshold`; `penetrationSlop`;
 *  `budget`), each written live as its member is. */
export type PhysicsFields = Pick<
  WorldPhysics,
  | 'enabled'
  | 'paused'
  | 'timeScale'
  | 'simulationRange'
  | 'fixedStep'
  | 'restitutionThreshold'
  | 'penetrationSlop'
  | 'budget'
>
/** A field of the running physics a form names. */
export type PhysicsField = keyof PhysicsFields
/** The value the running physics' field `N` holds (`PhysicsFields`); any of its fields' values
 *  where the name is read at run time. */
export type PhysicsFieldValue<N extends string> = N extends PhysicsField
  ? PhysicsFields[N]
  : PhysicsFields[PhysicsField]
/** What field `N` takes — `budget` whole, its given keys over the defaults, as its member takes
 *  it —; a value read at run time, checked there, where the name is. */
export type PhysicsFieldInput<N extends string> = N extends 'budget'
  ? Partial<PhysicsBudget>
  : N extends PhysicsField
    ? PhysicsFields[N]
    : unknown

/**
 * A world's running physics' fields by name (`Fields.physics`), as a form or a saved file names
 * them: each read and written through its own member, the one `world.physics.timeScale = 0.5`
 * reaches — the same bounds refused, the same frame asked; an option the session starts with
 * taken as its member takes it: `fixedStep`, `restitutionThreshold` and `penetrationSlop` at the
 * next step, `budget` by the session opened again on it.
 */
export interface PhysicsByName {
  /**
   * The field `field` of `world`'s running physics.
   * @throws TypeError for anything but a world `createWorld` made, or naming a field the running
   *   physics has none of.
   * @example byName.physics.get(world, 'timeScale')
   */
  get<N extends string>(world: World, field: KnownName<N, PhysicsField>): PhysicsFieldValue<N>
  /**
   * Writes the field `field` of `world`'s running physics at once, through its member: `budget`
   * whole, its given keys over the current ones.
   * @throws TypeError for anything but a world `createWorld` made, naming a field the running
   *   physics has none of, a value of another kind, or a key that is no budget; RangeError for a
   *   number out of the field's bounds — a budget's too (`PHYSICS_BUDGET_RULES`) —, as its member
   *   throws one; Error on a disposed world.
   * @example byName.physics.set(world, 'simulationRange', 200)
   * byName.physics.set(world, 'fixedStep', 1 / 120)
   */
  set<N extends string>(
    world: World,
    field: KnownName<N, PhysicsField>,
    value: PhysicsFieldInput<N>,
  ): void
}
