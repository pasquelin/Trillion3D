/**
 * A compile job's HLOD as a host names it — a simple form of levels, or the expert form of named
 * layers and rules — and the one function that writes either as the compiler reads it
 * (`resolveHlod`, `HlodWire` in `hlodLayerAbi.ts`). The compiler writes the simple form out as the
 * chain it stands for (`hlod/options/simple.rs`), for a host's job, a batch's or a command line's
 * alike. A job naming no HLOD builds none.
 */
import {
  MAX_HLOD_LEVELS,
  MIN_HLOD_LEVELS,
  type HlodExpertOf,
  type HlodSimpleOf,
  type HlodWire,
} from './compilerAbi.ts'
import { fieldsOf, refusal, wireMatch, type NamePattern, type Refuse } from './nameMatch.ts'

/** A name to match (`NamePattern`): a string the exact name, a regular expression any name it
 *  matches — `{ regex, flags }` its JSON form, for a command line's `--hlod=`. */
export type HlodPattern = NamePattern

/** The expert form: named layers and the rules assigning objects to them (`HlodExpertOf`). */
export type HlodExpert = HlodExpertOf<HlodPattern>

/** The simple form: how many levels the one chain has, whether an object no mark or rule names
 *  enters it, and rules assigning objects to its layers by name (`HlodSimpleOf`). */
export type HlodSimple = HlodSimpleOf<HlodPattern>

/** A job's HLOD: the simple form or the expert form (`layers`), never both. Left out, the job
 *  builds no HLOD. */
export type HlodOptions = HlodSimple | HlodExpert

/** The fields a rule may hold. */
const ASSIGN_FIELDS = ['match', 'layer'] as const

/** A refusal of the HLOD option, in the words the host wrote. */
const refuse: Refuse = /* @__PURE__ */ refusal('hlod')

/**
 * The HLOD the compiler reads for `options`: none when left out; either form as given, the
 * patterns of its rules written as the compiler reads them. The compiler checks every field and
 * writes the simple form out as its chain.
 * @param options - The job's HLOD, either form, or none.
 * @returns The compiler's form (`HlodWire`), `undefined` for none.
 * @throws TypeError naming a rule the host wrote wrong.
 */
export function resolveHlod(options?: HlodOptions | null): HlodWire | undefined {
  // Left out or `null`: none, as the compiler reads it.
  if (options === undefined || options === null) return undefined
  if (typeof options !== 'object')
    return refuse(
      'must be the simple form { levels, default, assign } or the expert form { layers, assign, ' +
        'default }; leave it out for no HLOD',
    )
  // The level count is checked here too: JSON writes `NaN` as `null`, which reads as the default.
  const levels = 'levels' in options ? options.levels : undefined
  if (
    levels != null &&
    !(Number.isInteger(levels) && levels >= MIN_HLOD_LEVELS && levels <= MAX_HLOD_LEVELS)
  )
    refuse(
      `levels must be a whole number from ${MIN_HLOD_LEVELS} to ${MAX_HLOD_LEVELS}, got ${levels}`,
    )
  // Patterns lie in the rules alone: a form without rules is the compiler's as it is.
  if (!options.assign) return options as HlodWire
  const assign = options.assign.map((rule, at) => {
    fieldsOf(rule, ASSIGN_FIELDS, `assign[${at}]`, refuse)
    return { match: wireMatch(rule.match, `assign[${at}].match`, refuse), layer: rule.layer }
  })
  return { ...options, assign } as HlodWire
}
