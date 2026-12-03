/**
 * The types of an object's fields by name (`Fields.set`: `byName.set(material, 'roughness', 0.4)`): read off the
 * table printed from the declarations (`fieldTables.ts`), which the one check of a value reads
 * (`fieldCheck.ts`), whether a maker is given it or it is written by name.
 */
import type { ColorInput } from '../math/color.ts'
import type { Light } from '../light/light.ts'
import type { Material } from '../material/material.ts'
import type { Mesh } from '../object/mesh.ts'
import type { Bloom } from '../effect/bloom.ts'
import type { DepthOfField } from '../effect/depthOfField.ts'
import type { MotionBlur } from '../effect/motionBlur.ts'
import type { Outline } from '../effect/outline.ts'
import type { EffectPass } from '../effect/chain.ts'
import type { FIELD_KINDS, UNSET_FIELDS } from './fieldTables.ts'

type Kinds = typeof FIELD_KINDS
/** A type whose fields are taken by name, as the printed table names it (`FIELD_KINDS`):
 *  `'Material'`, `'Light'`, `'Mesh'`, and each effect pass's, `'Bloom'`, `'DepthOfField'`,
 *  `'MotionBlur'`, `'Outline'`. */
export type FieldOwner = keyof Kinds
/** The object each type's fields are taken on, one for each type the table names — a mesh of any
 *  material —, a type it misses failing to compile: what the classes a write by name tells its
 *  target by are held to (`FIELD_OWNER_CLASSES`). */
export type FieldOwners = {
  Material: Material
  Light: Light
  Mesh: Mesh<object>
  Bloom: Bloom
  DepthOfField: DepthOfField
  MotionBlur: MotionBlur
  Outline: Outline
}
/** A type whose fields are an effect pass's. */
export type PassOwner = {
  [K in FieldOwner]: FieldOwners[K] extends EffectPass ? K : never
}[FieldOwner]
/** An object whose fields are taken by name: a material, a light, a mesh or an effect pass — one
 *  `world.effects.passes` gives, whose class is read at run time. */
export type FieldTarget = FieldOwners[FieldOwner] | EffectPass
/** The type `T` is, one of the table's. */
type OwnerOf<T> = { [K in FieldOwner]: T extends FieldOwners[K] ? K : never }[FieldOwner]
/** The type whose fields `T` takes by name, as its table names it; any pass's where `T` is an
 *  effect pass of no class known, its names then a pass's of any kind, read at run time. */
export type FieldOwnerOf<T extends FieldTarget> = T extends unknown
  ? [OwnerOf<T>] extends [never]
    ? PassOwner
    : OwnerOf<T>
  : never
/** A field of `T` taken by name; one of any of them where `T` is several. */
export type FieldName<T extends FieldOwner> = T extends FieldOwner ? keyof Kinds[T] & string : never
/** What a field of kind `K` holds, as `get` gives it: a colour its linear `[r, g, b]`, a set of
 *  switches each of its names true or false, a word or the object of a brand the word, a value or a
 *  switch the value. */
type Held<K> = K extends { readonly switchOr: infer V }
  ? Held<V>
  : K extends 'color'
    ? [number, number, number]
    : K extends 'boolean'
      ? boolean
      : K extends 'number'
        ? number
        : K extends readonly (infer C)[]
          ? C
          : K extends { readonly numbers: number }
            ? readonly number[]
            : K extends { readonly switches: readonly (infer S extends string)[] }
              ? { readonly [name in S]: boolean }
              : string
/** `null` where field `N` of `T` may be unset. */
type Unset<T extends FieldOwner, N> = N extends (typeof UNSET_FIELDS)[T][number] ? null : never
/** What field `N` of `T` holds (`null` where it is unset); any field's where the name is read at run
 *  time, or is none of `T`'s, one of several. */
export type FieldValue<T extends FieldOwner, N extends string> = T extends FieldOwner
  ? N extends keyof Kinds[T] & string
    ? Held<Kinds[T][N]> | Unset<T, N>
    : boolean | number | string | readonly number[] | Readonly<Record<string, boolean>> | null
  : never
/** What a field of kind `K` takes beside what it holds: the object of its brand (a light profile
 *  read, for a light's `iesProfile`), the switch its rule reads beside its value. */
type Beside<K> = K extends { readonly brand: infer B extends string }
  ? { readonly [b in B]: true }
  : K extends { readonly switchOr: unknown }
    ? boolean
    : never
/** What field `N` of `T` takes: a colour any `ColorInput`, `null` unsetting a field that may be
 *  unset, the object a word names (`Named`); a value read at run time, checked there, where the
 *  name is, or is none of `T`'s, one of several. */
export type FieldInput<T extends FieldOwner, N extends string> = T extends FieldOwner
  ? N extends keyof Kinds[T] & string
    ? | (Kinds[T][N] extends 'color' ? ColorInput : Held<Kinds[T][N]>)
      | Unset<T, N>
      | Beside<Kinds[T][N]>
    : unknown
  : never
