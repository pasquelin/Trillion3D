/**
 * AN OBJECT'S FIELDS BY NAME, checked and written (`Fields.set` and `Fields.get` of a material, a
 * light, a mesh or an effect pass), as Unreal's Details panel writes a property by its name: the
 * table read from the declarations (`FIELD_KINDS`) says which names a type takes and the kind of
 * each — the fields the LLM kit publishes (`OBJECT_DEFAULTS_SCHEMA.fields`) —, a rule
 * (`FIELD_RANGES`) a number's bounds, a list's numbers' or a colour's channels'; a set of switches
 * is checked as its member checks it (`isSwitchSet`); a value none of its field's is refused,
 * naming the field, before anything is written. A colour is read once into one held aside, its
 * channels held to its rule, then given to its member as it came; a list is copied in, the
 * caller's array never the object's. The fields family's alone (`fieldsCode.ts`), which `fields()`
 * loads once.
 */
import { isRecord, isSwitchSet, refusal } from '../../contracts/nameMatch.ts'
import { settingFits, settingTakes, type SettingRule } from '../../contracts/settingRules.ts'
import { Color, type ColorInput } from '../math/color.ts'
import { FIELD_RANGES, mergedRules } from './fieldRanges.ts'
import { FIELD_KINDS, UNSET_FIELDS } from './fieldTables.ts'
import type { FieldOwner } from './fieldTypes.ts'

/** A field's kind in the table: a colour, a switch, a number, a word, the names it takes, a list
 *  of so many numbers, or a set of switches. */
type Kind =
  | 'color'
  | 'boolean'
  | 'number'
  | 'string'
  | readonly string[]
  | { readonly numbers: number }
  | { readonly switches: readonly string[] }

/** Each type's rules by field, the first of its tables that holds a field giving its rule. */
const RULES = Object.fromEntries(
  Object.entries(FIELD_RANGES).map(([type, tables]) => [type, mergedRules(tables)]),
) as Record<FieldOwner, Readonly<Record<string, SettingRule>>>

/** The colour a write by name names, read into one held aside, and its three linear channels: what
 *  a field's rule is held to. */
const colour = new Color()
const channels = [0, 0, 0]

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

/** Whether `channel` is one a colour holds: a finite number of at least 0. */
const isChannel = (channel: number) => Number.isFinite(channel) && channel >= 0

/** Whether `value` is a colour an object holds — one `Color.set` reads, each linear channel a
 *  finite number of at least 0 —, read into `colour` and `channels`. */
function isColour(value: unknown) {
  const type = typeof value
  if (value === null || (type !== 'number' && type !== 'string' && type !== 'object')) return false
  try {
    colour.set(value as ColorInput)
  } catch {
    return false
  }
  channels[0] = colour.r
  channels[1] = colour.g
  channels[2] = colour.b
  return isChannel(colour.r) && isChannel(colour.g) && isChannel(colour.b)
}

/** Whether `value` is one a field of kind `kind` takes: a set of switches as its member checks it
 *  (`isSwitchSet`, an object's `lightingChannels`). */
function fits(kind: Kind, value: unknown) {
  if (kind === 'color') return isColour(value)
  if (typeof kind === 'string')
    return typeof value === kind && (kind !== 'number' || Number.isFinite(value))
  if ('numbers' in kind)
    return Array.isArray(value) && value.length === kind.numbers && value.every(Number.isFinite)
  if ('switches' in kind) return isSwitchSet(kind.switches, value)
  return kind.includes(value as string)
}

/** What `kind` takes, in words. */
const takes = (kind: Kind) =>
  kind === 'color'
    ? 'a colour: 0xRRGGBB, a CSS colour or linear [r, g, b] of at least 0'
    : typeof kind === 'string'
      ? `a${kind === 'number' ? ' finite' : ''} ${kind}`
      : 'numbers' in kind
        ? `${kind.numbers} finite numbers`
        : 'switches' in kind
          ? `{ ${kind.switches.join(', ')} }, each true or false`
          : `one of ${kind.map((name) => `'${name}'`).join(', ')}`

/** `type` as a refusal names it: `material`, `depthOfField`. */
const nameOf = (type: FieldOwner) => type[0]!.toLowerCase() + type.slice(1)

/** `value` as a refusal shows it: an object as JSON writes it, where it can — not a cycle —, a
 *  list (a typed one too) its numbers. */
function shown(value: unknown) {
  try {
    return isRecord(value) && !ArrayBuffer.isView(value) ? JSON.stringify(value) : String(value)
  } catch {
    return String(value)
  }
}

/** Refuses a value of `type`'s field `field`, `words` saying why. */
const refuse = (type: FieldOwner, field: string, words: string): never =>
  refusal(`${nameOf(type)}.${field}`)(words)

/** The kind of `type`'s field `name`, refused by name where `type` takes none of it. */
function kindOf(type: FieldOwner, name: unknown): Kind {
  const kinds: Readonly<Record<string, Kind>> = FIELD_KINDS[type]
  if (typeof name !== 'string' || !Object.hasOwn(kinds, name))
    refuseName(name, Object.keys(kinds), nameOf(type))
  return kinds[name as string]!
}

/** `value` as `type`'s field `field` of kind `kind` is written with — `undefined` for `null`, which
 *  unsets it; a colour's channels read into `channels`; a list a copy —, refused with a `TypeError`
 *  naming the field and what it takes. */
function valueOf(type: FieldOwner, field: string, kind: Kind, value: unknown): unknown {
  if (value === null || value === undefined) {
    if (!(UNSET_FIELDS[type] as readonly string[]).includes(field))
      refuse(type, field, 'is never unset: write a value')
    return undefined
  }
  if (!fits(kind, value)) refuse(type, field, `must be ${takes(kind)}, got ${shown(value)}`)
  const rule = RULES[type][field]
  const ruled = kind === 'color' ? channels : value
  if (rule && !settingFits(rule, ruled))
    refuse(
      type,
      field,
      `must be ${kind === 'color' ? 'a colour whose linear channels are ' : ''}${settingTakes(rule)}, got ${String(value)}`,
    )
  return Array.isArray(value) && kind !== 'color' ? value.slice() : value
}

/** Writes `type`'s field `name` of `owner` by its name, through the write a page's code makes: the
 *  value given to the member as it came — a colour too, which a material's member holds where it is
 *  a `Color` and sets the one it holds from otherwise, an instance refusing it as it refuses the
 *  typed write —, but a colour held where its member has no setter (a light's) set in place, as a
 *  page's code sets it; `null` unsets; nothing written when refused. */
export function writeField(owner: object, type: FieldOwner, name: unknown, value: unknown) {
  const kind = kindOf(type, name)
  const field = name as string
  const written = valueOf(type, field, kind, value)
  const fields = owner as Record<string, unknown>
  const held =
    kind === 'color' && type !== 'Material' && written !== undefined ? fields[field] : undefined
  if (held instanceof Color) held.set(written as ColorInput)
  else fields[field] = written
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
