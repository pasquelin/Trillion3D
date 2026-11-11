import type { KnownName } from '../../../sdk-core/src/runtime/byName.ts'
import type { World } from '../session/world/world.ts'
import type { WorldPhysics } from './worldPhysics.ts'

/** The running physics' fields by name (`Fields.physics`): the world's own members
 *  (`world.physics.enabled`…), as their declarations type and say them — what the LLM kit
 *  publishes (`OBJECT_DEFAULTS_SCHEMA.fields.PhysicsFields`). The options read once, when the
 *  physics starts (`WorldPhysicsOptions`' `step`, `restitutionThreshold`), are none of them. */
export type PhysicsFields = Pick<
  WorldPhysics,
  'enabled' | 'paused' | 'timeScale' | 'simulationRange'
>
/** A field of the running physics a form names. */
export type PhysicsField = keyof PhysicsFields
/** What field `N` holds; any field's value where the name is read at run time. */
export type PhysicsFieldValue<N extends string> = N extends PhysicsField
  ? PhysicsFields[N]
  : PhysicsFields[PhysicsField]
/** What field `N` takes; a value read at run time, checked there, where the name is. */
export type PhysicsFieldInput<N extends string> = N extends PhysicsField
  ? PhysicsFields[N]
  : unknown

/**
 * A world's running physics' fields by name (`Fields.physics`), as a form or a saved file names
 * them: each read and written through its own member, the one `world.physics.timeScale = 0.5`
 * reaches — the same bounds refused, the same frame asked. A field read once, when the physics
 * starts (`step`, `restitutionThreshold`, `budget`), is `createWorld`'s, never one of these.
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
   * Writes the field `field` of `world`'s running physics at once, through its member.
   * @throws TypeError for anything but a world `createWorld` made, naming a field the running
   *   physics has none of, or a value of another kind; RangeError for a number out of the field's
   *   bounds, as its member throws one; Error on a disposed world.
   * @example byName.physics.set(world, 'simulationRange', 200)
   */
  set<N extends string>(
    world: World,
    field: KnownName<N, PhysicsField>,
    value: PhysicsFieldInput<N>,
  ): void
}
