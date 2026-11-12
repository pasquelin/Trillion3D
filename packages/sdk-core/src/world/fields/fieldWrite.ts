/**
 * AN OBJECT'S FIELDS BY NAME, checked and written (`Fields.set` and `Fields.get` of a material, a
 * light, a mesh or an effect pass), as Unreal's Details panel writes a property by its name: the
 * table read from the declarations (`FIELD_KINDS`) says which names a type takes — the fields the
 * LLM kit publishes (`OBJECT_DEFAULTS_SCHEMA.fields`) —, a name it misses refused by name, and a
 * value is written through the field's own accessor, which checks it as each maker checks it
 * (`fieldCheck.ts`): one check a write, naming the field, before anything is written. A colour is
 * given to its member as it came; a list is copied in, the caller's array never the object's. The
 * fields family's alone (`fieldsCode.ts`), which `fields()` loads once.
 */
import { refusal } from '../../contracts/nameMatch.ts'
import { Color } from '../math/color.ts'
import { checkedColour, checkValue, nameOf, type Kind } from './fieldCheck.ts'
import { FIELD_KINDS } from './fieldTables.ts'
import type { FieldOwner } from './fieldTypes.ts'

/** A `TypeError` naming `what`, the `noun` and `name` asked, which is none of `names`, and the
 *  names it holds: what a name a table misses is refused with. */
export const refuseName = (
  name: unknown,
  names: readonly string[],
  what: string,
  noun = 'field',
): never => refusal(what)(`no ${noun} ${String(name)}: one of ${names.join(', ')}`)

/** `name` where it is one of `names`; else refused naming it (`refuseName`). */
export function knownName<K extends string>(
  name: unknown,
  names: readonly K[],
  what: string,
  noun?: string,
): K {
  if (typeof name !== 'string' || !(names as readonly string[]).includes(name))
    refuseName(name, names, what, noun)
  return name as K
}

/** The kind of `type`'s field `name`, refused by name where `type` takes none of it. */
export function kindOf(type: FieldOwner, name: unknown): Kind {
  const kinds: Readonly<Record<string, Kind>> = FIELD_KINDS[type]
  if (typeof name !== 'string' || !Object.hasOwn(kinds, name))
    refuseName(name, Object.keys(kinds), nameOf(type))
  return kinds[name as string]!
}

/** Writes `type`'s field `name` of `owner` by its name, through the write a page's code makes, which
 *  checks it (`defineChecked`, a material's own write) and holds a list as a copy (`checkValue`):
 *  the value given to the member as it came — a colour too, which a material's member holds where
 *  it is a `Color` and sets the one it holds from otherwise, an instance refusing it as it refuses
 *  the typed write —; but a colour held where its member has no setter (a light's `color`), checked
 *  here and set in place from the colour the check read, as a page's code sets it; `null` unsets;
 *  nothing written when refused. */
export function writeField(owner: object, type: FieldOwner, name: unknown, value: unknown) {
  const kind = kindOf(type, name)
  const field = name as string
  const fields = owner as Record<string, unknown>
  const held = kind === 'color' && type !== 'Material' ? fields[field] : undefined
  if (held instanceof Color) {
    checkValue(type, field, kind, value)
    held.copy(checkedColour)
  } else fields[field] = value
}

/** `type`'s field `name` of `owner` by its name: a colour its linear `[r, g, b]`, a list or a set
 *  of switches a copy, unset `null`. */
export function readField(owner: object, type: FieldOwner, name: unknown): unknown {
  const kind = kindOf(type, name)
  const value = (owner as Record<string, unknown>)[name as string]
  if (value instanceof Color) return value.toArray()
  if (Array.isArray(value)) return value.slice()
  return typeof kind === 'object' && 'switches' in kind ? { ...(value as object) } : (value ?? null)
}
