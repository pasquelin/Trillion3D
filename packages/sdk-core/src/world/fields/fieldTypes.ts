/**
 * The types of an object's fields by name (`Fields.set`: `byName.set(material, 'roughness', 0.4)`): read off the
 * table printed from the declarations (`fieldTables.ts`) as types alone, so the core holds no byte
 * of it — the fields family fetches the table with its code (`fieldsCode.ts`).
 */
import type { ColorInput } from '../math/color.ts'
import type { Light } from '../light/light.ts'
import type { Material } from '../material/material.ts'
import type { Mesh } from '../object/mesh.ts'
import type { FIELD_KINDS, UNSET_FIELDS } from './fieldTables.ts'

type Kinds = typeof FIELD_KINDS
/** A type whose fields are taken by name: `'Material'`, `'Light'`, `'Mesh'`. */
export type FieldOwner = keyof Kinds
/** An object whose fields are taken by name: a material, a light or a mesh. */
export type FieldTarget = Material | Light | Mesh<object>
/** The type whose fields `T` takes by name, as its table names it. */
export type FieldOwnerOf<T extends FieldTarget> = T extends Material
  ? 'Material'
  : T extends Light
    ? 'Light'
    : 'Mesh'
/** A field of `T` taken by name; one of any of them where `T` is several. */
export type FieldName<T extends FieldOwner> = T extends FieldOwner ? keyof Kinds[T] & string : never
/** What a field of kind `K` holds, as `get` gives it: a colour its linear `[r, g, b]`. */
type Held<K> = K extends 'color'
  ? [number, number, number]
  : K extends 'boolean'
    ? boolean
    : K extends 'number'
      ? number
      : K extends readonly (infer C)[]
        ? C
        : K extends { readonly numbers: number }
          ? readonly number[]
          : string
/** `null` where field `N` of `T` may be unset. */
type Unset<T extends FieldOwner, N> = N extends (typeof UNSET_FIELDS)[T][number] ? null : never
/** What field `N` of `T` holds (`null` where it is unset); any field's where the name is read at run
 *  time, or is none of `T`'s, one of several. */
export type FieldValue<T extends FieldOwner, N extends string> = T extends FieldOwner
  ? N extends keyof Kinds[T] & string
    ? Held<Kinds[T][N]> | Unset<T, N>
    : boolean | number | string | readonly number[] | null
  : never
/** What field `N` of `T` takes: a colour any `ColorInput`, `null` unsetting a field that may be
 *  unset; a value read at run time, checked there, where the name is, or is none of `T`'s, one of
 *  several. */
export type FieldInput<T extends FieldOwner, N extends string> = T extends FieldOwner
  ? N extends keyof Kinds[T] & string
    ? (Kinds[T][N] extends 'color' ? ColorInput : Held<Kinds[T][N]>) | Unset<T, N>
    : unknown
  : never
