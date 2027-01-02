// The shape every maker of the objects' defaults table (`objectMakers.ts`) takes (`Maker`), and the
// makers several of its types share: a node of one kind, a settings object no class holds, the
// settings a controller spreads into itself.
import { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import { OBJECT_SWITCH_RULES } from '../../../packages/sdk-core/src/contracts/objectAbi.ts'
import { audioDefaults as audio } from '../../../packages/sdk-browser/src/modules/audio/generators.ts'
import { resolvedMobility } from '../../../packages/sdk-browser/src/lighting/shadows/casters/castFlags.ts'
import { nodeCasting } from '../../../packages/sdk-browser/src/visibility/shader/castingMark.ts'
import type { SettingRule } from '../../../packages/sdk-core/src/contracts/settingRules.ts'

/** A fresh object of a kind, and what gives it back. */
interface Fresh {
  readonly object: object
  release(): void
}

/** How a type's kinds are made fresh and read. */
export interface Maker {
  /** The plain kind, whose values the rows without a kind give; none for a type of one kind. */
  readonly plain: string | null
  /** Its kinds, as the fresh objects name them. */
  kinds(): string[]
  /** A fresh object of `kind`. */
  make(kind: string | null): Fresh
  /** The value of `field` a fresh object holds: the field itself, unless the type says otherwise. */
  read?(object: object, field: string): unknown
  /** What the engine resolves `field` to on a fresh object that leaves it unset, by the function it
   *  resolves it with; `undefined` where the fresh object alone does not determine it. */
  resolve?(object: object, field: string): unknown
  /** The fields a kind holds of its own beyond the plain kind's: a physical material's `ior`. */
  extras?(object: object, plain: object): string[]
  /** The rules a colour field may be declared by, which say what its three numbers are. */
  readonly rules?: readonly Readonly<Record<string, SettingRule>>[]
  /** The rules the object's own code holds a number field to (`FIELD_RANGES`): the bounds its schema
   *  publishes and its `set` by name refuses past. */
  readonly ranges?: readonly Readonly<Record<string, SettingRule>>[]
  /** The rules of each member of a set of named numbers, by its field (`budget`,
   *  `PHYSICS_BUDGET_RULES`): the bounds its schema publishes and its write refuses past. */
  readonly members?: Readonly<Record<string, Readonly<Record<string, SettingRule>>>>
}

/** The mobility the engine gives a fresh node that names none (`resolvedMobility`): its casting mark
 *  alone, no skin or morph deforming it. */
export const resolveMobility: Maker['resolve'] = (object, field) =>
  field === 'mobility' ? resolvedMobility({ mark: nodeCasting(object as Object3D) }) : undefined

/** The rule of the load priority every node takes, a word or a number (`Object3D.loadPriority`):
 *  the range of a node whose kind reads no rule table of its own. */
export const NODE_PRIORITY = [{ loadPriority: OBJECT_SWITCH_RULES.loadPriority }]

/** A node of one kind made by `make`, given back by destroying it. */
export const node = (make: () => Object3D): Omit<Maker, 'plain'> => ({
  resolve: resolveMobility,
  kinds: () => [],
  ranges: NODE_PRIORITY,
  make() {
    const made = make()
    return { object: made, release: () => made.destroy() }
  },
})

/** A settings object no class holds, read as the engine reads one that names nothing: each field
 *  its default (`audio.read`); a default the engine works out from other fields (absent from
 *  `defaults`: a reverb's distances, from the attenuation's shape) is unset. */
export const settings = <T extends object>(
  defaults: { readonly [P in keyof T]-?: Exclude<T[P], undefined> },
  resolve?: Maker['resolve'],
): Maker => ({
  plain: null,
  resolve,
  kinds: () => [],
  make: () => ({ object: {}, release() {} }),
  read: (object, field) => audio.read(object as T, defaults, field as keyof T),
})

/** The settings a controller spreads into itself as it is made, read as they stand. */
export const spread = (defaults: object): Maker => ({
  plain: null,
  kinds: () => [],
  make: () => ({ object: defaults, release() {} }),
})
