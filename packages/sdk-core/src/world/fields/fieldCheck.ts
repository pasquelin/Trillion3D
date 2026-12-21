/**
 * A FIELD'S VALUE CHECKED, the one check of a write by name (`Fields.set`), of a typed write
 * (`light.intensity = 2`, `mesh.visible = false`, `material.roughness = 0.4`, `bloom.intensity = 1`:
 * each accessor made checked, `defineChecked`, `nodeChecker`) and of
 * the options a maker is given (`light.spot({ ... })`, `material.meshStandard({ ... })`,
 * `effect.bloom({ ... })`: `checkOptions`): the table read from the declarations (`FIELD_KINDS`)
 * says the kind of each field, a rule (`FIELD_RANGES`) a number's bounds, a list's numbers' or a
 * colour's channels'; a set of switches is checked as its member checks it (`isSwitchSet`); a value
 * none of its field's is refused with a `TypeError` naming the field and what it takes, before
 * anything is written or made; a number out of its bounds is refused, never clamped. A colour is read once, into one held aside
 * (`checkedColour`). In the CDN core, beside the makers that read it; the names a write by name
 * refuses and its writes are the fields family's (`fieldWrite.ts`).
 */
import { isRecord, isSwitchSet, refusal } from '../../contracts/nameMatch.ts'
import { isFiniteTuple } from '../../../../math/src/scalar/allFinite.ts'
import { currentKeys } from '../../contracts/renamedNames.ts'
import {
  resolveSetting,
  settingFits,
  settingTakes,
  type SettingRule,
} from '../../contracts/settingRules.ts'
import { Color, type ColorInput } from '../math/color.ts'
import { FIELD_RANGES, mergedRules } from './fieldRanges.ts'
import { FIELD_KINDS, UNSET_FIELDS } from './fieldTables.ts'
import type { FieldOwner } from './fieldTypes.ts'

/** A field's kind in the table: a colour, a switch, a number, a word, the names it takes, a list
 *  of so many numbers, a set of switches, a word or the object of a brand its member takes too (a
 *  light profile read, `isLightProfile`), or a value of a kind or a switch its rule reads (`true`
 *  its default, `false` none: a shadow distance). */
export type Kind =
  | 'color'
  | 'boolean'
  | 'number'
  | 'string'
  | readonly string[]
  | { readonly numbers: number }
  | { readonly switches: readonly string[] }
  | { readonly brand: string }
  | { readonly switchOr: 'number' | readonly string[] }

/** Each type's rules by field, the first of its tables that holds a field giving its rule: a
 *  type's merged at its first check, never by a page that checks none of its fields. */
const rules: Partial<Record<FieldOwner, Readonly<Record<string, SettingRule>>>> = {}
const rulesOf = (type: FieldOwner) => (rules[type] ??= mergedRules(FIELD_RANGES[type]))

/** The colour the last check of a colour read (`checkValue`): a writer that checked one copies it
 *  from here at once, never reading the value again. */
export const checkedColour: Readonly<Color> = new Color()
/** `checkedColour`, written by the check alone, and its three linear channels: what a field's rule
 *  is held to. */
const colour = checkedColour as Color
const channels = [0, 0, 0]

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
 *  (`isSwitchSet`, an object's `lightGroups`). */
function fits(kind: Kind, value: unknown): boolean {
  if (kind === 'color') return isColour(value)
  if (typeof kind === 'string')
    return typeof value === kind && (kind !== 'number' || Number.isFinite(value))
  if ('numbers' in kind) return isFiniteTuple(value, kind.numbers)
  if ('switches' in kind) return isSwitchSet(kind.switches, value)
  if ('brand' in kind)
    return typeof value === 'string' || (isRecord(value) && value[kind.brand] === true)
  if ('switchOr' in kind) return typeof value === 'boolean' || fits(kind.switchOr, value)
  return kind.includes(value as string)
}

/** What `kind` takes, in words. */
function takes(kind: Kind): string {
  if (kind === 'color') return 'a colour: 0xRRGGBB, a CSS colour or linear [r, g, b] of at least 0'
  if (typeof kind === 'string') return `a${kind === 'number' ? ' finite' : ''} ${kind}`
  if ('numbers' in kind) return `${kind.numbers} finite numbers`
  if ('switches' in kind) return `{ ${kind.switches.join(', ')} }, each true or false`
  if ('brand' in kind) return `a string, or the object its ${kind.brand} tells`
  if ('switchOr' in kind) return `${takes(kind.switchOr)}, true or false`
  return `one of ${kind.map((name) => `'${name}'`).join(', ')}`
}

/** `type` as a refusal names it: `material`, `depthOfField`. */
export const nameOf = (type: FieldOwner) => type[0]!.toLowerCase() + type.slice(1)

/** `value` as a refusal shows it: an object as JSON writes it, where it can — not a cycle —, a
 *  list (a typed one too) its numbers. */
function shown(value: unknown) {
  try {
    return isRecord(value) && !ArrayBuffer.isView(value) ? JSON.stringify(value) : String(value)
  } catch {
    return String(value)
  }
}

/** Refuses a value of `type`'s field `field`, `words` saying why, the owner `named` so — its type's
 *  name unless said (`object`, a node neither a light nor a mesh). */
export const refuse = (
  type: FieldOwner,
  field: string,
  words: string,
  named = nameOf(type),
): never => refusal(`${named}.${field}`)(words)

/** `value` as `type`'s field `field` of kind `kind` is written with, the value its member holds —
 *  `undefined` for `null`, which unsets it; a switch its rule reads beside its values (`switchOr`)
 *  as that rule reads it (`true` its default, `false` none); a list a copy, the caller's never the
 *  object's; a colour read into `checkedColour`, given as it came; anything else as it came —,
 *  refused with a `TypeError` naming the field and what it takes. Allocates nothing but a list's
 *  copy and its refusal. */
export function checkValue(
  type: FieldOwner,
  field: string,
  kind: Kind,
  value: unknown,
  named?: string,
): unknown {
  // A switch written a switch, whatever its rule takes (a flag's): most writes of a node, at once.
  if (kind === 'boolean' && typeof value === 'boolean') return value
  if (value === null || value === undefined) {
    if (!(UNSET_FIELDS[type] as readonly string[]).includes(field))
      refuse(type, field, 'is never unset: write a value', named)
    return undefined
  }
  const rule = rulesOf(type)[field]
  // A word a number's rule names (a load priority's `critical`): held as its number.
  if (typeof value === 'string' && rule?.kind === 'int' && rule.words) {
    if (!Object.hasOwn(rule.words, value))
      refuse(type, field, `must be ${settingTakes(rule)}, got ${value}`, named)
    return rule.words[value]
  }
  if (!fits(kind, value)) refuse(type, field, `must be ${takes(kind)}, got ${shown(value)}`, named)
  // The object of a brand its member takes beside its word, as it came; the word held to its rule.
  if (typeof kind === 'object' && 'brand' in kind && typeof value !== 'string') return value
  if (typeof kind === 'object' && 'switchOr' in kind && typeof value === 'boolean')
    return resolveSetting(rule!, value as never)
  if (rule) checkRule(type, field, kind, value, rule, named)
  return Array.isArray(value) && kind !== 'color' ? value.slice() : value
}

/** Refuses `value` of `type`'s field `field` where `rule` does not take it (`settingFits`): a colour
 *  by its linear channels, read into `channels` (`fits`). */
function checkRule(
  type: FieldOwner,
  field: string,
  kind: Kind,
  value: unknown,
  rule: SettingRule,
  named: string | undefined,
) {
  const colour = kind === 'color'
  if (!settingFits(rule, colour ? channels : value))
    refuse(
      type,
      field,
      `must be ${colour ? 'a colour whose linear channels are ' : ''}${settingTakes(rule)}, got ${String(value)}`,
      named,
    )
}

/** The kind of `type`'s field `name`, none where `type` takes no field of that name. */
export const fieldKind = (type: FieldOwner, name: string): Kind | undefined =>
  Object.hasOwn(FIELD_KINDS[type], name)
    ? (FIELD_KINDS[type] as Readonly<Record<string, Kind>>)[name]
    : undefined

/**
 * `options`, given to a maker of a `type`, as the maker reads them: refused at the first that a
 * write by name of the same field refuses, with its very error (`checkValue`), what the maker checks
 * before it makes anything, so a value `Fields.set` refuses is never made silently; an option of
 * none — `undefined`, or `null`, as every option of the engine reads it (`resolveSetting`) — left
 * out, at its default for the kind made (`Fields.defaultOf`); each value as the check gives it, the
 * value its member holds (a switch beside a shadow distance read as its metres, a list a copy):
 * `options` themselves where they hold no `null` and nothing the check gives back changed, else a
 * copy. One that names no field of `type` — a light's `position`, a
 * material's map, a bloom's `levels` — is the maker's own to read. One named as it was before it
 * was renamed — a saved scene's, a page's — is read under its new name (`currentKeys`).
 */
export function checkOptions<T extends object>(type: FieldOwner, options: T): T {
  const named = currentKeys(options) as Readonly<Record<string, unknown>>
  let kept = named as Record<string, unknown>
  for (const field in named) {
    const value = named[field]
    const kind = fieldKind(type, field)
    if (value === null) {
      if (kept === named) kept = { ...named }
      delete kept[field]
    } else if (kind !== undefined && value !== undefined) {
      const held = checkValue(type, field, kind, value)
      if (held === value) continue
      if (kept === named) kept = { ...named }
      kept[field] = held
    }
  }
  return kept as T
}

/** The check of `type`'s field `field`, its kind read once: what its accessor gives the value it
 *  is written, checked as `Fields.set` checks it (`checkValue`) — `undefined` for `null` —, the owner
 *  `named` so in a refusal where said; the value as it came where `type` takes no field of that
 *  name. */
export function checkerOf(
  type: FieldOwner,
  field: string,
  named?: string,
): (value: unknown) => unknown {
  const kind = fieldKind(type, field)
  return kind === undefined
    ? (value) => value
    : (value) => checkValue(type, field, kind, value, named)
}

/** The type the fields of `node` are taken by name as: a light's or a mesh's; none for any other
 *  node — a group, a camera —, whose fields, a node's, are checked as a mesh's (`nodeChecker`). */
export const nodeType = (node: object): 'Light' | 'Mesh' | undefined =>
  (node as { isLight?: boolean }).isLight
    ? 'Light'
    : (node as { isMesh?: boolean }).isMesh
      ? 'Mesh'
      : undefined

/** The check of a node's field `field` (`Object3D.visible`), each kind read once: what its accessor
 *  gives the value it is written, checked as a write by name of a light or a mesh checks it
 *  (`checkerOf`) — any other node's, a group's, a camera's, as a mesh's, the field a node's, named
 *  `object.visible` —: the engine refuses one way whatever the node. */
export function nodeChecker(field: string): (node: object, value: unknown) => unknown {
  const light = checkerOf('Light', field),
    mesh = checkerOf('Mesh', field),
    other = checkerOf('Mesh', field, 'object')
  return (node, value) => {
    const type = nodeType(node)
    return type === 'Light' ? light(value) : type === 'Mesh' ? mesh(value) : other(value)
  }
}

/** The check of a node's switch `field` (`Object3D.castShadow`): a switch written a switch at once,
 *  whatever the node — the switch every node's kind holds —, any other value as `nodeChecker`
 *  checks it. */
export function switchChecker(field: string): (node: object, value: unknown) => unknown {
  const check = nodeChecker(field)
  return (node, value) => (typeof value === 'boolean' ? value : check(node, value))
}

/** The type `owner`'s fields are taken by name as: a material's, a light's, a mesh's or an effect
 *  pass's (its `fieldType`); none for any other object. */
const ownerType = (owner: object): FieldOwner | undefined =>
  (owner as { isMaterial?: boolean }).isMaterial
    ? 'Material'
    : (nodeType(owner) ??
      ((owner as { isObject3D?: boolean }).isObject3D
        ? 'Mesh'
        : (owner as { fieldType?: FieldOwner }).fieldType))

/**
 * Checks each key of an animation of `owner`'s field `field` — every `stride`-th of `values` from
 * `at` — as a write of the field checks it, with its very error, once, when the animation is bound:
 * what lets each of its frames write the field's store unchecked (`storeOf`). A field no write by name takes is
 * the animation's own to read.
 */
export function checkKeys(
  owner: object,
  field: string,
  values: ArrayLike<unknown>,
  at = 0,
  stride = 1,
) {
  const type = ownerType(owner)
  const kind = type === undefined ? undefined : fieldKind(type, field)
  // A node neither a light nor a mesh is checked as a mesh, named as any node.
  const named = type === 'Mesh' && nodeType(owner) === undefined ? 'object' : undefined
  if (kind !== undefined)
    for (let key = at; key < values.length; key += stride)
      checkValue(type!, field, kind, values[key], named)
}

/** The key of a prototype's unchecked stores, by field (`defineStore`). */
const STORES: unique symbol = Symbol('stores')

/** The key under which a store names the field it writes its value into and does nothing more
 *  (`defineBacked`). */
const BACKING: unique symbol = Symbol('backing')

/** A field's unchecked store: what its checked accessor writes once the value is checked. The
 *  engine's own write past the check — a copy's of a value checked when it was written, an
 *  animation's whose keys were checked when it was bound. One that only writes the field behind the accessor names it
 *  (`backingOf`). */
export type Store = ((this: unknown, value: never) => void) & { readonly [BACKING]?: string }

/** An owner whose prototypes hold stores. */
type Stored = { [STORES]?: Record<string, Store> }

/** `proto`'s own stores, made on first use over those it inherits. */
function storesOf(proto: object): Record<string, Store> {
  const owner = proto as Stored
  if (!Object.hasOwn(proto, STORES))
    Object.defineProperty(proto, STORES, { value: Object.create(owner[STORES] ?? null) as object })
  return owner[STORES]!
}

/** Holds `set` as `proto`'s unchecked store of its field `field` (`storeOf`). */
export function defineStore<T>(proto: object, field: string, set: (this: T, value: never) => void) {
  storesOf(proto)[field] = set as Store
}

/** Holds `proto`'s field `field`, an accessor of `proto`, in each owner's field `backing`: its
 *  unchecked store writes the value there and does nothing more, and names it (`backingOf`). */
export function defineBacked(proto: object, field: string, backing: string) {
  const store = function (this: Record<string, unknown>, value: never) {
    this[backing] = value
  }
  defineStore(proto, field, Object.assign(store, { [BACKING]: backing }))
}

/** The field `store` writes its value into and does nothing more (`defineBacked`), none where it
 *  does more or there is none: what an animation's frame writes a number into straight, where a
 *  number handed to a call V8 did not inline is boxed (`handOver.ts`). */
export const backingOf = (store: Store | undefined): string | undefined => store?.[BACKING]

/** `owner`'s unchecked store of `field`, none where its class holds none (a plain value, an
 *  object's own field): what a copy and a bound animation write, called with `owner`. */
export const storeOf = (owner: object, field: string): Store | undefined =>
  (owner as Stored)[STORES]?.[field]

/**
 * Defines `type`'s field `field` on `proto` as an accessor whose every write is checked first, as a
 * write by name checks it (`checkerOf`, its kind read once), with its very error, nothing written
 * when refused: `set` is given what the check gives (`undefined` for `null`), and held as the
 * field's unchecked store (`defineStore`). The one metadata every write of a page reads: the
 * accessor is made checked, never wrapped after the fact; a field `type` takes no write by name of
 * is defined plain.
 */
export function defineChecked<T>(
  proto: object,
  type: FieldOwner,
  field: string,
  get: (this: T) => unknown,
  set: (this: T, value: never) => void,
) {
  const kind = fieldKind(type, field)
  defineStore(proto, field, set)
  Object.defineProperty(proto, field, {
    get,
    set:
      kind === undefined
        ? set
        : function (this: T, value: unknown) {
            set.call(this, checkValue(type, field, kind, value) as never)
          },
  })
}
