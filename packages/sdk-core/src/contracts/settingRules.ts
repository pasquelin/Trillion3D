import { refusal } from './nameMatch.ts'
import { isFiniteNumber } from '../../../math/src/scalar/reals.ts'
import { sameValues } from '../../../math/src/matrix/matrixElements.ts'
import { LOAD_PRIORITY, LOAD_PRIORITY_RANGE, LOAD_PRIORITY_TAKES } from './loadPriority.ts'

/**
 * The one typing and the one reading of the engine's run-time settings a family declares by rule:
 * the geometry streaming (`./streamingOptions.ts`), the cluster raster (`./rasterOptions.ts`), the
 * partition's streaming and the HLOD warm-up (`./worldStreamingOptions.ts`), the cut
 * (`./cutOptions.ts`), the animation (`./animationOptions.ts`), the material shading
 * (`./shadingOptions.ts`), the automatic and the local exposure (`./exposureOptions.ts`), the
 * temporal pass (`./temporalOptions.ts`). Each setting is a rule (`SettingRule`) — its kind, its
 * field, its default and, a number, its range, a choice, the names it takes —
 * built by `flagSetting`, `numberSetting`, `integerSetting`, `vectorSetting`, `colourSetting`,
 * `linearRgbSetting`, `positiveSetting`, `nonNegativeSetting`,
 * `countSetting` or `choiceSetting`, so its default's type is its value's: a switch a boolean, a
 * number a number, a choice one of its names. The compiler's mesh build (`./meshBuildAbi.ts`)
 * declares its settings the same way, its refusals naming what a rule takes (`settingFits`,
 * `settingTakes`). A family's rules by field (`rulesOf`) type every surface that holds its
 * settings: a host's options (`SettingOptions`), the values resolved (`SettingValues`), the
 * session's context, which extends those options. A setting is read (`readSetting`, or by a
 * runtime's context `contextReader`) and written (`writeSetting`) by its field through them, its
 * value's type following the field, whatever else the holder holds; a group of them all at once
 * (`resolveSettings`, `resolveSettingsInto`), two readings of them compared (`settingsDiffer`).
 * `resolveSetting` is the one reading of a value: one the rule takes as itself, `undefined` or
 * `null` its default, anything else refused with a `TypeError` naming the field and the values it
 * takes.
 *
 * RUN-TIME SETTINGS. The families this reads are the engine's own, read again at each frame,
 * or at each update of the streaming: no compiler job names them, so no manifest carries them and
 * no cache key holds them. Only the cut's view distance scale has quality levels
 * (`VIEW_DISTANCE_SCALE_LEVELS`): a quality preset writes none of the others (`../runtime/qualityLevels.ts`). Each
 * is a world option (`WorldOptions`), a session option (`MeasuredWorldOptions`), a render setting
 * of the view distance's group (`packages/sdk-browser/src/session/world/settings.ts`), and the LLM
 * schemas name it by its field and say what it means (`../llm/settingProperties.ts`). Each is read
 * by `resolveSetting` wherever it is taken — the world, a session at its opening, the session's
 * setter, the frame or the streaming's update. A few are project switches decided when the world
 * opens (`atOpen`, read by `readAtOpen`): no off-frame rebuild follows them, and a write of one after
 * the open is refused by name, its value left (`atOpenVerdict`).
 */

/** The range a number setting takes, both ends included. */
export type SettingRange = readonly [number, number]
/** One setting: its kind — the render settings' (`../runtime/renderSettings.ts`) —, its field, its
 *  default and, a number, its range; a choice, the names it takes. A number
 *  `above` its range's start excludes it, `excluding` takes one value out of its range (zero, where
 *  a quotient would divide by it), `distance` makes it a distance in metres that also takes `true`,
 *  its default, and `false`, none (0: `distanceSetting`), and `takes` says in words what it takes
 *  where the range does not. */
export type SettingRule =
  | {
      readonly kind: 'flag'
      readonly field: string
      readonly default: boolean
      /** The field of a switch (default on) that, written off, reads this one off whatever it is itself (`gatedFlagSetting`). */
      readonly gatedBy?: string
    }
  | {
      readonly kind: 'int' | 'float'
      readonly field: string
      readonly default: number
      readonly range: SettingRange
      readonly above?: true
      readonly excluding?: number
      readonly distance?: true
      readonly takes?: string
      /** The words it takes too, each naming a number of its range (`prioritySetting`): a word
       *  written is read as its number. */
      readonly words?: Readonly<Record<string, number>>
    }
  | {
      readonly kind: 'choice'
      readonly field: string
      readonly default: string
      readonly choices: readonly string[]
    }
  | {
      readonly kind: 'vector'
      readonly field: string
      readonly default: readonly number[]
      /** What its numbers are beyond a vector: `'color'`, a linear RGB colour a person picks, each
       *  channel a displayable 0 to 1 (`colourSetting`), what a form draws as a colour picker;
       *  `'linear-rgb'`, three linear per-channel quantities — coefficients, scales — each in
       *  `range`, never picked (`linearRgbSetting`); absent, plain numbers. */
      readonly format?: 'color' | 'linear-rgb'
      /** The range each of its numbers takes, both ends included; absent, any finite number. */
      readonly range?: SettingRange
    }
  | {
      readonly kind: 'text'
      readonly field: string
      readonly default: string
      /** Whether it refuses the empty string: a name that must name something. */
      readonly nonEmpty?: true
    }
/** Settings by a name: the one their reader gives them, or their field. */
export type SettingRules = Readonly<Record<string, SettingRule>>
/** The values of `T`'s settings, by the names `T` gives them, every one named. */
export type SettingValues<T extends SettingRules> = { -readonly [K in keyof T]: T[K]['default'] }
/** `T`'s rules by their field. */
export type RulesByField<T extends SettingRules> = {
  readonly [K in keyof T as T[K]['field']]: T[K]
}
/** What a LEVEL rule — a choice whose first name is `'off'` — takes besides its names: a switch, `true` its
 *  default level, `false` `'off'`; none for any other. */
type LevelSwitch<R> = R extends {
  readonly kind: 'choice'
  readonly choices: readonly ['off', ...string[]]
}
  ? boolean
  : never
/** What a DISTANCE rule (`distanceSetting`) takes besides its metres: a switch, `true` its default
 *  distance, `false` none, 0; none for any other. */
type DistanceSwitch<R> = R extends { readonly distance: true } ? boolean : never
/** What a rule that takes words besides its numbers (`words`, `prioritySetting`) takes: the words'
 *  names, each read as its number; none for any other. */
type RuleWord<R> = R extends { readonly words: infer W } ? Extract<keyof W, string> : never
/** The settings of the rules by field `R` as a host writes them: each its value, or nothing for its
 *  default. */
export type SettingOptions<R extends SettingRules> = {
  [F in keyof R]?:
    R[F]['default'] | LevelSwitch<R[F]> | DistanceSwitch<R[F]> | RuleWord<R[F]> | null
}
/** The settings of the rules `T` — by any names — as a host writes them, by their fields. */
type FieldOptions<T extends SettingRules> = {
  [K in keyof T as T[K]['field']]?:
    T[K]['default'] | LevelSwitch<T[K]> | DistanceSwitch<T[K]> | RuleWord<T[K]> | null
}

/** Any finite number. */
export const ANY_NUMBER: SettingRange = [-1.7976931348623157e308, 1.7976931348623157e308]
/** Any whole number a signed 32-bit word holds. */
/** The largest 32-bit signed whole number, a constant of its own: a bundle drops what reads only it. */
export const INT32_MAX = 2147483647
export const INT32_RANGE: SettingRange = [-2147483648, INT32_MAX]

/** The range of a finite number from `low` up. */
export const atLeast = (low: number): SettingRange => [low, ANY_NUMBER[1]]

/**
 * `rule`, its default held as the value it is given: written over a `null` once, the member holds
 * a value of any kind, a number as the one object it is. A member that only ever held numbers keeps
 * a copy of its own, which every read copies into a new number again — one a number setting at each
 * reading (`resolveSetting`), each frame. Every rule whose default is a number is made through it,
 * a copy of one too (`atOpen`, a rule spread with more members), whose members are made anew.
 */
const heldAsGiven = <R extends { readonly default: unknown }>(rule: R): R => {
  const written = rule as { default: unknown }
  const value = written.default
  written.default = null
  written.default = value
  return rule
}

/** A switch of field `field` and default `value`. */
export const flagSetting = <F extends string>(field: F, value: boolean) =>
  ({ kind: 'flag', field, default: value }) as const

/**
 * `rule` DECIDED WHEN THE WORLD OPENS: a project switch the session reads once, as it opens, its programs made with it, which no
 * off-frame rebuild follows. A write of it after the open — once a session read the settings; one still waiting before its read
 * (the scene, a hidden page, the device) opens with the write — is refused by name, said once, and the value stays as it was, so
 * that reading it back tells the truth (`atOpenVerdict`). With `part`, the words of what keeps the verdict of the open, the session follows
 * the switch but in part: the write is applied and that part said, once.
 */
export const atOpen = <R extends SettingRule>(rule: R, part?: string) =>
  heldAsGiven({ ...rule, atOpen: part ?? true }) as R & { readonly atOpen: true | string }

/** What of `rule` is decided when the world opens (`atOpen`): `true` the whole of it, the words of the part that keeps the open's
 *  verdict, nothing for a rule the session follows. */
export const decidedAtOpen = (rule: SettingRule): true | string | undefined =>
  (rule as { readonly atOpen?: true | string }).atOpen

/**
 * What a write of `option` after the open makes of the setting of `rule`, its value `held` now: nothing to say (`undefined`) where
 * the session follows the rule, or the value held is written again; `true`, refused, where the whole switch is decided when the world
 * opens (`atOpen`); the words of the part that keeps the open's verdict where the write is applied but in part. Said by the writer
 * (`../../../sdk-browser/src/session/world/atOpenWrites.ts`).
 * @throws TypeError naming the field and the values it takes when `rule` takes no such `option` (`resolveSetting`).
 */
export function atOpenVerdict(rule: SettingRule, option: unknown, held: unknown) {
  const decided = decidedAtOpen(rule)
  return !decided || sameWritten(resolveSetting(rule, option as never), held) ? undefined : decided
}
/** A switch of field `field` and default `value` that reads off while the switch of field `gate` (default on) is off: the way a project-wide
 *  switch (`rayTracingAllowed`) turns off every feature that hangs on it, whatever its own value. */
export const gatedFlagSetting = <F extends string, G extends string>(
  field: F,
  value: boolean,
  gate: G,
) => ({ kind: 'flag', field, default: value, gatedBy: gate }) as const
/** A number of field `field`, default `value`, within `range`. */
export const numberSetting = <F extends string>(field: F, value: number, range: SettingRange) =>
  heldAsGiven({ kind: 'float', field, default: value, range } as const)
/** A whole number of field `field`, default `value`, within `range`. */
export const integerSetting = <F extends string>(field: F, value: number, range: SettingRange) =>
  heldAsGiven({ kind: 'int', field, default: value, range } as const)
/** A load priority of field `field` (`loadPriority.ts`): a whole number from 0 (the highest) to
 *  255 (the lowest), `normal` (128) by default, or a word of the scale, read as its mark. */
export const prioritySetting = <F extends string>(field: F) =>
  heldAsGiven({
    kind: 'int',
    field,
    default: LOAD_PRIORITY.normal as number,
    range: LOAD_PRIORITY_RANGE,
    takes: LOAD_PRIORITY_TAKES,
    words: LOAD_PRIORITY,
  } as const)
/** The range of a finite number of at least zero. */
const FROM_ZERO = /* @__PURE__ */ atLeast(0)
/** A number of field `field` and default `value`, whole when `kind` is `int`, within `range` —
 *  its start excluded when `above` —, `takes` its words: the one builder of the settings below. */
const bounded = <F extends string, K extends 'int' | 'float'>(
  kind: K,
  field: F,
  value: number,
  range: SettingRange,
  takes: string,
  above = false,
) =>
  heldAsGiven({ kind, field, default: value, range, takes, ...(above && { above: true as const }) })
/** A finite number but zero of field `field` and default `value`, `takes` its words: a scale the
 *  engine divides by, which may be negative. */
export const nonZeroSetting = <F extends string>(field: F, value: number, takes: string) =>
  heldAsGiven({ ...bounded('float', field, value, ANY_NUMBER, takes), excluding: 0 })
/** A finite number from 0 up to `end`, `end` itself refused — and 0 too where `above` —, of field
 *  `field` and default `value`, `takes` its words: an angle short of a right one. */
export const belowSetting = <F extends string>(
  field: F,
  value: number,
  end: number,
  takes: string,
  above = false,
) => heldAsGiven({ ...bounded('float', field, value, [0, end], takes, above), excluding: end })
/** A finite number above zero of field `field` and default `value`, `takes` its words. */
export const positiveSetting = <F extends string>(
  field: F,
  value: number,
  takes = 'a finite number above 0',
) => bounded('float', field, value, FROM_ZERO, takes, true)
/** A distance in metres of field `field` and default `value`: a finite number of at least 0, which
 *  also takes `true`, the default, and `false`, none (0), the way a light's shadow distance is
 *  written. */
export const distanceSetting = <F extends string>(field: F, value: number) =>
  heldAsGiven({
    ...bounded(
      'float',
      field,
      value,
      FROM_ZERO,
      'a finite number of metres of at least 0, true or false',
    ),
    distance: true as const,
  })
/** A finite number of at least zero of field `field` and default `value`, `takes` its words. */
export const nonNegativeSetting = <F extends string>(
  field: F,
  value: number,
  takes = 'a finite number of at least 0',
) => bounded('float', field, value, FROM_ZERO, takes)
/** A whole number of at least `least` of field `field` and default `value`: a count. */
export const countSetting = <F extends string>(field: F, value: number, least: 0 | 1) =>
  bounded(
    'int',
    field,
    value,
    [least, Number.MAX_SAFE_INTEGER],
    `a whole number of at least ${least}`,
  )
/** A choice of field `field`, default `value`, among the names `choices`. */
export const choiceSetting = <F extends string, const C extends readonly string[]>(
  field: F,
  value: C[number],
  choices: C,
) => ({ kind: 'choice', field, default: value, choices }) as const

/** A vector of field `field` whose default `value` fixes its length: finite numbers, a position or
 *  a direction; a colour is `colourSetting`'s, linear per-channel quantities `linearRgbSetting`'s. */
export const vectorSetting = <F extends string>(field: F, value: readonly number[]) =>
  ({ kind: 'vector', field, default: Object.freeze([...value]) }) as const

/** A linear RGB colour a person picks, of field `field` and default `value`, each channel a
 *  displayable 0 to 1 and none below 0, which the runtime refuses: a vector of three finite numbers marked a colour (`format: 'color'`), so a
 *  schema says it is one and a form draws a picker. A coefficient or a scale per channel, which a
 *  picker of 8-bit sRGB channels would destroy, is `linearRgbSetting`'s. */
export const colourSetting = <F extends string>(
  field: F,
  value: readonly [number, number, number],
) => ({ ...vectorSetting(field, value), format: 'color', range: FROM_ZERO }) as const

/** Three linear per-channel quantities of field `field` and default `value`, each in `range`: a
 *  scattering or absorption coefficient, a luminance scale — numbers no colour picker holds
 *  (`format: 'linear-rgb'`), refused per channel past `range`. */
export const linearRgbSetting = <F extends string>(
  field: F,
  value: readonly [number, number, number],
  range: SettingRange,
) => ({ ...vectorSetting(field, value), format: 'linear-rgb', range }) as const

/** A text of field `field` and default `value`: any string, a name to match (empty: none named). */
export const textSetting = <F extends string>(field: F, value: string) =>
  ({ kind: 'text', field, default: value }) as const
/** A name of field `field` that names something: a string of at least one character;
 *  none (`''`) by default. */
export const nameSetting = <F extends string>(field: F) =>
  ({ kind: 'text', field, default: '', nonEmpty: true }) as const

/**
 * The rules `rules` hold, each written under its field: `rulesOf({ x: numberSetting('x', 1, R) })`.
 * Written so, the comment on an entry is what every type made from the table reads for that setting
 * (`SettingOptions`, `SettingValues`, a family's values), and the table keeps the written order: a
 * key that is not its rule's field, or a whole number — which JavaScript would put first — does not
 * compile (`scripts/sdkApi/rule-tables.test.ts` holds every table to its written order).
 */
export const rulesOf = <
  const T extends {
    readonly [F in keyof T]: F extends `${number}` ? never : SettingRule & { readonly field: F }
  },
>(
  rules: T,
): { readonly [F in keyof T]: T[F] } => rules

/** The fields of the rules `rules`, in order. */
export const ruleFields = <T extends SettingRules>(rules: T) =>
  Object.keys(rules) as readonly (keyof T & string)[]

/** Whether `rule` is a level rule: a choice whose first name is `'off'` (`LevelSwitch`). */
const isLevelRule = (rule: SettingRule) => rule.kind === 'choice' && rule.choices[0] === 'off'

/** A range's words: `from 0 to 1`, or `of at least 0` where it has no upper end. */
const rangeWords = ([low, high]: SettingRange) =>
  high < Number.MAX_SAFE_INTEGER ? `from ${low} to ${high}` : `of at least ${low}`

/** What `rule` takes, in words. */
export function settingTakes(rule: SettingRule) {
  if (rule.kind === 'flag') return 'true or false'
  if (rule.kind === 'choice')
    return `one of ${rule.choices.map((name) => `'${name}'`).join(', ')}${isLevelRule(rule) ? ', true or false' : ''}`
  if (rule.kind === 'text') return rule.nonEmpty ? 'a string of at least one character' : 'a string'
  if (rule.kind === 'vector')
    return `an array of ${rule.default.length} finite numbers${rule.range ? `, each ${rangeWords(rule.range)}` : ''}`
  return (
    rule.takes ??
    `${rule.kind === 'int' ? 'a whole number' : 'a number'} from ${rule.range[0]} to ${rule.range[1]}`
  )
}

/**
 * The value `option` names of the setting `rule`: one it takes as itself, `undefined` or `null`
 * its default; for a level rule (`LevelSwitch`) `true` too is its default and `false` is `'off'`;
 * for a distance rule (`DistanceSwitch`) `true` is its default and `false` is 0. The one reading of
 * every setting declared by rule.
 * @param within - The path of the object the setting lies in (`bloom.dirtMask`), which the
 *   refusal names before the field; none, the field alone.
 * @throws TypeError naming the field and the values it takes when it is none of them.
 */
export function resolveSetting<R extends SettingRule>(
  rule: R,
  option?: R['default'] | LevelSwitch<R> | DistanceSwitch<R> | RuleWord<R> | null,
  within?: string,
): R['default'] {
  if (option === undefined || option === null) return rule.default
  if (typeof option === 'boolean' && isLevelRule(rule))
    return (option ? rule.default : 'off') as R['default']
  if (typeof option === 'boolean' && rule.kind === 'float' && rule.distance)
    return (option ? rule.default : 0) as R['default']
  if (!settingFits(rule, option))
    refusal(within ? `${within}.${rule.field}` : rule.field)(
      `must be ${settingTakes(rule)}, got ${String(option)}`,
    )
  if (typeof option === 'string' && rule.kind === 'int' && rule.words)
    return rule.words[option] as R['default']
  return Array.isArray(option) ? ([...option] as R['default']) : (option as R['default'])
}

/** The settings of the fields of `rules` that `named` holds, each resolved by its rule
 *  (`resolveSetting`, which refuses one the rule does not take, naming the field); a field left out
 *  or `null` is left out of the result. */
export function resolveNamed(
  rules: Readonly<Record<string, SettingRule>>,
  named: Record<string, unknown>,
) {
  const wire: Record<string, unknown> = {}
  for (const field of Object.keys(rules)) {
    const value = named[field]
    if (value !== undefined && value !== null)
      wire[field] = resolveSetting(rules[field], value as never)
  }
  return wire
}

/** Whether `value` is a vector `rule` takes: a list of its length, each a finite number in its
 *  range. */
function vectorFits(rule: Extract<SettingRule, { kind: 'vector' }>, value: unknown) {
  // The bounds read by index: a destructuring walks an iterator, made at each check.
  const range = rule.range ?? ANY_NUMBER,
    low = range[0],
    high = range[1]
  return (
    Array.isArray(value) &&
    value.length === rule.default.length &&
    value.every((n) => isFiniteNumber(n) && n >= low && n <= high)
  )
}

/** Whether `value` is one `rule` takes: a switch a boolean, a number a finite one in its range,
 *  whole when it is, a choice one of its names, a text any string. */
export function settingFits(rule: SettingRule, value: unknown) {
  if (rule.kind === 'flag') return typeof value === 'boolean'
  if (rule.kind === 'choice') return typeof value === 'string' && rule.choices.includes(value)
  if (rule.kind === 'text') return typeof value === 'string' && !(rule.nonEmpty && value === '')
  if (rule.kind === 'vector') return vectorFits(rule, value)
  if (typeof value === 'string')
    return rule.kind === 'int' && !!rule.words && Object.hasOwn(rule.words, value)
  const low = rule.range[0],
    high = rule.range[1]
  return (
    isFiniteNumber(value) &&
    (rule.kind === 'float' || Number.isInteger(value)) &&
    (rule.above ? value > low : value >= low) &&
    value <= high &&
    value !== rule.excluding
  )
}

/** `value` written to the member `name` of `what` (`world.clock`), refused where its rule in
 *  `rules` does not take it (`settingFits`) with a `TypeError` naming the member and what the rule
 *  takes: the one check of a world member's setters, which a write by name goes through too. */
export function memberSetting<R extends SettingRules, T>(
  rules: R,
  what: string,
  name: keyof R & string,
  value: T,
) {
  const rule = rules[name]
  if (!settingFits(rule, value))
    throw new TypeError(`${what}.${name} must be ${settingTakes(rule)}, not ${String(value)}.`)
  return value
}

/** The `value` a job names for the setting `name` under `rule`, `undefined` where it names none
 *  (left out or `null`); `refuse`d, `name` first, when `rule` does not take it. */
export function namedSetting(
  rule: SettingRule,
  value: unknown,
  name: string,
  refuse: (message: string) => never,
) {
  if (value === undefined || value === null) return undefined
  if (!settingFits(rule, value))
    refuse(`${name} must be ${settingTakes(rule)}, got ${JSON.stringify(value)}`)
  return value
}

/** The setting `rule` names in `held`, resolved (`resolveSetting`) and, a switch gated by another (`gatedFlagSetting`), off while `held`
 *  has that one off: the one reading of a setting out of the options that hold it. */
function resolveHeld(rule: SettingRule, held: Readonly<Record<string, unknown>>, within?: string) {
  const value = resolveSetting(rule, held[rule.field] as never, within)
  return rule.kind === 'flag' && rule.gatedBy !== undefined && held[rule.gatedBy] === false
    ? false
    : value
}

/** The setting of field `field` of the rules by field `rules` that `options` hold, resolved
 *  (`resolveSetting`, a gated switch as `resolveHeld` reads it): its default when they hold none. */
export const readSetting = <R extends SettingRules, F extends keyof R>(
  rules: R,
  options: SettingOptions<R>,
  field: F,
): R[F]['default'] => resolveHeld(rules[field], options) as R[F]['default']

/**
 * `readSetting` of a setting the session reads once, as it opens: one decided when the world opens (`atOpen`) alone, so that what a
 * session reads once is its rules' own list — the one its writes after the open are refused by (`atOpenVerdict`).
 * @throws Error naming a field read at the open whose rule is not so marked.
 */
export function readAtOpen<R extends SettingRules, F extends keyof R>(
  rules: R,
  options: SettingOptions<R>,
  field: F,
): R[F]['default'] {
  if (!decidedAtOpen(rules[field]))
    throw new Error(`${String(field)} is read as the world opens, but its rule is not atOpen`)
  return readSetting(rules, options, field)
}

/** Every setting of `rules` at its default, by the name `rules` give it, its members made at once:
 *  the object a reading (`resolveSettingsInto`) writes in place and a frame reads by name. Given
 *  one by one, past a few members it was a dictionary, every read of it a lookup by name. Each
 *  member is made `null`, then read: it holds a number as the one object it is given (as a rule's
 *  default, `heldAsGiven`), where a member made a number kept a copy of its own, which each read of
 *  it by name — a comparison of two readings (`settingsDiffer`) — copied into a new number. */
export const settingsRecord = <T extends SettingRules>(rules: T) =>
  resolveSettingsInto(
    rules,
    {},
    Object.fromEntries(
      Object.keys(rules).map((name): [string, SettingValue | null] => [name, null]),
    ) as SettingValues<T>,
  )

/** The reader of the settings of the rules by field `rules` a runtime's context holds: `read(rt,
 *  field)` is `readSetting` of `rt.context`, each frame's one reading of a setting a session
 *  writes in place. A tracked context (`trackSettings`) is read whole once a write
 *  (`settingsWritten`), into a map of its own: the context holds every family's settings —
 *  thousands, past what V8 keeps fast —, and a reading by name looked each one up there; a map
 *  answers a name that varies faster than a record would. Each context's reading is held by the
 *  context: a reader made once for the page keeps no closed session's context nor what it read. */
export function contextReader<R extends SettingRules>(rules: R) {
  const readings = new WeakMap<object, { epoch: number; values: Map<keyof R, unknown> }>()
  return <F extends keyof R>(
    runtime: { readonly context: SettingOptions<R> },
    field: F,
  ): R[F]['default'] => {
    const { context } = runtime
    let reading = readings.get(context)
    if (reading?.epoch !== settingsEpoch) {
      if (!revisions.has(context)) return readSetting(rules, context, field)
      const values = reading?.values ?? new Map<keyof R, unknown>()
      // A refusal midway leaves no reading standing.
      readings.delete(context)
      const { names, rules: ruled } = namedRules(rules)
      for (let k = 0; k < names.length; k++) values.set(names[k], resolveHeld(ruled[k], context))
      readings.set(context, (reading = { epoch: settingsEpoch, values }))
    }
    return reading.values.get(field) as R[F]['default']
  }
}

/**
 * Writes into `options` the setting of field `field` of the rules by field `rules` that `option`
 * names (`resolveSetting`): its default for `undefined` or `null`.
 * @throws TypeError naming the field and the values it takes when it is none of them.
 */
function writeSetting<R extends SettingRules, F extends keyof R>(
  rules: R,
  options: SettingOptions<R>,
  field: F,
  option?: SettingOptions<R>[F],
) {
  options[field] = resolveSetting(rules[field], option)
}

/** The writer of the settings of the rules by field `rules` into `options`, `before` run ahead of
 *  each write: `write(field, option)` is `writeSetting`, the session's setter of a family. */
export const settingWriter =
  <R extends SettingRules>(rules: R, options: SettingOptions<R>, before?: () => void) =>
  <F extends keyof R>(field: F, option: SettingOptions<R>[F]) => {
    before?.()
    const held = options[field]
    writeSetting(rules, options, field, option)
    // The same value again: every reading of it stands.
    if (!sameWritten(held, options[field])) settingsWritten(options)
  }

/** Whether a setting written holds what it held: one value the same by `Object.is`, or a list of the
 *  same. `sameValue` will not do: to it -0 is 0, and a reading would keep the 0. */
const sameWritten = (a: unknown, b: unknown) =>
  Object.is(a, b) ||
  (Array.isArray(a) &&
    Array.isArray(b) &&
    a.length === b.length &&
    a.every((value, at) => Object.is(value, b[at])))

/** Moves at every write that changes a tracked context's settings, whichever the context: what a
 *  stamped reading is held against (another context's write costs it a reading, never an image). */
let settingsEpoch = 0
/** Each tracked context's revision (`trackSettings`): the epoch of the last write that changed its
 *  settings, in a cell a context read over it shares. */
const revisions = new WeakMap<object, { written: number }>()
/** Each tracked context held weakly, by one reference made as it is tracked: what a stamp names it
 *  by (`Stamp.options`), so a stamp moved to it makes nothing and two stamps of it hold the same. */
const tracked = new WeakMap<object, WeakRef<object>>()
/**
 * Names that a write changed the settings of the tracked context `options`: the epoch moves —
 * stamped readings are read again —, and the revision of `options` and of the contexts read over it,
 * never another's: a world's write leaves another world's images, on the same device too. Every
 * writer of a tracked context calls it after such a write.
 */
export function settingsWritten(options: object) {
  settingsEpoch++
  const revision = revisions.get(options)
  if (revision) revision.written = settingsEpoch
}
/**
 * Marks `options` as a context whose settings are written only through `settingWriter` or a writer
 * that calls `settingsWritten`: `resolveSettingsStamped` then reads a rest of them once. Hand it the
 * one context the session writes; an object written by any other means must not be tracked. With
 * `over`, `options` is read over that context, every write landing there (a camera's settings over
 * the session's, `cameraPost.ts`): the two share one revision; over a context nothing tracks, it is
 * not tracked either.
 */
export function trackSettings<T extends object>(options: T, over?: object) {
  const revision = over ? revisions.get(over) : { written: 0 }
  if (revision) revisions.set(options, revision)
  if (revision && !tracked.has(options)) tracked.set(options, new WeakRef(options))
  return options
}

/** The revision of the settings `options` hold: moves at every change of them when `options` is
 *  tracked (`trackSettings`), never at another context's; `NaN` — equal to no other — when it is not.
 *  What a derived value is held against. */
export const settingsRevision = (options: object) => revisions.get(options)?.written ?? NaN

/** What a stamped object was last read from: its rules, its options and the epoch. The options are
 *  held weakly (`tracked`): a reader's object lives as long as its module, and the context it was
 *  last read from is a session's, which a disposed world gives up. */
type Stamp = { rules: SettingRules | undefined; options: WeakRef<object>; epoch: number }
const stamps = new WeakMap<object, Stamp>()

/** One setting's value, whatever its kind. */
export type SettingValue = boolean | number | string | readonly number[]
/** Whether two values of one setting are the same: a vector by its parts. */
export const sameValue = (a: SettingValue, b: SettingValue) =>
  a === b || (typeof a === 'object' && typeof b === 'object' && sameValues(a, b))

/** A group's rules in their order, read once: their names, and their rules at the same places. */
interface NamedRules {
  readonly names: readonly string[]
  readonly rules: readonly SettingRule[]
}
const entries = new WeakMap<SettingRules, NamedRules>()
/** A group's rules in their order (`NamedRules`), walked by index: a frame's reading allocates
 *  nothing, where a walk of the pairs made an iterator, and one a pair it took apart. */
const namedRules = (rules: SettingRules) => {
  let named = entries.get(rules)
  if (!named)
    entries.set(rules, (named = { names: Object.keys(rules), rules: Object.values(rules) }))
  return named
}

/** Every setting of `rules` read from `options` by its field (`resolveSetting`), each its default
 *  when they hold none, by the name `rules` give it — its field for rules by field —, written in
 *  `into`, which is returned as it is typed, fields of its own beside them: a reading each frame
 *  reuses one object. */
export function resolveSettingsInto<T extends SettingRules, V extends SettingValues<T>>(
  rules: T,
  options: FieldOptions<T>,
  into: V,
  within?: string,
): V {
  const held = options as Readonly<Record<string, SettingValue | null | undefined>>
  const out = into as Record<string, SettingValue>
  const { names, rules: ruled } = namedRules(rules)
  for (let k = 0; k < names.length; k++)
    out[names[k]] = resolveHeld(ruled[k], held, within) as SettingValue
  return into
}

/** Whether `into` was read now by `resolveSettingsStamped`. */
function readStamped<T extends SettingRules>(
  rules: T,
  options: FieldOptions<T>,
  into: SettingValues<T>,
) {
  const stamp = stamps.get(into)
  if (stamp?.rules === rules && stamp.options.deref() === options && stamp.epoch === settingsEpoch)
    return false
  // `into` is about to be overwritten: no stamp may vouch for it until it is read whole (a refusal
  // midway, or a reading of a context not tracked, leaves it as no stamped reading).
  if (stamp) stamp.epoch = NaN
  resolveSettingsInto(rules, options, into)
  const held = tracked.get(options)
  if (!held) return true
  if (stamp) {
    stamp.rules = rules
    stamp.options = held
    stamp.epoch = settingsEpoch
  } else stamps.set(into, { rules, options: held, epoch: settingsEpoch })
  return true
}

/**
 * `resolveSettingsInto` that reads again only when a write (`settingsWritten`) came since `into`
 * was last read from these rules and this tracked context. `into` is the reader's own and nothing
 * else writes it. An options object not tracked (`trackSettings`) is always read.
 */
export function resolveSettingsStamped<T extends SettingRules>(
  rules: T,
  options: FieldOptions<T>,
  into: SettingValues<T>,
) {
  readStamped(rules, options, into)
  return into
}

/** `resolveSettingsStamped`, answering whether `into` was read again now: a reader that derives a
 *  value from `into` makes it again only then. */
export const readSettingsStamped: <T extends SettingRules>(
  rules: T,
  options: FieldOptions<T>,
  into: SettingValues<T>,
) => boolean = readStamped

/** Whether any setting of `rules` differs between two readings of them (`resolveSettingsInto`),
 *  `used` the one a pass was drawn with and `settings` the one now: what a view that rests asks to
 *  know whether it is drawn again. Nothing is allocated. */
export function settingsDiffer<T extends SettingRules>(
  rules: T,
  used: SettingValues<T>,
  settings: SettingValues<T>,
) {
  const before = used as Record<string, SettingValue>
  const now = settings as Record<string, SettingValue>
  const { names } = namedRules(rules)
  for (let k = 0; k < names.length; k++)
    if (!sameValue(before[names[k]], now[names[k]])) return true
  return false
}

/** The epoch each used reading last agreed with a reading now, and the context that reading was of
 *  (`readingDiffers`), held weakly as its stamp holds it — the same reference. */
const agreed = new WeakMap<object, { epoch: number; options: WeakRef<object> }>()

/** `settingsDiffer` of a `used` written from a reading, and asked of the reading now
 *  (`resolveSettingsStamped`). Two readings that agree agree until a write comes, or until the
 *  reading is of another context — a view's own (`frame/render/cameraPost.ts`) —, so they are
 *  compared once. A `settings` of a context not tracked is compared each time. */
export function readingDiffers<T extends SettingRules>(
  rules: T,
  used: SettingValues<T>,
  settings: SettingValues<T>,
) {
  const stamp = stamps.get(settings),
    stamped = stamp?.epoch === settingsEpoch,
    held = agreed.get(used)
  if (stamped && held?.epoch === settingsEpoch && held.options === stamp.options) return false
  if (settingsDiffer(rules, used, settings)) {
    // The caller rewrites `used` from `settings`: the agreement it kept was of the old values, and
    // vouches for them no more — a view drawn in another context next is compared again.
    agreed.delete(used)
    return true
  }
  if (!stamped) return false
  if (held) {
    held.epoch = settingsEpoch
    held.options = stamp.options
  } else agreed.set(used, { epoch: settingsEpoch, options: stamp.options })
  return false
}

/** Every setting of `rules` read from `options`, in a new object (`resolveSettingsInto`), a
 *  refusal naming the path `within` (`resolveSetting`). */
export const resolveSettings = <T extends SettingRules>(
  rules: T,
  options: FieldOptions<T>,
  within?: string,
) => resolveSettingsInto(rules, options, {} as SettingValues<T>, within)

/** Every setting of `rules` read from `options` (`resolveSettings`, a refusal naming the path
 *  `within`), frozen, with the field `key` beside them: `resolve` of what `options` holds under
 *  `key`, read after the settings, so a setting out of its range is refused before it. */
export function resolveSettingsWith<T extends SettingRules, K extends string, I, V>(
  rules: T,
  options: FieldOptions<T> & { readonly [P in K]?: I },
  key: K,
  resolve: (value: I | undefined) => V,
  within?: string,
) {
  const settings = resolveSettings(rules, options, within)
  const value = (options as { readonly [P in K]?: I })[key]
  return Object.freeze({ ...settings, [key]: resolve(value) }) as Readonly<
    SettingValues<T> & { [P in K]: V }
  >
}

/**
 * The watch of a family's settings a pass keeps beside its own state (`settingsWatch`): `read(options)` reads
 * every setting of `rules` into one object and `moved` then says whether any differs from the last reading
 * that moved — the first reading always does. What a pass that rebuilds its derived values or its resources
 * only when a setting changed asks each image: nothing is resolved twice, nothing allocated past the two
 * objects it holds. `peek(options)` reads them apart, into an object of its own, and takes nothing of
 * the watch: a reader that is not the one the pass is told by — which asks the same rules for another
 * purpose — cannot make the pass miss a change.
 */
export function settingsWatch<T extends SettingRules>(rules: T) {
  const now = {} as SettingValues<T>,
    apart = {} as SettingValues<T>
  let used: SettingValues<T> | undefined
  const watch = {
    /** Whether the last reading differs from the one before it that moved. */
    moved: false,
    /** The settings `options` hold, resolved into one object that the next reading overwrites. */
    read(options: FieldOptions<T>) {
      const fresh = readStamped(rules, options, now)
      watch.moved = !used || (fresh && settingsDiffer(rules, used, now))
      if (watch.moved) used = { ...now }
      return now
    },
    /** The settings `options` hold, resolved into an object the next peek overwrites; `moved` and
     *  what the watch compares to are untouched. */
    peek: (options: FieldOptions<T>) => resolveSettingsStamped(rules, options, apart),
  }
  return watch
}
/** The watch of the settings of the rules `R` (`settingsWatch`): what a pass or a kind keeps beside its state. */
export type SettingsWatch<R extends SettingRules> = ReturnType<typeof settingsWatch<R>>
