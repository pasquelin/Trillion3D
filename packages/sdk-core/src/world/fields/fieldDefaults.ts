/**
 * THE DEFAULT OF A FIELD FOR AN OBJECT'S KIND (`Fields.defaultOf`), as Unreal's class default object
 * holds it: what a fresh object of the kind of the one asked holds, made by the maker of that kind
 * of no option — `light.spot()`, `material.meshPhysical()`, a mesh of its primitive, a pass of its
 * class —, every field read by name (`readField`) at the first ask of that kind, each value frozen,
 * then the object given back: every later ask is a lookup, allocating nothing. A material instance's
 * default is its parent's value, as Unreal's reset to default reads an instance's archetype. The
 * fields family's alone (`fieldsCode.ts`).
 */
import { Light } from '../light/light.ts'
import { Material } from '../material/material.ts'
import type { MaterialInstance } from '../material/materialInstance.ts'
import { Mesh, type Primitive } from '../object/mesh.ts'
import { fieldPasses } from './fieldOwners.ts'
import { FIELD_KINDS } from './fieldTables.ts'
import type { FieldOwner, FieldOwners, PassOwner } from './fieldTypes.ts'
import { kindOf, readField } from './fieldWrite.ts'

/** How a type's objects are told apart by kind, and how a fresh one of a kind is made and given
 *  back. */
interface KindMaker<T> {
  kindOf(object: T): string
  make(kind: string): T
  release(made: T): void
}

/** Each effect pass, made of no option: one kind a class. */
const PASSES = fieldPasses()
const passMaker = <K extends PassOwner>(type: K): KindMaker<FieldOwners[K]> => ({
  kindOf: () => type,
  make: () => PASSES[type](),
  release() {},
})

/** Each type's maker of its kinds: a material's and a light's by their `kind`, a mesh's by its
 *  primitive, a pass's its class. */
const MAKERS: { readonly [K in FieldOwner]: KindMaker<FieldOwners[K]> } = {
  Material: {
    kindOf: (made) => made.kind,
    make: (kind) => new Material(kind),
    release: (made) => made.dispose(),
  },
  Light: {
    kindOf: (made) => made.kind,
    make: (kind) => new Light(kind),
    release: (made) => [made.target, made].forEach((node) => node.destroy()),
  },
  Mesh: {
    kindOf: (made) => made.primitive,
    make: (kind) => new Mesh(undefined, undefined, kind as Primitive),
    release(made) {
      made.destroy()
      made.geometry.dispose()
      ;(made.material as Material).dispose()
    },
  },
  Bloom: passMaker('Bloom'),
  DepthOfField: passMaker('DepthOfField'),
  MotionBlur: passMaker('MotionBlur'),
  Outline: passMaker('Outline'),
}

/** Each type's defaults, by kind: every field as a fresh object of the kind holds it. */
const HELD = new Map<FieldOwner, Map<string, Readonly<Record<string, unknown>>>>()

/** `value` as every ask shares it: a list or a set of switches frozen. */
const frozen = (value: unknown) =>
  typeof value === 'object' && value !== null ? Object.freeze(value) : value

/** A fresh `type` of kind `kind`, as its maker makes it of no option — Unreal's class default
 *  object, a material starting from its kind's values (`materialKinds.ts`, the one table of them)
 *  —, and what gives it back: what `defaultOf` reads, and the LLM kit's table of defaults too
 *  (`scripts/build/shared-rules/objectMakers.ts`). */
export function classDefault(type: FieldOwner, kind: string) {
  const maker = MAKERS[type] as KindMaker<object>
  const object = maker.make(kind)
  return { object, release: () => maker.release(object) }
}

/** Every field of a fresh `type` of kind `kind`, as `get` reads it, each frozen. */
function freshDefaults(type: FieldOwner, kind: string) {
  const fresh = classDefault(type, kind)
  const values: Record<string, unknown> = {}
  for (const field of Object.keys(FIELD_KINDS[type]))
    values[field] = frozen(readField(fresh.object, type, field))
  fresh.release()
  return values
}

/** The default of `type`'s field `name` for the kind of `object`, as `get` reads it — shared and
 *  frozen —, refused by name where `type` takes none of it; a material instance's its parent's
 *  value, read at the call. */
export function defaultOf(object: object, type: FieldOwner, name: unknown): unknown {
  kindOf(type, name)
  const parent = (object as Partial<MaterialInstance>).isMaterialInstance
    ? (object as MaterialInstance).parent
    : undefined
  if (parent) return readField(parent, type, name)
  const kind = (MAKERS[type] as KindMaker<object>).kindOf(object)
  let kinds = HELD.get(type)
  if (!kinds) HELD.set(type, (kinds = new Map()))
  let values = kinds.get(kind)
  if (!values) kinds.set(kind, (values = freshDefaults(type, kind)))
  return values[name as string]
}
